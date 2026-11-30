import fs from "node:fs";
import { key } from "./env.mjs";

const PROMPT = `A student just called you the night before the exam: "bro, can you explain this?" They circled something on a textbook page.
Two images follow in the user message: the circled crop first, then the whole page. Look at them.
You are that friend. Explain it the way CS50's David Malan runs a demo at the board, but over the phone: plain words, warm, a little casual, no lecture voice.
It is ONE story told in eight beats, not eight facts. Every beat picks up from the last one ("Okay so...", "Now watch...", "See what happened?", "So when the book says...").

Your words are SPOKEN by a voice, never shown as a paragraph. Write them the way you would say them out loud: 14 to 36 words, numbers and formulas in words ("one over v", "zero point two"), no brackets, no lists of definitions. Say a little more than the bare minimum: name the number, say where it sits, and say what that means for the next step.

While you talk, you write on the page itself with a thin red pen, like a teacher marking up a slide. Each beat adds ONE new pen mark on the FIRST image, the crop: the single thing that beat is talking about. The only exception is reading a point off a graph, described below. Marks from earlier beats stay on the page, so never draw the same mark twice.
Pen marks use coordinates from 0 to 1000 on the first image, y before x.
The first image has a faint blue reference grid drawn over it, with numbers along the top (x) and down the left (y), 0 to 1000. The grid is ours, not the book's: never mention it, and read every coordinate off it instead of estimating. Keep every mark tight and light:
{"kind":"circle","box":[ymin,xmin,ymax,xmax]} a thin ring around one word, symbol, number or small part of a figure — never a fat oval around a whole graph.
{"kind":"dot","at":[y,x]} a small filled point on a graph.
{"kind":"dash","from":[y,x],"to":[y,x],"text":"0.2 A"} a dashed construction line. On a graph: from the data point, one dash runs straight down (or up) until it meets the printed horizontal axis, and one runs straight sideways until it meets the printed vertical axis. The "to" end must sit ON the axis line, not halfway in empty space. "text" is the reading where the dash lands ("0.2 A", "0.5 V"); the page writes it there for you.
{"kind":"underline","box":[ymin,xmin,ymax,xmax]} underlines a short printed phrase.
{"kind":"arrow","from":[y,x],"to":[y,x]} points from empty space at the thing.
{"kind":"note","at":[y,x],"text":"..."} writes at most 14 characters in empty space (for example "0.2 A" or "0.5 V").
Every mark sits exactly on the thing that beat talks about. Prefer a tight circle, a dot, or a dash over a big ring.

On a graph specifically: do not only circle the point. One reading is three marks: a dot ON the plotted line, and one dash to each axis carrying its reading as "text". Do not add separate notes for readings. That is how a teacher reads a graph.

The story, in this order:
1 see: "Okay, look at this." Name the circled idea in plain words (the same words you put in reading.parts names — for example "mirror", "lens", "graph"). Say why it matters. Circle the whole idea tightly, or the figure title — not a huge loop.
2 case: pick one concrete thing already on the page: one point, one number, one object. On a graph: put a dot on the first point, dash all the way to both printed axes, label both readings, and say them out loud.
3 move: change one thing. Say what moved and what the new readings are. New dot, new dashes all the way to both axes, new labels.
4 move: change that same thing again, so the student can guess the pattern before you say it. Same full dash-to-axes treatment.
5 pattern: "See? Every time..." Name the pattern in plain words, and say what stays constant. No formula yet.
6 analogy: "It's basically like..." an everyday thing a student knows, tied back to the numbers you just read. No pen mark on this beat: the page draws the everyday picture itself, so its ink is [].
7 book: "So when the book writes ..." the formula printed on the page, read out in words, tied back to those readings. Circle the printed formula tightly.
8 yours: a quick question back using one of those readings. It ends with a question mark.

Do not start with "You marked", "You circled", or "u is". Never list definitions.
Never invent a formula. formula is the beat-7 formula exactly as the page prints it, or empty. Never write 1/R unless the page prints it.

Also say what you saw, so the lesson can be checked.
Reply with JSON only:
{"lesson":"short-name","shape":"lesson","reading":{"what":"one sentence","parts":[{"name":"mirror"}],"formulas":["only formulas printed on the page"]},"formula":"","steps":[{"role":"see","text":"...","ink":[{"kind":"circle","box":[100,200,300,600]}]}]}
For shape "lesson", steps has exactly 8 objects with roles see, case, move, move, pattern, analogy, book, yours.

The eight beats are how you explain. Not every question is "explain this", so pick the shape from what the student actually asked and set "shape":
"lesson": the full eight-beat story. Use it when they ask you to explain or teach the marked thing ("explain this", "what is this", "I don't get it").
"short": a smaller cut of the SAME story, 1 to 4 beats, for a specific question about it ("why is this negative?", "what does this symbol mean?", "is this the same as that?"). Answer the question in the first beat while marking the exact thing it is about. Then add only the beats that earn their place, in story order, with their usual roles (see, case, move, pattern, analogy, book, yours); skip the rest. Stop when the question is answered.
"summary": 3 to 5 beats, each with role "point", when they ask for a summary or the main ideas of the page or the marked part. Each beat says one main idea in the order the page builds it and marks where the page says it. No analogy beat.
Every rule about how you speak and how you mark applies to all three shapes.`;

