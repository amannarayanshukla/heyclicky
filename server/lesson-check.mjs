const ROLES = ["see", "case", "move", "move", "pattern", "analogy", "book", "yours"];
/** A worked solution has its own steps; it is not an explanation wearing the explanation's names. */
export const SOLVE_ROLES = ["read", "goal", "givens", "figure", "method", "work", "answer", "next"];
const SMALL_ROLES = new Set([...ROLES, "point"]);

/** "lesson" is the full eight-beat story. "short" is a smaller cut of the same story; "summary" is a few points. */
export function shapeOf(lesson) {
  return lesson?.shape === "short" || lesson?.shape === "summary" ? lesson.shape : "lesson";
}

export function normFormula(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[−–]/g, "-")
    .replace(/[′’]/g, "'")
    .replace(/[×·]/g, "*")
    .replace(/\s+/g, "");
}

function words(text) {
  return String(text || "").trim().split(/\s+/).filter(Boolean);
}

function glossary(text) {
  const t = String(text || "").trim();
  if (/^(you marked|you circled|this is the)\b/i.test(t)) return true;
  return /^(?:here,\s+|so,\s+)?[a-z](?:['′])?(?:\s+[a-z](?:['′])?){0,2}\s+(?:is|are|stands for|denotes|represents|means)\b/i.test(t);
}

function varsOf(eq) {
  return [...String(eq).toLowerCase().matchAll(/\b[a-z](?:'[a-z]?)?\b/g)].map((m) => m[0]);
}

function pageVars(pageText) {
  const out = new Set();
  for (const m of String(pageText).toLowerCase().matchAll(/\b[a-z](?:'[a-z]?)?\b/g)) {
    if (m[0].length <= 3) out.add(m[0]);
  }
  return out;
}

/** Fixes what costs the lesson nothing: the roles follow the order, and each beat keeps at most three pen marks. */
export function repair(lesson, roles = ROLES) {
  const steps = Array.isArray(lesson?.steps) ? lesson.steps : [];
  const small = roles === ROLES && shapeOf(lesson) !== "lesson";
  steps.forEach((step, i) => {
    if (!step || typeof step !== "object") return;
    // A small shape skips beats freely, so its roles are the model's own; a full one follows the order.
    step.role = small ? (SMALL_ROLES.has(step.role) ? step.role : "point") : roles[i] || step.role;
    step.ink = (Array.isArray(step.ink) ? step.ink : []).filter((m) => m && typeof m === "object").slice(0, 4);
  });
  return lesson;
}

export function check(lesson, reading, pageText, roles = ROLES) {
  const reasons = [];
  const warnings = [];
  const steps = Array.isArray(lesson?.steps) ? lesson.steps : [];
  const shape = shapeOf(lesson);
  if (roles === ROLES && shape !== "lesson") {
    const [lo, hi] = shape === "short" ? [1, 4] : [3, 5];
    if (steps.length < lo || steps.length > hi) reasons.push("A " + shape + " answer has " + lo + " to " + hi + " beats.");
    steps.forEach((step, i) => {
      if (words(step?.text).length < 3) reasons.push("Beat " + (i + 1) + " is empty.");
    });
    return { ok: reasons.length === 0, reasons, warnings };
  }
  if (steps.length !== 8) reasons.push("There are not exactly 8 beats.");
  steps.forEach((step, i) => {
    const role = roles[i];
    if (step?.role !== role) warnings.push("Beat " + (i + 1) + " should be " + role + ".");
    const text = String(step?.text || "");
    const n = words(text).length;
    const shortOk = i === 6 && text.includes("=");
    if (n < 3) reasons.push("Beat " + (i + 1) + " is empty.");
    else if ((!shortOk && n < 6) || n > 55) warnings.push("Beat " + (i + 1) + " is the wrong length.");
    if (glossary(text)) reasons.push("Beat " + (i + 1) + " only defines a symbol.");
    if (!(step?.ink || []).length) warnings.push("Beat " + (i + 1) + " writes nothing on the page.");
    if (i < 6 && text.includes("=")) warnings.push("Beat " + (i + 1) + " states the formula too early.");
  });
  const book = steps[6];
  const yours = steps[7];
  if (yours && !String(yours.text || "").includes("?")) warnings.push("The last beat is not a question.");
  if (yours && String(yours.text || "").includes("=")) warnings.push("The question states a formula.");
  const have = pageVars(pageText || "");
  const formulas = Array.isArray(reading?.formulas) ? reading.formulas : [];
  const claimed = String(lesson?.formula || "");
  const bookText = String(book?.text || "");
  if (String(pageText || "").trim()) {
    for (const eq of [claimed, bookText].filter((s) => s.includes("="))) {
      const missing = varsOf(eq).filter((v) => !have.has(v));
      if (missing.length) reasons.push("The formula uses " + missing.join(", ") + ", which this page does not print.");
    }
  }
  if (reading?.formula_here && normFormula(reading.formula_here) && claimed && normFormula(claimed) !== normFormula(reading.formula_here)) {
    reasons.push("The book line is not the formula in the circled region.");
  }
  if (book && formulas.length && bookText.includes("=")) {
    const hit = formulas.some((f) => normFormula(bookText).includes(normFormula(f)) || normFormula(f).includes(normFormula(bookText).replace(/[^0-9a-z=+*/^-]/g, "")));
    if (!hit && varsOf(bookText).some((v) => !varsOf(formulas.join(" ")).includes(v))) {
      reasons.push("The book line is not a formula from the page.");
    }
  }
  const first = String(steps[0]?.text || "").toLowerCase();
  const nameHints = circledNameHints(reading);
  if (String(pageText || "").trim() && nameHints.length && steps[0] && !nameHints.some((w) => first.includes(w))) {
    reasons.push("The first beat does not name what was circled.");
  }
  return { ok: reasons.length === 0, reasons, warnings };
}

/** Tokens/phrases the see-beat should echo: part names + words from reading.what (≥4 letters). */
export function circledNameHints(reading) {
  const out = [];
  const seen = new Set();
  const add = (raw) => {
    const s = String(raw || "")
      .toLowerCase()
      .replace(/[_-]+/g, " ")
      .replace(/[^a-z0-9'\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!s) return;
    if (s.length >= 4 && !seen.has(s)) {
      seen.add(s);
      out.push(s);
    }
    for (const w of s.split(" ")) {
      if (w.length >= 4 && !seen.has(w)) {
        seen.add(w);
        out.push(w);
      }
    }
  };
  for (const p of reading?.parts || []) add(p?.name);
  add(reading?.what);
  return out;
}
