import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { finishMarkGesture, isSimpleMark } from "./markGesture.ts";

describe("isSimpleMark", () => {
  it("treats a short corner drag as simple", () => {
    assert.equal(isSimpleMark([[0.1, 0.1], [0.25, 0.2]]), true);
  });
  it("treats a short closed loop as simple", () => {
    const pts = [[0.2, 0.2], [0.28, 0.2], [0.28, 0.28], [0.2, 0.28], [0.21, 0.21]];
    assert.equal(isSimpleMark(pts), true);
  });
  it("treats a long scribble as freeform", () => {
    const pts = [];
    for (let i = 0; i < 40; i++) pts.push([0.1 + i * 0.02, 0.2 + Math.sin(i) * 0.08]);
    assert.equal(isSimpleMark(pts), false);
  });
  it("treats a long closed scribble as freeform", () => {
    const pts = [];
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      pts.push([0.4 + Math.cos(a) * 0.25, 0.4 + Math.sin(a) * 0.2]);
    }
    pts.push([pts[0][0], pts[0][1]]);
    assert.equal(isSimpleMark(pts), false);
  });
});

describe("finishMarkGesture", () => {
  it("returns null for a tap", () => {
    assert.equal(finishMarkGesture([[0.5, 0.5], [0.502, 0.501]], "red"), null);
  });
  it("makes an ellipse for a short drag", () => {
    const m = finishMarkGesture([[0.1, 0.1], [0.3, 0.25]], "red");
    assert.equal(m?.kind, "ellipse");
  });
  it("keeps a path for a long scribble", () => {
    const pts = [];
    for (let i = 0; i < 40; i++) pts.push([0.1 + i * 0.02, 0.2 + Math.sin(i) * 0.08]);
    const m = finishMarkGesture(pts, "red");
    assert.equal(m?.kind, "path");
  });
});