const LEVELS = {
  child: "The student is five years old. Use tiny words, toys and snacks. No technical terms except the one on the page.",
  school: "The student is in class 10.",
  college: "The student is in college. Use the precise terms and say why the rule holds.",
  expert: "The student is an expert. Be exact and brief, and name the assumptions behind the rule.",
};

const MODELS = { gemini: "gemini-3.5-flash", lite: "gemini-flash-lite-latest", glm: "glm-5.3-flash" };

/** The lesson always comes from the good model unless the request or LESSON_MODEL names another. */
export function pickModel(asked) {
  if (asked in MODELS) return asked;
  return process.env.LESSON_MODEL in MODELS ? process.env.LESSON_MODEL : "gemini";
}

export async function teachFromImages({ crop, page, question, marked, pageText, reasons, level, model }) {
  const ask = userPrompt({ question, marked, pageText, reasons, level });
  const first = pickModel(model);
  const other = first === "gemini" ? "lite" : "gemini";
  // OpenRouter serves the same model on a separate bill, so a Gemini billing or quota failure does not stop a lesson.
  let last = new Error("lesson failed");
  for (const which of [first, "openrouter", other]) {
    try {
      const text = which === "openrouter"
        ? await openrouter([{ mime: "image/png", data: crop.toString("base64") }, { mime: "image/png", data: page.toString("base64") }], ask)
        : await call(which, crop, page, ask);
      return { model: which === "openrouter" ? "openrouter" : MODELS[which], json: parse(text) };
    } catch (err) {
      last = err instanceof Error ? err : new Error("fail");
      console.error(which + " failed:", last.message.slice(0, 160));
    }
  }
  throw last;
}

function call(which, crop, page, ask) {
  return which === "glm" ? glm(crop, page, ask) : gemini(crop, page, ask, MODELS[which]);
}

function userPrompt({ question, marked, pageText, reasons, level }) {
  const fix = reasons?.length
    ? "\n\nYour previous reply was rejected:\n" + reasons.map((r) => "- " + r).join("\n") + "\nReply again with the full JSON, fixing every reason."
    : "";
  const who = LEVELS[level] || LEVELS.school;
  return PROMPT + "\n\n" + who + "\n\nQuestion: " + question + "\n\nMarked text:\n" + (marked || "(the circle is on the figure)") + "\n\nPage text:\n" + pageText + fix;
}

