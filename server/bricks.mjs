import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..");
const siblingTutor = path.resolve(repoRoot, "../aitutor");

const DEFAULT_BRICKS_ROOT = path.join(
  siblingTutor,
  "docs/superpowers/verification/2026-11-02-board-poc",
);
const DEFAULT_VENV_PYTHON = path.join(siblingTutor, ".venv/bin/python");
const TIMEOUT_MS = 20_000;

function bricksRoot() {
  const fromEnv = process.env.AITUTOR_BRICKS_ROOT;
  if (fromEnv && fromEnv.trim()) return path.resolve(fromEnv.trim());
  return DEFAULT_BRICKS_ROOT;
}

function pythonBin() {
  const fromEnv = process.env.AITUTOR_PYTHON;
  if (fromEnv && fromEnv.trim()) return fromEnv.trim();
  if (existsSync(DEFAULT_VENV_PYTHON)) return DEFAULT_VENV_PYTHON;
  return "python3";
}

function unavailable(message = "bricks unavailable") {
  return { ok: false, error: message };
}

const RENDER_SCRIPT = `
import json, sys, os
root = os.environ["AITUTOR_BRICKS_ROOT"]
sys.path.insert(0, root)
from bricks_panels import render_board, panel_faults
spec = json.load(sys.stdin)
svg = render_board(spec)
faults = panel_faults(spec)
out = {"ok": True, "svg": svg, "faults": faults}
sys.stdout.write(json.dumps(out))
`;

/**
 * The model gives real distances ("u 25, f 10, cm"); the light_rays brick wants u in focal lengths.
 * Returns the recipe to draw plus what one focal length is worth, so labels can go back to real units.
 * @param {object} recipe
 */
export function toBrickUnits(recipe) {
  let scale = null;
  const parts = (Array.isArray(recipe?.parts) ? recipe.parts : []).map((part) => {
    const u = Math.abs(Number(part?.u));
    const f = Math.abs(Number(part?.f));
    if (part?.kind !== "light_rays" || !(u > 0) || !(f > 0)) return part;
    scale = { f, u, unit: String(part.unit || "cm").slice(0, 4) };
    return { ...part, u: Math.round((u / f) * 1000) / 1000 };
  });
  return { recipe: { ...recipe, parts }, scale };
}

/** Rewrite the brick's "2.5 f" captions in the question's own units ("25 cm"). */
export function inRealUnits(svg, scale) {
  if (!scale) return svg;
  // ponytail: caption regex, breaks if the brick rewords its captions; move unit labels into the brick then.
  return svg.replace(/([=≈] )(\d+(?:\.\d+)?) f\b/g, (_, eq, n) => {
    const real = Number(n) * scale.f;
    // The brick prints two decimals of u/f, so 10 cm over 15 comes back as 10.05. We know the real u: say it.
    const shown = Math.abs(real - scale.u) <= 0.006 * scale.f ? scale.u : Math.round(real * 10) / 10;
    return eq + shown + " " + scale.unit;
  });
}

/**
 * The brick labels every diagram "Object" and "Image". In a headlight the object is a bulb; say so.
 * @param {string} svg
 * @param {{ object?: unknown; image?: unknown } | null | undefined} part
 */
export function named(svg, part) {
  const clean = (v) => String(v || "").replace(/[<>&]/g, "").trim().slice(0, 22);
  const object = clean(part?.object);
  const image = clean(part?.image);
  // ponytail: text swap on the brick's two fixed labels; give the brick label options if it grows more.
  return svg.replace(/>Object</g, object ? ">" + object + "<" : ">Object<").replace(/>Image</g, image ? ">" + image + "<" : ">Image<");
}

/**
 * Render a brick recipe via aitutor board-poc `render_board`.
 * @param {object} recipe
 * @returns {Promise<{ ok: boolean; svg?: string; faults?: string[]; error?: string }>}
 */
export async function renderBrickRecipe(recipe) {
  const root = bricksRoot();
  if (!existsSync(path.join(root, "bricks_panels.py"))) {
    return unavailable("bricks unavailable");
  }

  const py = pythonBin();
  const payload = JSON.stringify(recipe ?? {});

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    let stdout = "";
    let stderr = "";
    const child = spawn(py, ["-c", RENDER_SCRIPT], {
      env: { ...process.env, AITUTOR_BRICKS_ROOT: root },
      cwd: root,
    });

    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish(unavailable("bricks render timed out"));
    }, TIMEOUT_MS);

    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });

    child.on("error", (err) => {
      clearTimeout(timer);
      finish(unavailable(err.message || "bricks unavailable"));
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      if (settled) return;
      if (code !== 0) {
        const detail = (stderr || stdout || "").trim().slice(0, 400);
        finish(unavailable(detail || "bricks unavailable"));
        return;
      }
      try {
        const parsed = JSON.parse(stdout);
        const svg = typeof parsed.svg === "string" ? parsed.svg : "";
        if (!svg.includes("<svg")) {
          finish(unavailable("bricks render produced no svg"));
          return;
        }
        // The renderer returns a titled empty frame for inputs it cannot place. That is not a figure.
        if (!/<(line|path|polyline|polygon|circle|ellipse)\b/.test(svg.replace(/<defs>.*?<\/defs>/gs, ""))) {
          finish(unavailable("bricks drew nothing"));
          return;
        }
        finish({
          ok: true,
          svg,
          faults: Array.isArray(parsed.faults) ? parsed.faults : [],
        });
      } catch {
        // Fallback: treat raw stdout as SVG (in case of a plain-svg helper).
        if (stdout.includes("<svg")) {
          finish({ ok: true, svg: stdout, faults: [] });
        } else {
          finish(unavailable("bricks render produced no svg"));
        }
      }
    });

    child.stdin.write(payload);
    child.stdin.end();
  });
}
