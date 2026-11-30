import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cropPage } from "./png-crop.mjs";
import { teachFromImages, readWriting, solveFromPhoto, structureFromPhoto, isUsableGround } from "./eye.mjs";
import { check, repair, shapeOf, SOLVE_ROLES } from "./lesson-check.mjs";
import { inkToPage } from "./ink.mjs";
import { speak } from "./voice.mjs";
import { key as envKey, NO_KEY } from "./env.mjs";
import { analogyBoard } from "./analogy.mjs";
import { renderBrickRecipe, toBrickUnits, inRealUnits, named } from "./bricks.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const pageLines = JSON.parse(fs.readFileSync(path.resolve(here, "../src/pageLines.json"), "utf8"));

/**
 * Pad a normalized mark box ~12% and clamp to 0–1.
 * @param {{ x?: unknown; y?: unknown; w?: unknown; h?: unknown } | null | undefined} box
 * @returns {{ x: number; y: number; w: number; h: number } | null}
 */
export function paddedMarkBox(box) {
  if (!box || typeof box !== "object") return null;
  const x = Number(box.x);
  const y = Number(box.y);
  const w = Number(box.w);
  const h = Number(box.h);
  if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return null;
  if (w * h < 0.002) return null;
  const padX = w * 0.12;
  const padY = h * 0.12;
  const x0 = Math.max(0, x - padX);
  const y0 = Math.max(0, y - padY);
  const x1 = Math.min(1, x + w + padX);
  const y1 = Math.min(1, y + h + padY);
  const pw = x1 - x0;
  const ph = y1 - y0;
  if (pw <= 0 || ph <= 0) return null;
  return { x: x0, y: y0, w: pw, h: ph };
}

const key = () => envKey("DEEPSEEK_API_KEY");

const SYSTEM = `You teach one thing a student just marked on a textbook page.
Teach it the way a proof is built: short beats, each one sentence, each with its own drawing.
The drawing is the whole picture for that beat, on a blank board. Coordinates are 0 to 1.
Use only these shape kinds: line, arrow, label, rect, path.
A line or arrow has from and to, each [x, y].
A label has x, y, text (at most 24 characters), color.
A rect has x, y, w, h.
A path has points, an array of [x, y], and may set filled true.
Colors are only red, blue, green, yellow, ink.
5 to 7 beats. The first names exactly what was marked. Later beats show where each symbol comes from, using the page text you were given. The last beat puts the pieces back into the formula.
Do not switch to a different topic. Do not teach the area of a circle unless that is what was marked.
Each beat also has mark: a short phrase copied from the page text, so the page can be outlined there.
Reply with JSON only, no markdown, no trailing commas, and straight double quotes inside strings:
{"lesson":"short-name","steps":[{"text":"...","mark":"...","board":[...]}]}`;