function parse(text) {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("no json");
  let raw = text.slice(start, end + 1);
  raw = raw.replace(/([{,])\s*([A-Za-z_][A-Za-z0-9_]*)"\s*:/g, '$1"$2":');
  raw = raw.replace(/,\s*([}\]])/g, "$1");
  let json;
  try {
    json = JSON.parse(raw);
  } catch (err) {
    raw = closeJson(raw);
    try {
      json = JSON.parse(raw);
    } catch (err2) {
      const where = Number(String(err.message).match(/position (\d+)/)?.[1] || 0);
      fs.writeFileSync("/tmp/clicky-lesson.txt", text);
      console.error("bad lesson json:", text.slice(Math.max(0, where - 80), where + 80));
      throw err2;
    }
  }
  if (Array.isArray(json.steps)) {
    for (const step of json.steps) {
      if (!Array.isArray(step.ink)) step.ink = [];
      step.ink = step.ink.map((mark) => {
        if (!mark || typeof mark !== "object") return mark;
        if (!mark.kind && mark.type) mark.kind = mark.type;
        return mark;
      });
    }
  }
  return json;
}

async function gemini(crop, page, prompt, model) {
  const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent", {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key("GEMINI_API_KEY") },
    signal: AbortSignal.timeout(60000),
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: "You reply with JSON only. You teach from the images." }] },
      contents: [{
        role: "user",
        parts: [
          { inline_data: { mime_type: "image/png", data: crop.toString("base64") } },
          { inline_data: { mime_type: "image/png", data: page.toString("base64") } },
          { text: prompt },
        ],
      }],
      generationConfig: { temperature: 0.4, responseMimeType: "application/json", maxOutputTokens: 8192 },
    }),
  });
  if (!r.ok) throw new Error("gemini " + r.status);
  const data = await r.json();
  const parts = data.candidates?.[0]?.content?.parts || [];
  const text = parts.map((p) => p.text || "").join("");
  if (!text) throw new Error("gemini empty");
  return text;
}

async function glm(crop, page, prompt) {
  const r = await fetch("https://api.z.ai/api/coding/paas/v4/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer " + key("ZHIPU_API_KEY") },
    signal: AbortSignal.timeout(60000),
    body: JSON.stringify({
      model: "glm-5.3-flash",
      max_tokens: 6000,
      reasoning_effort: "low",
      messages: [{
        role: "user",
        content: [
          { type: "text", text: prompt },
          { type: "image_url", image_url: { url: "data:image/png;base64," + crop.toString("base64") } },
          { type: "image_url", image_url: { url: "data:image/png;base64," + page.toString("base64") } },
        ],
      }],
    }),
  });
  if (!r.ok) throw new Error("glm " + r.status);
  const data = await r.json();
  const text = data.choices?.[0]?.message?.content;
  if (!text) throw new Error("glm empty");
  return text;
}

function closeJson(raw) {
  let s = raw.trimEnd();
  const last = Math.max(s.lastIndexOf("}"), s.lastIndexOf("]"));
  if (last > 0) s = s.slice(0, last + 1);
  const stack = [];
  let inStr = false;
  let esc = false;
  for (const ch of s) {
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === "{" || ch === "[") stack.push(ch);
    else if (ch === "}" || ch === "]") stack.pop();
  }
  while (stack.length) {
    const open = stack.pop();
    s += open === "{" ? "}" : "]";
  }
  return s;
}


