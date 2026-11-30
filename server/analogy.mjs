import { createHash } from "node:crypto";
import { key } from "./env.mjs";

const MODEL = process.env.ANALOGY_MODEL || "gemini-3.5-flash";
const cache = new Map();
const CACHE_MAX = 80;

const PROMPT = `Draw ONE everyday analogy as a simple board picture for a student.
You get the lesson name and the spoken analogy line. Draw only that everyday thing, not the textbook formula.
Board coordinates are 0 to 1 on a wide short board (360 by 200 feel).
Kinds: line and arrow have from and to [x,y]. label has x, y, text (at most 18 characters), color. rect has x, y, w, h. path has points [[x,y],...] and may set filled true. ellipse has x, y, w, h.
Colors: red, blue, green, yellow, ink. At most 8 shapes, at least 2 not labels. Keep it clear and sparse.
Draw the thing itself so a student recognises it at a glance (a hose is a long tube with water coming out, a tap is a tap), not abstract boxes and blobs.
A label's text starts at its x and runs right, about 0.03 wide per character: keep every label fully inside the board and off the shapes.
Reply with JSON only: {"title":"three to five words","board":[{"kind":"line","color":"ink","from":[0.1,0.7],"to":[0.9,0.7]}]}`;

/** A small everyday picture for the analogy beat. Same ask is only drawn once per server run. */
export function analogyBoard({ lesson, text, level }) {
  const line = String(text || "").replace(/\s+/g, " ").trim().slice(0, 240);
  const name = String(lesson || "lesson").slice(0, 80);
  if (line.length < 8) return Promise.reject(new Error("no analogy"));
  const id = createHash("sha1").update(name + "|" + line + "|" + (level || "school")).digest("hex");
  if (cache.has(id)) return cache.get(id);
  const job = draw(name, line, level).catch((err) => {
    cache.delete(id);
    throw err;
  });
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(id, job);
  return job;
}

async function viaGemini(prompt) {
  const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + MODEL + ":generateContent", {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key("GEMINI_API_KEY") },
    signal: AbortSignal.timeout(25000),
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.5, responseMimeType: "application/json", maxOutputTokens: 4096 },
    }),
  });
  if (!r.ok) throw new Error("analogy " + r.status);
  const data = await r.json();
  const raw = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
  if (!raw) throw new Error("analogy empty");
  return raw;
}

async function viaOpenRouter(prompt) {
  const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer " + key("OPENROUTER_API_KEY") },
    signal: AbortSignal.timeout(40000),
    body: JSON.stringify({
      model: "google/" + MODEL,
      temperature: 0.5,
      response_format: { type: "json_object" },
      messages: [{ role: "user", content: prompt }],
    }),
  });
  if (!r.ok) throw new Error("analogy openrouter " + r.status);
  const raw = (await r.json()).choices?.[0]?.message?.content;
  if (!raw) throw new Error("analogy empty");
  return raw;
}

async function draw(lesson, text, level) {
  const who = level === "child" ? "Draw it for a five-year-old." : "Draw it for a high-school student.";
  const prompt = PROMPT + "\n\n" + who + "\n\nLesson: " + lesson + "\nAnalogy line: " + text;
  // The same model through OpenRouter when Gemini's own bill or quota says no.
  const raw = await viaGemini(prompt).catch(() => viaOpenRouter(prompt));
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("analogy no json");
  const json = JSON.parse(raw.slice(start, end + 1));
  const board = tidy(json.board);
  if (board.length < 2) throw new Error("analogy thin");
  return {
    title: String(json.title || "like this").replace(/\s+/g, " ").trim().slice(0, 40),
    board,
  };
}

const KINDS = new Set(["line", "arrow", "label", "rect", "path", "ellipse"]);
const COLORS = new Set(["red", "blue", "green", "yellow", "ink"]);

function tidy(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const sh of raw.slice(0, 8)) {
    if (!sh || typeof sh !== "object") continue;
    const kind = sh.kind || sh.type;
    if (!KINDS.has(kind)) continue;
    const color = COLORS.has(sh.color) ? sh.color : "ink";
    if (kind === "label") {
      const text = String(sh.text || "").replace(/\s+/g, " ").trim().slice(0, 18);
      if (!text) continue;
      out.push({ kind, color, x: num(sh.x, 0.5), y: num(sh.y, 0.5), text });
    } else if (kind === "line" || kind === "arrow") {
      const from = pt(sh.from);
      const to = pt(sh.to);
      if (from && to) out.push({ kind, color, from, to });
    } else if (kind === "rect" || kind === "ellipse") {
      out.push({ kind, color, x: num(sh.x, 0.2), y: num(sh.y, 0.2), w: num(sh.w, 0.2), h: num(sh.h, 0.2) });
    } else if (kind === "path") {
      const points = Array.isArray(sh.points) ? sh.points.map(pt).filter(Boolean) : [];
      if (points.length >= 2) out.push({ kind, color, points, filled: sh.filled === true });
    }
  }
  return out;
}

function num(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : fallback;
}

function pt(v) {
  if (!Array.isArray(v) || v.length < 2) return null;
  return [num(v[0], 0), num(v[1], 0)];
}
