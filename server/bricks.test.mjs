import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderBrickRecipe, toBrickUnits, inRealUnits } from "./bricks.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const defaultRoot = path.resolve(
  here,
  "../../aitutor/docs/superpowers/verification/2026-11-02-board-poc",
);

describe("renderBrickRecipe", () => {
  it("returns ok:false when root missing", async () => {
    const prev = process.env.AITUTOR_BRICKS_ROOT;
    process.env.AITUTOR_BRICKS_ROOT = "/tmp/no-such-bricks-root";
    try {
      const got = await renderBrickRecipe({ title: "t", parts: [] });
      assert.equal(got.ok, false);
      assert.ok(got.error);
    } finally {
      process.env.AITUTOR_BRICKS_ROOT = prev;
    }
  });

  it("renders light_rays convex_mirror when bricks root is available", async (t) => {
    if (!existsSync(path.join(defaultRoot, "bricks_panels.py"))) {
      t.skip("aitutor board-poc not present");
      return;
    }
    const prev = process.env.AITUTOR_BRICKS_ROOT;
    process.env.AITUTOR_BRICKS_ROOT = defaultRoot;
    try {
      const got = await renderBrickRecipe({
        title: "convex mirror",
        parts: [
          {
            id: "lr",
            kind: "light_rays",
            type: "convex_mirror",
            u: 2,
            step: "open",
            what: "ray diagram",
          },
        ],
      });
      assert.equal(got.ok, true);
      assert.ok(got.svg && got.svg.includes("<svg"));
      assert.ok(got.svg.length > 500);
    } finally {
      process.env.AITUTOR_BRICKS_ROOT = prev;
    }
  });
});

describe("toBrickUnits", () => {
  it("turns real distances into focal lengths and labels back into real units", () => {
    const { recipe, scale } = toBrickUnits({ title: "t", parts: [{ kind: "light_rays", type: "convex_lens", u: -25, f: 10, unit: "cm" }] });
    assert.equal(recipe.parts[0].u, 2.5);
    assert.deepEqual(scale, { f: 10, u: 25, unit: "cm" });
    // 10 cm over f 15 prints as 0.67 f; it must come back as 10 cm, not 10.1
    assert.equal(inRealUnits("u = 0.67 f.", { f: 15, u: 10, unit: "cm" }), "u = 10 cm.");
    assert.equal(inRealUnits("<text>u = 2.5 f. v ≈ 1.67 f, on</text>", scale), "<text>u = 25 cm. v ≈ 16.7 cm, on</text>");
  });

  it("leaves a recipe without f alone", () => {
    const part = { kind: "light_rays", type: "convex_mirror", u: 2 };
    const { recipe, scale } = toBrickUnits({ parts: [part] });
    assert.equal(recipe.parts[0], part);
    assert.equal(scale, null);
  });
});

import { named } from "./bricks.mjs";
describe("named", () => {
  it("swaps the brick's Object and Image labels for the real things, and leaves them when none are given", () => {
    const svg = "<text>Object</text><text>Image</text>";
    assert.equal(named(svg, { object: "Bulb", image: "<b>Beam" }), "<text>Bulb</text><text>bBeam</text>");
    assert.equal(named(svg, {}), svg);
  });
});