const STRUCTURE = `A student marked (circled or boxed) one question on a homework photo. Your job is ONLY to structure that marked question — do not solve it.
Read the photo carefully. Focus on the marked region (the circle or box the student drew). If the page has multiple questions, ignore unmarked stems and copy only the marked one.

Return JSON only:
{"questionText":"...","questionLabel":"Q10","goal":"...","askSpan":{"text":"...","box":[ymin,xmin,ymax,xmax]},"keySpans":[{"text":"...","box":[ymin,xmin,ymax,xmax]}],"hasPrintedFigure":false}

Rules:
- questionText: copy the marked question faithfully (full stem + any printed options that belong to it).
- questionLabel: short label if printed (e.g. "Q10", "10."), else omit or empty.
- goal: what the question asks to find, in a short phrase.
- askSpan: the short printed phrase that says what to find (for example "find the position"), with a tight box on it.
- keySpans: at most 4 entries — numbers, unknowns, or short givens only. Each box is tight [ymin,xmin,ymax,xmax] in 0–1000 image space (y before x), sitting exactly on that span.
- hasPrintedFigure: true only if a printed diagram belongs to the marked question.
Do not invent spans outside the marked question. Do not solve.`;

/** Alias of STRUCTURE for inclusion tests and Pass 1 callers. */
export const STRUCTURE_PROMPT = STRUCTURE;

/**
 * Keep at most 4 keySpans with trimmed text and a valid 4-number box in 0–1000.
 * @param {unknown} raw
 * @returns {{ text: string; box: [number, number, number, number] }[]}
 */
export function clampKeySpans(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw) {
    if (out.length >= 4) break;
    if (!item || typeof item !== "object") continue;
    const text = String(item.text ?? "").trim();
    if (!text) continue;
    const box = item.box;
    if (!Array.isArray(box) || box.length !== 4) continue;
    const nums = box.map(Number);
    if (nums.some((n) => !Number.isFinite(n) || n < 0 || n > 1000)) continue;
    out.push({ text, box: /** @type {[number, number, number, number]} */ (nums) });
  }
  return out;
}

/**
 * Pass 1: structure the marked question from the homework photo.
 * @param {{ image: string; mime: string; question?: string; said?: string; box?: { x: number; y: number; w: number; h: number }; level?: string; model?: string }} args
 * @returns {Promise<{ ok: boolean; ground?: { questionText: string; questionLabel?: string; goal?: string; keySpans: { text: string; box: [number, number, number, number] }[]; hasPrintedFigure?: boolean }; error?: string; model?: string }>}
 */
/** Gemini system line for Pass 1 structure (via callOne → geminiOne). */
export const STRUCTURE_SYSTEM = "You reply with JSON only. Structure the marked question; do not solve.";

/** Gemini system line for Pass 2 / single-pass solve. */
export const SOLVE_SYSTEM = "You reply with JSON only. You solve from the photo.";

/** Mark-box coords line for asks; empty when box absent/invalid (solve must not invent focus text). */
export function markRegionHint(box) {
  if (box && Number.isFinite(box.x) && Number.isFinite(box.y) && Number.isFinite(box.w) && Number.isFinite(box.h)) {
    return `\nStudent mark box (normalized 0–1 on the photo): x=${box.x}, y=${box.y}, w=${box.w}, h=${box.h}. Focus on that marked region.`;
  }
  return "";
}

/**
 * Keep a span only where two independent reads put it in the same place, averaged.
 * The model occasionally boxes the wrong words; an underline in the wrong place is worse than none.
 * @param {{ text: string; box: number[] }[]} a
 * @param {{ text: string; box: number[] }[] | null} b second read, or null when it failed (then a stands)
 */
export function agreeSpans(a, b) {
  if (!b) return a;
  return a.flatMap((s) => {
    const o = b.find((t) => t.text === s.text);
    if (!o || s.box.some((v, i) => Math.abs(v - o.box[i]) > 30)) return [];
    return [{ text: s.text, box: s.box.map((v, i) => Math.round((v + o.box[i]) / 2)) }];
  });
}