export function teachPlugin() {
  const plugin = {
    name: "teach",
    configureServer(server) {
      server.middlewares.use("/api/lesson", async (req, res) => {
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.end("POST");
          return;
        }
        try {
          const body = JSON.parse((await readBody(req)) || "{}");
          const pageId = String(body.pageId || "");
          const box = body.box || {};
          const nums = ["x", "y", "w", "h"].map((k) => Number(box[k]));
          if (!/^[a-z0-9-]+$/.test(pageId) || nums.some((n) => !Number.isFinite(n) || n < 0 || n > 1) || nums[2] < 0.005 || nums[3] < 0.005) {
            return send(res, 400, { error: "Circle something on the page first." });
          }
          const lines = pageLines[pageId] || [];
          const pageText = lines.map((l) => l.t).join("\n");
          const images = cropPage(pageId, { x: nums[0], y: nums[1], w: nums[2], h: nums[3] });
          const question = String(body.question || "Explain this").slice(0, 400);
          const marked = String(body.marked || "").slice(0, 2000);
          const level = String(body.level || "school");
          const model = String(body.model || "");
          const explainTap = question.trim().toLowerCase() === "explain this";
          let reasons = [];
          for (let attempt = 1; attempt <= 2; attempt++) {
            const got = await teachFromImages({ crop: images.crop, page: images.page, question, marked, pageText, reasons, level, model });
            // The "Explain this" button always means the full story; a spoken question lets the tutor size it.
            if (explainTap) got.json.shape = "lesson";
            repair(got.json);
            const verdict = check(got.json, got.json.reading || {}, pageText);
            const note = verdict.ok ? "ok" + (verdict.warnings.length ? " (" + verdict.warnings.length + " drawing notes)" : "") : verdict.reasons.slice(0, 4).join(" | ");
            console.error("lesson", got.model, "attempt", attempt, note);
            if (verdict.ok) {
              return send(res, 200, lessonReply(got, images.rect));
            }
            reasons = verdict.reasons;
            // After a full retry, soft-accept if the only hard fail is see-beat naming
            // (model often paraphrases reading.parts; reject still blocks real wrong-topic lessons via other checks).
            if (
              attempt === 2 &&
              reasons.length === 1 &&
              /first beat does not name what was circled/i.test(reasons[0] || "")
            ) {
              console.error("lesson", got.model, "soft-accept see-beat naming mismatch");
              return send(res, 200, lessonReply(got, images.rect));
            }
          }
          return send(res, 422, { error: "That explanation went off track (" + reasons[0] + "). Tap Ask to try again.", reasons });
        } catch (err) {
          const msg = err instanceof Error ? err.message : "fail";
          if (msg.includes(NO_KEY)) return send(res, 503, { error: KEY_HELP });
          console.error("lesson failed:", msg.slice(0, 180));
          const eye = /gemini|glm|png|read/i.test(msg);
          return send(res, 502, { error: eye ? "I couldn't read that part of the page." : "The teacher did not answer." });
        }
      });

      server.middlewares.use("/api/analogy", async (req, res) => {
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.end("POST");
          return;
        }
        try {
          const body = JSON.parse((await readBody(req)) || "{}");
          const lesson = String(body.lesson || "lesson").slice(0, 80);
          const text = String(body.text || "").slice(0, 240);
          const level = String(body.level || "school");
          if (text.trim().length < 8) return send(res, 400, { error: "No analogy line." });
          const got = await analogyBoard({ lesson, text, level });
          return send(res, 200, got);
        } catch (err) {
          const msg = err instanceof Error ? err.message : "fail";
          if (msg.includes(NO_KEY)) return send(res, 503, { error: KEY_HELP });
          console.error("analogy failed:", msg.slice(0, 160));
          return send(res, 502, { error: "No analogy picture." });
        }
      });
      server.middlewares.use("/api/speak", async (req, res) => {
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.end("POST");
          return;
        }
        try {
          const body = JSON.parse((await readBody(req)) || "{}");
          const text = String(body.text || "").slice(0, 600);
          if (!text.trim()) return send(res, 400, { error: "Nothing to say." });
          const audio = await speak(text);
          res.statusCode = 200;
          res.setHeader("content-type", "audio/wav");
          res.end(audio);
        } catch (err) {
          const msg = err instanceof Error ? err.message : "fail";
          if (msg.includes(NO_KEY)) return send(res, 503, { error: KEY_HELP });
          console.error("speak failed:", msg.slice(0, 160));
          return send(res, 502, { error: "The voice did not answer." });
        }
      });

      server.middlewares.use("/api/solve", async (req, res) => {
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.end("POST");
          return;
        }
        try {
          const body = JSON.parse((await readBody(req)) || "{}");
          const image = String(body.image || "");
          const mime = body.mime === "image/png" ? "image/png" : "image/jpeg";
          if (image.length < 80 || image.length > 2500000) return send(res, 400, { error: "Take a photo of the question first." });
          const question = String(body.question || "Solve this").slice(0, 400);
          const said = String(body.said || "").slice(0, 400);
          const level = String(body.level || "school");
          const model = String(body.model || "");
          const mark = paddedMarkBox(body.box);
          const structured = await structureFromPhoto({
            image,
            mime,
            question,
            said,
            box: mark || undefined,
            level,
            model,
          });
          const ground = structured.ok && isUsableGround(structured.ground) ? structured.ground : null;
          if (!structured.ok) {
            console.error("solve structure soft-fail:", String(structured.error || "").slice(0, 160));
          }
          const solveArgs = { image, mime, question, said, level, model, box: mark || undefined };
          if (ground) solveArgs.ground = ground;
          const got = await solveFromPhoto(solveArgs);
          repair(got.json, SOLVE_ROLES);
          const verdict = check(got.json, got.json.reading || {}, "", SOLVE_ROLES);
          console.error("solve", got.model, ground ? "grounded" : "c-lite", verdict.ok ? "ok" : verdict.reasons.slice(0, 3).join(" | "));
          if (!verdict.ok) {
            // One retry; keep Pass 1 ground + mark when present.
            const again = await solveFromPhoto(solveArgs);
            repair(again.json, SOLVE_ROLES);
            const v2 = check(again.json, again.json.reading || {}, "", SOLVE_ROLES);
            console.error("solve", again.model, "retry", v2.ok ? "ok" : v2.reasons.slice(0, 3).join(" | "));
            if (!v2.ok) return send(res, 422, { error: "That solution went off track (" + v2.reasons[0] + "). Tap Ask to try again.", reasons: v2.reasons });
            got.json = again.json;
            got.model = again.model;
          }
          const full = { x: 0, y: 0, w: 1, h: 1 };
          const steps = (got.json.steps || []).map((s, i) => ({
            role: s.role,
            text: String(s.text || "").replace(/\s+/g, " ").trim(),
            draw: inkToPage(s.ink, full, i),
          }));
          const lessonName = String(got.json.lesson || "solve");
          const working = Array.isArray(got.json.working)
            ? got.json.working.map((line) => String(line || "").replace(/\s+/g, " ").trim()).filter(Boolean)
            : [];
          const recipe =
            got.json.recipe && typeof got.json.recipe === "object" ? got.json.recipe : null;
          let figure = {};
          if (recipe) {
            // One render per part: two diagrams in one svg land on top of each other on the board.
            // ponytail: capped at 10 parts, each its own python spawn; batch them into one process if this gets slow.
            const parts = Array.isArray(recipe.parts) && recipe.parts.length ? recipe.parts.slice(0, 10) : [null];
            const renders = await Promise.all(parts.map(async (part) => {
              const scaled = toBrickUnits(part ? { ...recipe, parts: [part] } : recipe);
              const one = await renderBrickRecipe(scaled.recipe);
              return one.ok ? { ...one, svg: named(inRealUnits(one.svg, scaled.scale), part), what: String(part?.what || "").replace(/\s+/g, " ").trim().slice(0, 120) } : one;
            }));
            const svgs = renders.filter((r) => r.ok).map((r) => r.svg);
            const drawn = renders.find((r) => !r.ok) || renders[0];
            if (svgs.length) {
              // Which beat each figure belongs to: the step the model named for it, else spread in order from the figure beat.
              const roles = (got.json.steps || []).map((s) => s.role);
              const beats = parts.map((part, i) => {
                const named = roles.indexOf(String(part?.step || ""));
                return named >= 3 ? named : 3 + Math.min(4, parts.length <= 5 ? i : Math.floor((i * 5) / parts.length));
              }).filter((_, i) => renders[i].ok);
              figure = { svg: svgs[0], svgs, beats, captions: renders.filter((r) => r.ok).map((r) => r.what), recipe };
            } else {
              // Soft-fail: keep solve 200 with figure.error; do not 502 the whole solve.
              // Never forward raw bricks stderr/stdout to the client.
              const detail = String(drawn.error || "").trim();
              console.error("solve bricks:", detail.slice(0, 400) || "bricks unavailable");
              const publicError =
                detail === "bricks unavailable" || detail === "bricks render timed out"
                  ? detail
                  : "draw failed";
              figure = { error: publicError, recipe };
            }
          }
          return send(res, 200, {
            lesson: lessonName,
            model: got.model,
            steps,
            working,
            figure,
            ground,
            analogy: null, // a worked solution has no everyday-picture step
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : "fail";
          if (msg.includes(NO_KEY)) return send(res, 503, { error: KEY_HELP });
          console.error("solve failed:", msg.slice(0, 180));
          return send(res, 502, { error: "I couldn't solve that from the photo." });
        }
      });
      server.middlewares.use("/api/read", async (req, res) => {
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.end("POST");
          return;
        }
        try {
          const body = JSON.parse((await readBody(req)) || "{}");
          const image = String(body.image || "");
          const mime = body.mime === "image/png" ? "image/png" : "image/jpeg";
          if (image.length < 80 || image.length > 2500000) return send(res, 400, { error: "Take a photo of the writing first." });
          const said = String(body.said || "").slice(0, 400);
          const text = await readWriting(image, mime, said);
          return send(res, 200, { text });
        } catch (err) {
          const msg = err instanceof Error ? err.message : "fail";
          if (msg.includes(NO_KEY)) return send(res, 503, { error: KEY_HELP });
          console.error("read failed:", msg.slice(0, 160));
          return send(res, 502, { error: "I couldn't read the writing." });
        }
      });
      server.middlewares.use("/api/explain", async (req, res) => {
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.end("POST");
          return;
        }
        try {
          const raw = await readBody(req);
          const body = JSON.parse(raw || "{}");
          const question = String(body.question || "Explain this").slice(0, 400);
          const marked = String(body.marked || "").slice(0, 2000);
          const page = String(body.page || "").slice(0, 6000);
          const reply = await ask(question, marked, page);
          const json = parseReply(reply);
          const steps = normalize(Array.isArray(json.steps) ? json.steps.slice(0, 8) : []);
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify({ lesson: String(json.lesson || "lesson"), steps }));
        } catch (err) {
          const msg = err instanceof Error ? err.message : "fail";
          if (msg.includes(NO_KEY)) return send(res, 503, { error: KEY_HELP });
          console.error("explain failed:", msg.slice(0, 180));
          res.statusCode = 502;
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify({ error: "The teacher did not answer." }));
        }
      });
    },
  };
  // The built app is served by `vite preview`; it needs the same API routes as the dev server.
  plugin.configurePreviewServer = plugin.configureServer;
  return plugin;
}


