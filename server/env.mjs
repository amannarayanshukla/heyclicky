import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
// The app's own .env first; the sibling tutor repo's .env is a convenience on the author's machine.
const envFiles = [path.resolve(here, "../.env"), path.resolve(here, "../../aitutor/.env")];

/** Shown to the student when a feature needs a key that was never set. The app still starts without any. */
export const NO_KEY = "Key not set";

/** A secret by name: real environment first, then a .env file if one exists. Never needs a file to exist. */
export function key(name) {
  const fromEnv = process.env[name];
  if (fromEnv && fromEnv.trim()) return fromEnv.trim();
  for (const file of envFiles) {
    let text = "";
    try { text = fs.readFileSync(file, "utf8"); } catch { continue; }
    for (const line of text.split("\n")) {
      const m = line.match(new RegExp("^" + name + "=(.*)$"));
      const value = m ? m[1].trim().replace(/^["']|["']$/g, "") : "";
      if (value) return value;
    }
  }
  throw new Error(NO_KEY + ": " + name);
}