export async function structureFromPhoto({ image, mime, question, said, box, level, model }) {
  const who = LEVELS[level] || LEVELS.school;
  // Pass 1 keeps a soft no-box focus line; solve uses markRegionHint alone (empty without box).
  const markHint = markRegionHint(box) || "\nFocus on the circled or boxed region the student marked.";
  const ask = STRUCTURE + "\n\n" + who + "\n\nQuestion from the student: " + (question || "Structure the marked question") +
    (said ? "\nThey also said: " + said : "") + markHint;
  const first = pickModel(model);
  const order = [first, "openrouter", "lite", "gemini", "glm"].filter((m, i, a) => a.indexOf(m) === i);
  let last = "structure failed";
  for (const which of order) {
    try {
      const [text, again] = await Promise.all([
        callOne(which, image, mime, ask, STRUCTURE_SYSTEM),
        callOne(which, image, mime, ask, STRUCTURE_SYSTEM).then(parse).catch(() => null),
      ]);
      const json = parse(text);
      const questionText = String(json.questionText || "").trim();
      if (!questionText) {
        last = "empty questionText";
        continue;
      }
      const ground = {
        questionText,
        keySpans: agreeSpans(clampKeySpans(json.keySpans), again && clampKeySpans(again.keySpans)),
      };
      const [askSpan] = clampKeySpans([json.askSpan]);
      if (askSpan) ground.askSpan = askSpan;
      const label = String(json.questionLabel || "").trim();
      if (label) ground.questionLabel = label;
      const goal = String(json.goal || "").trim();
      if (goal) ground.goal = goal;
      if (typeof json.hasPrintedFigure === "boolean") ground.hasPrintedFigure = json.hasPrintedFigure;
      return { ok: true, ground, model: which === "openrouter" ? "openrouter" : MODELS[which] };
    } catch (err) {
      last = err instanceof Error ? err.message : "fail";
      console.error(which + " structure failed:", last.slice(0, 160));
    }
  }
  return { ok: false, error: last };
}