/** What the lesson endpoint sends back, for any shape: marks mapped onto the page, and the analogy line if the story has one. */
function lessonReply(got, rect) {
  const shape = shapeOf(got.json);
  const steps = (got.json.steps || []).map((s, i) => ({
    role: s.role,
    text: String(s.text || "").replace(/\s+/g, " ").trim(),
    // The analogy beat writes nothing on the page; the everyday picture is drawn on its own board.
    draw: s.role === "analogy" ? [] : inkToPage(s.ink, rect, shape === "lesson" ? i : 7),
  }));
  const lessonName = String(got.json.lesson || "lesson");
  const analogyText = String(steps.find((s) => s.role === "analogy")?.text || "").trim();
  return {
    lesson: lessonName,
    shape,
    model: got.model,
    steps,
    analogy: analogyText ? { lesson: lessonName, text: analogyText } : null,
  };
}

function normalize(steps) {
  return steps.map((s) => ({
    text: String(s?.text || "").replace(/\s+/g, " ").trim().slice(0, 240),
    mark: String(s?.mark || "").replace(/\s+/g, " ").trim().slice(0, 160),
    board: Array.isArray(s?.board)
      ? s.board.map((sh) => {
          if (!sh || typeof sh !== "object") return sh;
          const out = { ...sh };
          if (!out.kind && out.type) out.kind = out.type;
          return out;
        })
      : [],
  })).filter((s) => s.text);
}

