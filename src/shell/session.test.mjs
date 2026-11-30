import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  HAND_INTENTS,
  canAskExplain,
  canAskSolve,
  finalizeHold,
  nextSurfaceAfterPhoto,
  nextSurfaceAfterSample,
  shouldSendTranscript,
} from "./session.ts";

describe("shouldSendTranscript", () => {
  it("rejects empty or whitespace", () => {
    assert.equal(shouldSendTranscript(""), false);
    assert.equal(shouldSendTranscript("   "), false);
  });
  it("accepts real speech", () => {
    assert.equal(shouldSendTranscript("explain this"), true);
  });
});

describe("canAskExplain / canAskSolve", () => {
  it("explain needs marks", () => {
    assert.equal(canAskExplain(false), false);
    assert.equal(canAskExplain(true), true);
  });
  it("solve needs photo", () => {
    assert.equal(canAskSolve(false), false);
    assert.equal(canAskSolve(true), true);
  });
});

describe("HAND_INTENTS", () => {
  it("includes Explain this and Solve this", () => {
    const qs = HAND_INTENTS.map((h) => h.question);
    assert.ok(qs.includes("Explain this"));
    assert.ok(qs.includes("Solve this"));
  });
});

describe("surfaces", () => {
  it("sample opens a page", () => {
    assert.deepEqual(nextSurfaceAfterSample("c10-light"), { kind: "page", pageId: "c10-light" });
  });
  it("photo opens photo surface", () => {
    assert.deepEqual(nextSurfaceAfterPhoto(), { kind: "photo" });
  });
});

describe("finalizeHold", () => {
  it("joins finals and partial", () => {
    assert.equal(finalizeHold("better", ["I'm confused", "explain this"]), "I'm confused explain this better");
  });
  it("trims", () => {
    assert.equal(finalizeHold("  ", ["hi"]), "hi");
  });
});