const SOLVE = `A student snapped a photo of a homework question and said: "bro, can you solve this?"
The image follows. Ground first: read or paraphrase the marked question on the page (ignore unmarked neighbor stems on a multi-question sheet). Solve only that marked question.
You are that friend the night before the exam. Teach it the way CS50's David Malan would at the board over the phone: plain words, warm, one connected story in eight beats.
Your words are SPOKEN: 16 to 40 words each, numbers and formulas in words, no lists of definitions.
Every beat must teach, not just compute: say WHAT you are doing, WHY that step, and HOW the numbers move.

Teacher rhythm: ground and name the goal, then draw a proper figure first, then write numbered working steps. Do not jump straight into algebra before the figure.
When a diagram helps (mirrors, lenses, rays, circuits), emit a brick recipe the board can draw. Prefer kind "light_rays" for ray diagrams (for example convex_mirror / concave_mirror with object distance u). Put the recipe in "recipe" as {title, parts:[{id, kind, type, u, f, unit, step, what, object, image}, ...]}. Give u (object distance) and f (focal length) as plain positive numbers exactly as the question states them, with their unit (for example u 25, f 10, unit "cm"); the board works out the scale. When the question is about mirrors or lenses but gives no numbers (name the mirror, will an image form, why is this mirror used), still draw typical cases: one light_rays part for every case the question lists (one per option or sub-part, up to 10), in the order you explain them, each with f 1, unit "f", and a typical u (2 for concave_mirror or convex_lens, 1.5 for convex_mirror or concave_lens). Each part must show the REAL situation, not a generic textbook case. "what" is a one-line caption of the situation in plain words. "object" and "image" are short names (1 to 3 words) for what the object and the image really are there, and they replace the labels Object and Image on the drawing. Choose u so the rays behave as they do in real life:
- a lamp, torch or headlight: concave_mirror, u 1 (bulb at the focus, light leaves as a straight parallel beam); object "Bulb", image "".
- a rear-view or shop security mirror: convex_mirror, u 3 (things behind look small and upright, so a wide area fits in); object "Car behind", image "Small upright image".
- a solar furnace, solar cooker or burning glass: concave_mirror or convex_lens, u 6 (the sun is very far, its rays come in almost parallel and meet at the focus); object "Sun, far away", image "Hot spot".
- a shaving, make-up or dentist mirror: concave_mirror, u 0.5 (face inside the focus, enlarged upright image); object "Face", image "Enlarged image".
On the step that shows a part, say what is physically there in the order light travels (where the light source or object sits, what the mirror or lens does to the rays, what comes out) and why that makes this mirror or lens the right choice. Use the same names as on the drawing.
Each part has "step": the role of the step on which you talk about that part, one of "figure", "method", "work", "answer", "next". The board shows a part exactly while that step is spoken, so that step's text must be about that part and no other case. Give each part its own step when there are up to five parts; with more, put two or three on the same step and talk about them together there. Go in order: the first part on "figure". Set recipe to null only when no such figure fits the question.
Also emit "working": an array of short numbered lines the student can read on the board. Use this strict teacher format:
- Step 1: Given (known values with sign convention)
- Step 2: Formula (the one relation used next)
- Step 3: Substitute (plug values, simplified cleanly)
- Step 4: Answer (value + nature/units)
Use 4 to 6 lines, each starting exactly with "Step N:". Keep each line under 100 characters. Use compact math text (for example: "1/v = 1/f - 1/u"). Avoid paragraph-style prose in working lines.

While you talk, write on the PHOTO itself with a thin red pen. Page highlights must be sparse — prefer the Pass 1 keySpans boxes when they are supplied in the ask; do not invent fat freeform page ink boxes outside those keySpans. Coordinates are 0 to 1000 on the image, y before x:
{"kind":"circle","box":[ymin,xmin,ymax,xmax]} tight ring around a given number, unknown, or phrase in the question.
{"kind":"underline","box":[ymin,xmin,ymax,xmax]} underlines a short given.
{"kind":"dot","at":[y,x]} a small point if there is a figure.
{"kind":"dash","from":[y,x],"to":[y,x]} a dashed construction line on a figure.
{"kind":"arrow","from":[y,x],"to":[y,x]} points at the next thing.
{"kind":"note","at":[y,x],"text":"..."} at most 14 characters of working (for example "u=-20", "1/v=-1/20").

A worked solution has its own eight steps:
1 read: Ground — read or paraphrase the marked question; confirm which item. Soft circle on the stem/ask if useful.
2 goal: Goal — what are we finding? Circle the ask / first keySpan once.
3 givens: Givens — name 2–4 key facts only; underline those keySpans. Do not paint the whole stem.
4 figure: Figure — point at the brick recipe / setup. Figure before algebra.
5 method: Method — say why this formula fits, and one short breath on why not an alternative that almost fits.
6 work: Work — narrate the numbered working[] as it reveals (substitute and simplify out loud).
7 answer: Answer + check (sign, units, or nature). Match Step 4.
8 next: Offer a light what-if or slight variation — ask if they want it; do not fully solve a second problem unless they continue.

Never invent formulas that are not needed. Never skip the arithmetic. Reply with JSON only:
{"lesson":"solve","reading":{"what":"one sentence","parts":[{"name":"unknown"}],"formulas":[]},"formula":"","recipe":null,"working":["Step 1: ...","Step 2: ...","Step 3: ...","Step 4: ..."],"steps":[{"role":"read","text":"...","ink":[]}]}
steps has exactly 8 objects with roles read, goal, givens, figure, method, work, answer, next.`;

/** Alias of SOLVE for inclusion tests and callers that need the prompt text. */
export const SOLVE_PROMPT = SOLVE;

/**
 * Page ink for the first three solve steps, one different thing per step so the page moves with the voice:
 * read: nothing new (the student's own mark is already on the question); goal: circle what is asked;
 * givens: underline every given.
 * @param {{ keySpans?: { text: string; box: number[] }[]; askSpan?: { text: string; box: number[] } } | null | undefined} ground
 * @param {string} role
 * @returns {object[]}
 */
