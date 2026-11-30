import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  STRUCTURE_PROMPT,
  clampKeySpans,
  inkFromGround,
  agreeSpans,
  applyKeySpanInk,
  isUsableGround,
} from "./eye.mjs";

describe("STRUCTURE_PROMPT", () => {
  it("asks for questionText and keySpans", () => {
    const p = STRUCTURE_PROMPT.toLowerCase();
    assert.match(p, /questiontext/);
    assert.match(p, /keyspans/);
    assert.match(p, /marked|circle|box/);
  });
});

describe("clampKeySpans", () => {
  it("keeps at most 4 spans with valid boxes", () => {
    const spans = clampKeySpans([
      { text: "10 cm", box: [10, 10, 40, 200] },
      { text: "f=15", box: [50, 10, 80, 180] },
      { text: "extra1", box: [90, 10, 120, 100] },
      { text: "extra2", box: [130, 10, 160, 100] },
      { text: "drop", box: [170, 10, 200, 100] },
      { text: "bad", box: [1, 2] },
    ]);
    assert.equal(spans.length, 4);
    assert.equal(spans[0].text, "10 cm");
  });
});

describe("inkFromGround", () => {
  const ground = {
    askSpan: { text: "find v", box: [10, 20, 40, 200] },
    keySpans: [
      { text: "u=-20", box: [50, 20, 80, 180] },
      { text: "f=15", box: [90, 20, 120, 100] },
    ],
  };

  it("marks a different thing on each beat", () => {
    assert.deepEqual(inkFromGround(ground, "read"), []);
    assert.deepEqual(inkFromGround(ground, "goal"), [{ kind: "circle", box: [10, 20, 40, 200] }]);
    assert.deepEqual(inkFromGround(ground, "givens"), [
      { kind: "underline", box: [50, 20, 80, 180] },
      { kind: "underline", box: [90, 20, 120, 100] },
    ]);
  });

  it("returns empty for later roles and missing ground", () => {
    assert.deepEqual(inkFromGround(ground, "pattern"), []);
    assert.deepEqual(inkFromGround({ keySpans: [] }, "goal"), []);
    assert.deepEqual(inkFromGround(null, "givens"), []);
  });
});

describe("applyKeySpanInk", () => {
  const spans = [{ text: "u=-20", box: [50, 20, 80, 180] }];
  const askSpan = { text: "find v", box: [10, 20, 40, 200] };
  const modelSecondMove = [{ kind: "note", at: [100, 100], text: "fig" }];

  it("replaces only the first three steps; later steps keep model ink", () => {
    const json = {
      steps: [
        { role: "see", text: "a", ink: [{ kind: "circle", box: [1, 1, 2, 2] }] },
        { role: "case", text: "b", ink: [{ kind: "circle", box: [3, 3, 4, 4] }] },
        { role: "move", text: "givens", ink: [{ kind: "underline", box: [9, 9, 9, 9] }] },
        { role: "move", text: "figure", ink: modelSecondMove },
        { role: "pattern", text: "c", ink: [{ kind: "note", at: [1, 1], text: "keep" }] },
      ],
    };
    applyKeySpanInk(json, { questionText: "Find image distance", askSpan, keySpans: spans });
    assert.deepEqual(json.steps[0].ink, []);
    assert.deepEqual(json.steps[1].ink, [{ kind: "circle", box: [10, 20, 40, 200] }]);
    assert.deepEqual(json.steps[2].ink, [{ kind: "underline", box: [50, 20, 80, 180] }]);
    assert.equal(json.steps[3].ink, modelSecondMove);
    assert.deepEqual(json.steps[4].ink, [{ kind: "note", at: [1, 1], text: "keep" }]);
  });

  it("no-ops when questionText is empty so malformed ground does not wipe ink", () => {
    const kept = [{ kind: "circle", box: [1, 1, 2, 2] }];
    const json = {
      steps: [
        { role: "see", text: "a", ink: kept },
        { role: "move", text: "g", ink: [{ kind: "note", at: [5, 5], text: "x" }] },
        { role: "move", text: "f", ink: modelSecondMove },
      ],
    };
    assert.equal(isUsableGround({ keySpans: spans }), false);
    assert.equal(isUsableGround({ questionText: "  ", keySpans: spans }), false);
    applyKeySpanInk(json, { keySpans: spans });
    assert.equal(json.steps[0].ink, kept);
    assert.equal(json.steps[2].ink, modelSecondMove);
  });
});

describe("agreeSpans", () => {
  const a = [{ text: "25 cm", box: [492, 410, 513, 470] }, { text: "10 cm", box: [516, 42, 538, 114] }];
  it("keeps and averages what two reads agree on, drops what they do not", () => {
    const b = [{ text: "25 cm", box: [494, 408, 515, 474] }, { text: "10 cm", box: [492, 909, 513, 984] }];
    assert.deepEqual(agreeSpans(a, b), [{ text: "25 cm", box: [493, 409, 514, 472] }]);
  });
  it("keeps the first read when the second failed", () => {
    assert.equal(agreeSpans(a, null), a);
  });
});