/** What a feature says when it has no key. The page still loads and can be marked; only the AI answer is off. */
const KEY_HELP = "Key not set: add GEMINI_API_KEY to a .env file (see .env.example) and restart to turn the tutor on.";

function send(res, code, body) {
  res.statusCode = code;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}


function parseReply(reply) {
  const raw = extractJson(reply);
  try {
    return JSON.parse(raw);
  } catch (err) {
    const fixed = raw.replace(/,\s*([}\]])/g, "$1");
    try {
      return JSON.parse(fixed);
    } catch {
      const where = Number(String(err.message).match(/position (\d+)/)?.[1] || 0);
      console.error("bad json near:", raw.slice(Math.max(0, where - 80), where + 80));
      throw err;
    }
  }
}

function extractJson(text) {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("no json");
  return text.slice(start, end + 1);
}

async function ask(question, marked, page) {
  const user = `Question: ${question}\n\nWhat the student marked:\n${marked || "(nothing circled; teach the formula in the page text)"}\n\nPage text around it:\n${page}`;
  const r = await fetch("https://api.deepseek.com/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key("DEEPSEEK_API_KEY")}` },
    body: JSON.stringify({
      model: "deepseek-v4-flash",
      max_tokens: 2500,
      thinking: { type: "disabled" },
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: user },
      ],
    }),
  });
  if (!r.ok) throw new Error("status");
  const data = await r.json();
  const text = data.choices?.[0]?.message?.content;
  if (!text) throw new Error("empty");
  return text;
}