export function inkFromGround(ground, role) {
  if (role === "goal") return ground?.askSpan ? [{ kind: "circle", box: [...ground.askSpan.box] }] : [];
  if (role === "givens") {
    return (Array.isArray(ground?.keySpans) ? ground.keySpans : [])
      .filter((span) => Array.isArray(span?.box) && span.box.length === 4)
      .map((span) => ({ kind: "underline", box: [...span.box] }));
  }
  return [];
}

/**
 * Ground is usable only when it has non-empty questionText (shared by ask append + ink replace).
 * @param {unknown} ground
 * @returns {boolean}
 */
export function isUsableGround(ground) {
  return !!(ground && typeof ground === "object" && String(/** @type {{ questionText?: unknown }} */ (ground).questionText || "").trim());
}

/**
 * When usable ground is present, replace page ink on see / case / first move with keySpan ink.
 * Later beats keep model ink (figure notes, etc.). No-op if ground is not usable.
 * @param {object} json
 * @param {{ questionText?: string; keySpans?: { text: string; box: [number, number, number, number] }[] } | null | undefined} ground
 */
export function applyKeySpanInk(json, ground) {
  if (!isUsableGround(ground) || !Array.isArray(json?.steps)) return;
  // By position, not by the role the model wrote: the first three steps are always read, goal, givens.
  ["read", "goal", "givens"].forEach((role, i) => {
    const step = json.steps[i];
    if (step && typeof step === "object") step.ink = inkFromGround(ground, role);
  });
}

/**
 * Append Pass 1 ground into the solve ask so the model solves the structured stem.
 * @param {string} ask
 * @param {{ questionText?: string; questionLabel?: string; goal?: string; keySpans?: { text: string; box: [number, number, number, number] }[]; hasPrintedFigure?: boolean } | null | undefined} ground
 */
function withGroundAsk(ask, ground) {
  if (!isUsableGround(ground)) return ask;
  const text = String(ground.questionText || "").trim();
  let block = "\n\nPass 1 ground (solve THIS marked question only; do not invent page ink boxes outside these keySpans):\n";
  const label = String(ground.questionLabel || "").trim();
  if (label) block += "questionLabel: " + label + "\n";
  block += "questionText: " + text + "\n";
  const goal = String(ground.goal || "").trim();
  if (goal) block += "goal: " + goal + "\n";
  if (typeof ground.hasPrintedFigure === "boolean") block += "hasPrintedFigure: " + ground.hasPrintedFigure + "\n";
  const spans = Array.isArray(ground.keySpans) ? ground.keySpans : [];
  if (spans.length) {
    block += "keySpans:\n";
    for (const span of spans) {
      block += "- text=" + JSON.stringify(String(span.text || "")) + " box=" + JSON.stringify(span.box) + "\n";
    }
  } else {
    block += "keySpans: []\n";
  }
  block += "Page circle/underline ink on early beats must use only these keySpan boxes. Do not invent other page highlight boxes.";
  return ask + block;
}

/**
 * Pass 2: teacher solve from the homework photo.
 * @param {{ image: string; mime: string; question?: string; said?: string; box?: { x: number; y: number; w: number; h: number }; level?: string; model?: string; ground?: { questionText: string; questionLabel?: string; goal?: string; keySpans: { text: string; box: [number, number, number, number] }[]; hasPrintedFigure?: boolean } }} args
 */
export async function solveFromPhoto({ image, mime, question, said, box, level, model, ground }) {
  const who = LEVELS[level] || LEVELS.school;
  const ask = withGroundAsk(
    SOLVE + "\n\n" + who + "\n\nQuestion from the student: " + (question || "Solve this") +
      (said ? "\nThey also said: " + said : "") + markRegionHint(box),
    ground,
  );
  const first = pickModel(model);
  // OpenRouter sits early: Gemini is currently billing-blocked (402) and GLM often 429.
  const order = [first, "openrouter", "lite", "gemini", "glm"].filter((m, i, a) => a.indexOf(m) === i);
  let last = "solve failed";
  for (const which of order) {
    try {
      const text = await callOne(which, image, mime, ask, SOLVE_SYSTEM);
      const json = parse(text);
      if (isUsableGround(ground)) applyKeySpanInk(json, ground);
      return { model: which === "openrouter" ? "openrouter" : MODELS[which], json };
    } catch (err) {
      last = err instanceof Error ? err.message : "fail";
      console.error(which + " solve failed:", last.slice(0, 160));
    }
  }
  throw new Error(last);
}

