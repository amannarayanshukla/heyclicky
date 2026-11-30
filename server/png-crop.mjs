import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const pages = new Map();

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function unfilter(filter, row, dest, prev, bpp) {
  for (let i = 0; i < row.length; i++) {
    const left = i >= bpp ? dest[i - bpp] : 0;
    const up = prev ? prev[i] : 0;
    const ul = prev && i >= bpp ? prev[i - bpp] : 0;
    let v = row[i];
    if (filter === 1) v += left;
    else if (filter === 2) v += up;
    else if (filter === 3) v += Math.floor((left + up) / 2);
    else if (filter === 4) v += paeth(left, up, ul);
    else if (filter !== 0) throw new Error("png filter");
    dest[i] = v & 255;
  }
}

export function decodePng(buf) {
  if (buf[0] !== 0x89) throw new Error("png");
  let o = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idat = [];
  while (o + 8 <= buf.length) {
    const len = buf.readUInt32BE(o);
    const type = buf.toString("ascii", o + 4, o + 8);
    const data = buf.subarray(o + 8, o + 8 + len);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    o += 12 + len;
  }
  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6) || interlace !== 0) {
    throw new Error("This page image can't be read.");
  }
  const bpp = colorType === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * bpp;
  const out = Buffer.alloc(height * stride);
  let s = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[s++];
    const row = raw.subarray(s, s + stride);
    s += stride;
    const prev = y ? out.subarray((y - 1) * stride, y * stride) : null;
    unfilter(filter, row, out.subarray(y * stride, (y + 1) * stride), prev, bpp);
  }
  return { width, height, bpp, data: out };
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(body) >>> 0);
  return Buffer.concat([len, body, crc]);
}

export function encodePng(img) {
  const { width, height, bpp, data } = img;
  const stride = width * bpp;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    data.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = bpp === 4 ? 6 : 2;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Longest side the model sees. A 327px crop has 8px axis numbers; pointing on that is guesswork. */
const SEE_PX = 1200;

/** Bilinear upscale so the longest side is SEE_PX. Never shrinks. */
export function enlarge(img) {
  const k = SEE_PX / Math.max(img.width, img.height);
  if (k <= 1) return img;
  const { bpp } = img;
  const width = Math.round(img.width * k);
  const height = Math.round(img.height * k);
  const data = Buffer.alloc(width * height * bpp);
  for (let y = 0; y < height; y++) {
    const sy = Math.min(img.height - 1, y / k);
    const y0 = Math.floor(sy);
    const y1 = Math.min(img.height - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < width; x++) {
      const sx = Math.min(img.width - 1, x / k);
      const x0 = Math.floor(sx);
      const x1 = Math.min(img.width - 1, x0 + 1);
      const fx = sx - x0;
      for (let c = 0; c < bpp; c++) {
        const a = img.data[(y0 * img.width + x0) * bpp + c];
        const b = img.data[(y0 * img.width + x1) * bpp + c];
        const d = img.data[(y1 * img.width + x0) * bpp + c];
        const e = img.data[(y1 * img.width + x1) * bpp + c];
        data[(y * width + x) * bpp + c] = Math.round((a * (1 - fx) + b * fx) * (1 - fy) + (d * (1 - fx) + e * fx) * fy);
      }
    }
  }
  return { width, height, bpp, data };
}

// 3x5 digits, one row per 3 bits, for the grid numbers. No font library for ten glyphs.
const DIGITS = ["111101101101111", "010110010010111", "111001111100111", "111001111001111", "101101111001001",
  "111100111001111", "111100111101111", "111001001001001", "111101111101111", "111101111001111"];
const GRID_INK = [0, 60, 200];

function blend(img, x, y, alpha) {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
  const o = (y * img.width + x) * img.bpp;
  for (let c = 0; c < 3; c++) img.data[o + c] = Math.round(img.data[o + c] * (1 - alpha) + GRID_INK[c] * alpha);
}

function number(img, n, x, y) {
  const s = 3;
  [...String(n)].forEach((ch, i) => {
    const bits = DIGITS[Number(ch)];
    for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) {
      if (bits[r * 3 + c] !== "1") continue;
      for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) blend(img, x + i * 4 * s + c * s + dx, y + r * s + dy, 1);
    }
  });
}

/**
 * A numbered reference grid, 0 to 1000 both ways, drawn onto the image the model points on.
 * The model reads values well and places pixels badly; the grid gives it something to read.
 */
export function withGrid(img) {
  const out = { ...img, data: Buffer.from(img.data) };
  for (let i = 0; i <= 20; i++) {
    const alpha = i % 2 ? 0.22 : 0.45;
    const gx = Math.min(out.width - 1, Math.round((i / 20) * out.width));
    const gy = Math.min(out.height - 1, Math.round((i / 20) * out.height));
    for (let y = 0; y < out.height; y++) blend(out, gx, y, alpha);
    for (let x = 0; x < out.width; x++) blend(out, x, gy, alpha);
    if (i % 2 === 0 && i < 20) {
      number(out, i * 50, gx + 3, 3);
      if (i) number(out, i * 50, 3, gy + 3);
    }
  }
  return out;
}

function load(pageId) {
  if (!/^[a-z0-9-]+$/.test(pageId)) throw new Error("bad page");
  if (pages.has(pageId)) return pages.get(pageId);
  const file = path.resolve(here, "../public/ncert", pageId + ".png");
  const img = decodePng(fs.readFileSync(file));
  pages.set(pageId, img);
  return img;
}

export function cropPage(pageId, box) {
  const img = load(pageId);
  let x = box.x - 0.04;
  let y = box.y - 0.04;
  let w = box.w + 0.08;
  let h = box.h + 0.08;
  if (w < 0.3) { x -= (0.3 - w) / 2; w = 0.3; }
  if (h < 0.2) { y -= (0.2 - h) / 2; h = 0.2; }
  x = Math.max(0, x);
  y = Math.max(0, y);
  w = Math.min(1 - x, w);
  h = Math.min(1 - y, h);
  const px = Math.max(1, Math.round(x * img.width));
  const py = Math.max(1, Math.round(y * img.height));
  const pw = Math.max(1, Math.min(img.width - px, Math.round(w * img.width)));
  const ph = Math.max(1, Math.min(img.height - py, Math.round(h * img.height)));
  const data = Buffer.alloc(pw * ph * img.bpp);
  for (let row = 0; row < ph; row++) {
    const src = ((py + row) * img.width + px) * img.bpp;
    img.data.copy(data, row * pw * img.bpp, src, src + pw * img.bpp);
  }
  const crop = { width: pw, height: ph, bpp: img.bpp, data };
  const rect = { x: px / img.width, y: py / img.height, w: pw / img.width, h: ph / img.height };
  return { crop: encodePng(withGrid(enlarge(crop))), page: encodePng(img), rect };
}
