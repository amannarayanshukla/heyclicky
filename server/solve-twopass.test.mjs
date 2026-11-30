import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { paddedMarkBox } from "./teach.mjs";
import { STRUCTURE_SYSTEM, SOLVE_SYSTEM, markRegionHint } from "./eye.mjs";

describe("markRegionHint", () => {
  it("returns empty when box is absent or invalid", () => {
    assert.equal(markRegionHint(null), "");
    assert.equal(markRegionHint(undefined), "");
    assert.equal(markRegionHint({ x: 0.1, y: 0.2 }), "");
  });

  it("emits coords line only when box is finite", () => {
    const hint = markRegionHint({ x: 0.1, y: 0.2, w: 0.3, h: 0.15 });
    assert.match(hint, /x=0\.1/);
    assert.match(hint, /Focus on that marked region/);
    assert.ok(!hint.includes("circled or boxed region the student marked"));
  });
});

describe("paddedMarkBox", () => {
  it("returns null for missing box", () => {
    assert.equal(paddedMarkBox(null), null);
  });

  it("pads ~12% and clamps to 0–1", () => {
    const p = paddedMarkBox({ x: 0.1, y: 0.2, w: 0.2, h: 0.1 });
    assert.ok(p.w > 0.2 && p.h > 0.1);
    assert.ok(p.x >= 0 && p.y + p.h <= 1);
  });

  it("returns null when area is too small", () => {
    assert.equal(paddedMarkBox({ x: 0.1, y: 0.1, w: 0.01, h: 0.01 }), null);
  });
});

describe("gemini system instructions", () => {
  it("structure line forbids solving; solve line keeps solve wording", () => {
    assert.match(STRUCTURE_SYSTEM.toLowerCase(), /structure/);
    assert.match(STRUCTURE_SYSTEM.toLowerCase(), /do not solve|don't solve/);
    assert.match(SOLVE_SYSTEM.toLowerCase(), /solve/);
    assert.ok(!/do not solve/i.test(SOLVE_SYSTEM));
  });
});