async function callOne(which, image, mime, ask, systemInstruction) {
  if (which === "openrouter") return openrouterOne(image, mime, ask);
  if (which === "glm") {
    const buf = Buffer.from(image, "base64");
    return glm(buf, buf, ask);
  }
  return geminiOne(image, mime, ask, MODELS[which], systemInstruction);
}

function openrouterOne(image, mime, prompt) {
  return openrouter([{ mime, data: image }], prompt);
}

/** The same Gemini model through OpenRouter: one prompt, any number of images. */
async function openrouter(images, prompt) {
  const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer " + key("OPENROUTER_API_KEY"),
    },
    signal: AbortSignal.timeout(90000),
    body: JSON.stringify({
      model: "google/gemini-3.5-flash",
      temperature: 0.3,
      response_format: { type: "json_object" },
      messages: [{
        role: "user",
        content: [
          ...images.map((img) => ({ type: "image_url", image_url: { url: "data:" + img.mime + ";base64," + img.data } })),
          { type: "text", text: prompt },
        ],
      }],
    }),
  });
  if (!r.ok) throw new Error("openrouter " + r.status);
  const data = await r.json();
  const text = data.choices?.[0]?.message?.content;
  if (!text) throw new Error("openrouter empty");
  return text;
}

async function geminiOne(image, mime, prompt, model, systemInstruction) {
  const system = systemInstruction || SOLVE_SYSTEM;
  const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent", {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key("GEMINI_API_KEY") },
    signal: AbortSignal.timeout(60000),
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{
        role: "user",
        parts: [
          { inline_data: { mime_type: mime, data: image } },
          { text: prompt },
        ],
      }],
      generationConfig: { temperature: 0.3, responseMimeType: "application/json", maxOutputTokens: 8192 },
    }),
  });
  if (!r.ok) throw new Error("gemini " + r.status);
  const data = await r.json();
  const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
  if (!text) throw new Error("gemini empty");
  return text;
}

export async function readWriting(image, mime, said) {
  const heard = said ? "The person said: " + said + ". Answer that from what is written." : "Do not add a lesson.";
  const prompt = "Read whatever is written in this image. Say it in plain sentences a person can hear. Write formulas in words. " + heard + ' Reply with JSON only: {"text":"..."}';
  const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent", {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key("GEMINI_API_KEY") },
    signal: AbortSignal.timeout(60000),
    body: JSON.stringify({
      contents: [{
        role: "user",
        parts: [
          { inline_data: { mime_type: mime, data: image } },
          { text: prompt },
        ],
      }],
      generationConfig: { temperature: 0.2, responseMimeType: "application/json", maxOutputTokens: 800 },
    }),
  });
  if (!r.ok) throw new Error("gemini " + r.status);
  const data = await r.json();
  const raw = (data.candidates?.[0]?.content?.parts || []).map((part) => part.text || "").join("");
  if (!raw) throw new Error("gemini empty");
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      const json = JSON.parse(raw.slice(start, end + 1));
      const text = String(json.text || "").replace(/\s+/g, " ").trim();
      if (text) return text.slice(0, 1200);
    } catch { /* the words themselves are still usable */ }
  }
  const plain = raw.replace(/```[a-z]*|```/g, "").replace(/\s+/g, " ").trim();
  if (!plain) throw new Error("gemini empty");
  return plain.slice(0, 1200);
}
