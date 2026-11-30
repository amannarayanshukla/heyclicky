import test from "node:test";
import assert from "node:assert/strict";
import { check, repair, circledNameHints, SOLVE_ROLES } from "./lesson-check.mjs";

const page = "object distance (u) image distance (v) focal length (f) mirror 1/v + 1/u = 1/f";
const reading = { what: "a mirror", parts: [{ name: "mirror" }], formulas: ["1/v + 1/u = 1/f"], formula_here: "" };

const axis = { kind: "line", color: "ink", from: [0.1, 0.6], to: [0.9, 0.6] };
const arc = { kind: "path", color: "ink", points: [[0.7, 0.2], [0.78, 0.6], [0.7, 0.9]] };
const pole = { kind: "label", color: "ink", x: 0.62, y: 0.5, text: "pole" };
const candle = (x, color) => ({ kind: "line", color, from: [x, 0.6], to: [x, 0.28] });

function step(role, text, board) {
  return { role, text, mark: "mirror formula", board };
}

const see = "Here is the mirror on its axis, with the pole where the axis meets the glass.";
const boards = [
  [axis, arc, pole],
  [axis, arc, pole, candle(0.25, "blue")],
  [axis, arc, pole, candle(0.25, "blue"), candle(0.4, "red")],
  [axis, arc, pole, candle(0.25, "blue"), candle(0.4, "ink"), candle(0.55, "red")],
  [axis, arc, pole, candle(0.25, "blue"), candle(0.4, "ink"), candle(0.55, "ink"), { kind: "arrow", color: "red", from: [0.7, 0.6], to: [0.4, 0.6] }],
  [axis, arc, pole, { kind: "label", color: "red", x: 0.3, y: 0.75, text: "number line" }],
  [axis, arc, pole, candle(0.25, "blue")],
  [axis, arc, { kind: "label", color: "red", x: 0.4, y: 0.4, text: "where?" }],
];
// analogy board above has only 2 non-labels? axis, arc, pole label, number line label = 2 non-labels. good.
// last board has axis, arc, label = 2 non-labels but boardOk wants length >= 3. has 3. good.
// beat 6 analogy shares axis and arc. good.
// But beat 6 board length 4. non-labels 2. OK.
// beat 8 has 3 shapes. OK.

const texts = [
  see,
  "Take one candle standing on the left, on the side the light travelled from.",
  "Slide that candle closer to the pole and the picture on the board jumps nearer too.",
  "Slide the candle closer once more and the picture jumps again, the same way, only more.",
  "Distances on the side the light came from point backwards, so they come out negative.",
  "The axis is a number line with zero sitting on the pole of this same mirror.",
  "The book writes 1/v + 1/u = 1/f for that agreement.",
  "The candle sits at the centre, so where does the picture sit?",
];
const roles = ["see", "case", "move", "move", "pattern", "analogy", "book", "yours"];

function lesson(overrides = {}) {
  const steps = roles.map((role, i) => step(role, texts[i], boards[i].map((sh) => ({ ...sh }))));
  const base = { lesson: "sign", demo: "slide the candle", formula: "1/v + 1/u = 1/f", steps };
  return { ...base, ...overrides, steps: overrides.steps || steps };
}

test("a demo lesson passes", () => {
  const verdict = check(lesson(), reading, page);
  assert.equal(verdict.ok, true, verdict.reasons.join(" | "));
});

test("a glossary is rejected", () => {
  const steps = roles.map((role, i) => step(role, i === 0 ? "u is the object distance from the pole of the mirror." : texts[i], boards[0]));
  const verdict = check(lesson({ steps }), reading, page);
  assert.equal(verdict.ok, false);
  assert.ok(verdict.reasons.some((r) => r.includes("defines a symbol")));
});

test("1/R is rejected", () => {
  const steps = roles.map((role, i) => step(role, texts[i], boards[i]));
  steps[6] = step("book", "The book writes 1/v + 1/u = 1/R for that agreement.", boards[6]);
  const verdict = check(lesson({ steps, formula: "1/v + 1/u = 1/R" }), reading, page);
  assert.equal(verdict.ok, false);
  assert.ok(verdict.reasons.some((r) => r.includes("does not print")));
});

test("a beat with no pen marks is only a warning", () => {
  const verdict = check(lesson(), reading, page);
  assert.equal(verdict.ok, true, verdict.reasons.join(" | "));
  assert.ok(verdict.warnings.some((r) => r.includes("writes nothing")));
});

test("repair sets roles by order and keeps four pen marks", () => {
  const steps = roles.map((role, i) => step(role, texts[i], []));
  steps[1].role = "see";
  steps[2].ink = [1, 2, 3, 4, 5].map(() => ({ kind: "circle", box: [0, 0, 100, 100] }));
  const fixed = repair(lesson({ steps }));
  assert.equal(fixed.steps[1].role, "case");
  assert.equal(fixed.steps[2].ink.length, 4);
});

test("circledNameHints includes part phrases and reading.what words", () => {
  const hints = circledNameHints({
    what: "a converging lens on the page",
    parts: [{ name: "convex_mirror" }, { name: "focal length" }],
  });
  assert.ok(hints.includes("convex mirror") || hints.includes("convex"));
  assert.ok(hints.includes("mirror"));
  assert.ok(hints.includes("focal") || hints.includes("focal length"));
  assert.ok(hints.includes("converging") || hints.includes("lens"));
});

test("see-beat may name via reading.what when parts use different wording", () => {
  const steps = roles.map((role, i) =>
    step(role, i === 0 ? "Okay, look at this converging lens and why the rays bend." : texts[i], boards[i]),
  );
  const verdict = check(
    lesson({ steps }),
    { what: "converging lens", parts: [{ name: "optical_centre" }], formulas: ["1/v - 1/u = 1/f"], formula_here: "" },
    page + " converging lens optical centre 1/v - 1/u = 1/f",
  );
  assert.equal(verdict.ok, true, verdict.reasons.join(" | "));
});

test("a short answer is a smaller cut of the same story and keeps its own roles", () => {
  const lesson = { shape: "short", steps: [
    { role: "see", text: "That minus sign is there because distances are measured from the pole.", ink: [] },
    { role: "book", text: "So the book writes u as negative for a real object.", ink: [] },
    { role: "nonsense", text: "And that is all there is to it.", ink: [] },
  ] };
  repair(lesson);
  assert.deepEqual(lesson.steps.map((s) => s.role), ["see", "book", "point"]);
  assert.equal(check(lesson, {}, page).ok, true);
});

test("a short answer cannot run to a full lesson, and a summary needs at least three points", () => {
  const beat = { role: "point", text: "One idea stated in a full sentence.", ink: [] };
  assert.equal(check({ shape: "short", steps: Array(6).fill(beat) }, {}, page).ok, false);
  assert.equal(check({ shape: "summary", steps: [beat, beat] }, {}, page).ok, false);
  assert.equal(check({ shape: "summary", steps: [beat, beat, beat] }, {}, page).ok, true);
});

test("a worked solution is repaired to its own step names", () => {
  const lesson = { steps: Array.from({ length: 8 }, () => ({ role: "see", text: "A full spoken sentence for this step here.", ink: [] })) };
  repair(lesson, SOLVE_ROLES);
  assert.deepEqual(lesson.steps.map((s) => s.role), SOLVE_ROLES);
});
