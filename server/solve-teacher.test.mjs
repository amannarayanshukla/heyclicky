import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SOLVE_PROMPT } from "./eye.mjs";

describe("SOLVE_PROMPT teacher rhythm", () => {
  it("mentions working, recipe/light_rays, and figure before steps", () => {
    const p = SOLVE_PROMPT.toLowerCase();
    assert.match(p, /working/);
    assert.match(p, /recipe/);
    assert.match(p, /light_rays/);
    assert.match(p, /figure.*(before|first)|before.*(step|algebra|working)|draw.*(figure|first)/);
  });

  it("grounds on marked question, method vs alternative, what-if offer, keySpans ink", () => {
    const p = SOLVE_PROMPT.toLowerCase();
    assert.match(p, /ground|read.*marked|marked.*question/);
    assert.match(p, /why this formula|alternative|why not/);
    assert.match(p, /what-?if|variation|slight/);
    assert.match(p, /keyspans|key spans|do not invent/);
  });
});
