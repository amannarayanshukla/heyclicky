import type { Shape } from "./clicky/shapes";
import { markBox, passage, place } from "./explain";

/** `?model=lite` in the address picks another lesson model; without it the server uses Gemini Flash. */
const MODEL = new URLSearchParams(window.location.search).get("model") ?? "";

/** `onPhoto`: the learner is looking at their own photo, so every question is about it. */
export type AskOpts = { level?: string; photo?: string; said?: string; onPhoto?: boolean };

/** Pass 1 structure from `/api/solve` — optional for UI (spoken see-beat carries the read). */
export type Ground = {
  questionText: string;
  questionLabel?: string;
  goal?: string;
  keySpans: { text: string; box: [number, number, number, number] }[];
  hasPrintedFigure?: boolean;
};

/**
 * The model never sees the student's circle, only the photo; box numbers in a sentence do not stop it
 * solving a neighbouring question. So wash out everything outside the mark. Same size, so ink still lines up.
 */
async function fadeOutside(photo: string, box: { x: number; y: number; w: number; h: number }) {
  const img = new Image();
  img.src = photo;
  await img.decode();
  const c = document.createElement("canvas");
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const g = c.getContext("2d")!;
  g.drawImage(img, 0, 0);
  const pad = 0.02;
  const x = Math.max(0, box.x - pad) * c.width;
  const y = Math.max(0, box.y - pad) * c.height;
  const w = Math.min(1, box.x + box.w + pad) * c.width - x;
  const h = Math.min(1, box.y + box.h + pad) * c.height - y;
  g.fillStyle = "rgba(255,255,255,0.88)";
  g.fillRect(0, 0, c.width, y);
  g.fillRect(0, y + h, c.width, c.height - y - h);
  g.fillRect(0, y, x, h);
  g.fillRect(x + w, y, c.width - x - w, h);
  return c.toDataURL("image/jpeg", 0.92);
}

export async function fakeAsk(question: string, marks: Shape[], pageId: string, opts: AskOpts = {}) {
  const level = opts.level || "school";
  const q = question.trim().toLowerCase();
  // Anything asked on a photo goes to the model that can see it, not only the literal "solve this".
  if (q === "solve this" || (opts.onPhoto && opts.photo)) {
    if (!opts.photo) throw new Error("Take a photo of the question first.");
    const box = marks.length ? markBox(marks) : null;
    const seen = box ? await fadeOutside(opts.photo, box).catch(() => opts.photo!) : opts.photo;
    const comma = seen.indexOf(",");
    const image = comma >= 0 ? seen.slice(comma + 1) : seen;
    const res = await fetch("/api/solve", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        // The student's own circle beats the sample button's built-in hint about which question to solve.
        image, mime: "image/jpeg", question, said: box ? "" : opts.said || "", level, model: MODEL,
        ...(box ? { box } : {}),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string; lesson?: string; steps?: { text?: string; draw?: unknown[] }[];
      analogy?: { lesson?: string; text?: string } | null;
      figure?: { svg?: string; svgs?: string[]; beats?: number[]; captions?: string[]; recipe?: object; error?: string } | null;
      working?: unknown;
      ground?: Ground | null;
    };
    if (!res.ok) throw new Error(data.error || "I couldn't solve that from the photo.");
    const steps = (data.steps || []).map((s) => ({
      text: String(s.text || "").replace(/\s+/g, " ").trim(),
      stage: "solve",
      draw: Array.isArray(s.draw) ? s.draw as Record<string, unknown>[] : [],
    })).filter((s) => s.text);
    if (steps.length !== 8) throw new Error("The solution came back incomplete. Tap Ask to try again.");
    const last = steps[steps.length - 1];
    const working = Array.isArray(data.working)
      ? data.working.map((line) => String(line || "").replace(/\s+/g, " ").trim()).filter(Boolean)
      : [];
    return {
      say: last.text,
      draw: last.draw,
      steps,
      lesson: data.lesson || "solve",
      analogy: data.analogy ?? null,
      figure: data.figure ?? null,
      working,
      ground: data.ground ?? null,
    };
  }
  const pack = passage(pageId, marks);
  // On a book page every question goes to the model with eyes.
  // "Explain this" needs a mark to mean anything; any other question with no mark is about the whole page.
  if (q === "explain this" && !pack.box) throw new Error("Circle something on the page first.");
  const box = pack.box ?? { x: 0, y: 0, w: 1, h: 1 };
  const res = await fetch("/api/lesson", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ pageId, question, box, marked: pack.marked, page: pack.page, level, model: MODEL }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string; lesson?: string; steps?: unknown;
    analogy?: { lesson?: string; text?: string } | null;
  };
  if (!res.ok) throw new Error(data.error || "The teacher did not answer.");
  const steps = place(pageId, data.steps, marks);
  if (!steps.length) throw new Error("The lesson came back incomplete. Tap Ask to try again.");
  const last = steps[steps.length - 1];
  return { say: last.text, draw: last.draw, steps, lesson: data.lesson || "lesson", analogy: data.analogy ?? null };
}
