import type { Shape } from "./clicky/shapes";
import linesByPage from "./pageLines.json";

export type ExplainStep = { text: string; draw: Record<string, unknown>[]; stage: string; board?: unknown[] };

type Line = { t: string; x: number; y: number; w: number; h: number };
export type Box = { x: number; y: number; w: number; h: number };

const pages = linesByPage as Record<string, Line[]>;

function boxOf(ls: Line[]): Box | null {
  if (!ls.length) return null;
  const x = Math.min(...ls.map((l) => l.x));
  const y = Math.min(...ls.map((l) => l.y));
  const x2 = Math.max(...ls.map((l) => l.x + l.w));
  const y2 = Math.max(...ls.map((l) => l.y + l.h));
  return { x, y, w: x2 - x, h: y2 - y };
}

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function markBox(marks: Shape[]): Box | null {
  const parts: Line[] = [];
  for (const s of marks) {
    if (s.kind === "path" || s.kind === "highlight") {
      const xs = s.points.map((p) => p[0]);
      const ys = s.points.map((p) => p[1]);
      parts.push({ t: "", x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) });
    } else if (s.kind === "ellipse" || s.kind === "rect") {
      parts.push({ t: "", x: s.x, y: s.y, w: s.w, h: s.h });
    } else if (s.kind === "line" || s.kind === "arrow" || s.kind === "underline") {
      parts.push({
        t: "",
        x: Math.min(s.from[0], s.to[0]), y: Math.min(s.from[1], s.to[1]),
        w: Math.abs(s.to[0] - s.from[0]), h: Math.abs(s.to[1] - s.from[1]),
      });
    }
  }
  return boxOf(parts);
}

function hits(pageId: string, marks: Shape[]): Line[] {
  const mark = markBox(marks);
  const lines = pages[pageId] ?? [];
  if (!mark) return [];
  const area = { x: mark.x - 0.012, y: mark.y - 0.012, w: mark.w + 0.024, h: mark.h + 0.024 };
  return lines.filter((l) => overlaps(area, l));
}

function outline(b: Box | null): Record<string, unknown>[] {
  if (!b) return [];
  const x = Math.max(0, b.x - 0.008);
  const y = Math.max(0, b.y - 0.006);
  const x2 = Math.min(1, b.x + b.w + 0.008);
  const y2 = Math.min(1, b.y + b.h + 0.006);
  return [{ kind: "path", color: "yellow", width: 4, points: [[x, y], [x2, y], [x2, y2], [x, y2], [x, y]] }];
}

function where(pageId: string, pred: (l: Line) => boolean): Box | null {
  return boxOf((pages[pageId] ?? []).filter(pred));
}

function step(text: string, stage: string, box: Box | null): ExplainStep {
  return { text, stage, draw: outline(box) };
}


function mirror(pageId: string, question: string): ExplainStep[] {
  const formula = where(pageId, (l) => l.y > 0.34 && l.y < 0.39 && l.x < 0.45);
  const object = where(pageId, (l) => l.t.includes("object") && l.t.includes("pole"));
  const image = where(pageId, (l) => l.t.includes("called the image") || (l.t.includes("distance (v)") && l.y < 0.3));
  const focus = where(pageId, (l) => l.t.includes("focal length"));
  const figure = where(pageId, (l) => l.t.startsWith("Figure 9.9") || l.t.includes("Sign Convention for spherical"));
  const q = question.toLowerCase();
  if (q.startsWith("show")) {
    return [
      step("Take a concave mirror with f = -10 cm, and an object at u = -20 cm.", "example", formula),
      step("1/v = 1/f - 1/u = -1/10 - 1/(-20) = -1/20. So v = -20 cm.", "example", formula),
      step("The image is on the same side as the object, at the centre of curvature. Real, and the same size.", "example", formula),
    ];
  }
  if (q.startsWith("why")) {
    return [
      step("A ray parallel to the axis reflects through the focus.", "why", formula),
      step("A ray aimed at the centre of curvature reflects straight back.", "why", figure),
      step("The two rays meet at one image. That meeting point is what 1/v + 1/u = 1/f fixes.", "sum", formula),
    ];
  }
  if (q.includes("deeper")) {
    return [
      step("The same page writes the magnification: m = h'/h = -v/u.", "magnify", where(pageId, (l) => l.t.includes("Magnification (m)"))),
      step("A negative m means the image is real and upside down. That minus sign is the sign convention.", "magnify", where(pageId, (l) => l.t.includes("negative sign"))),
      step("The mirror formula gives v. Then m = -v/u gives the size.", "sum", formula),
    ];
  }
  return [
    step("You marked the mirror formula. It ties three distances: 1/v + 1/u = 1/f.", "formula", formula),
    step("u is the object distance. This page measures it from the pole of the mirror out to the object.", "u", object),
    step("v is the image distance: from that same pole to where the image forms.", "v", image),
    step("f is the focal length: from the pole to the focus. For a spherical mirror it is half the radius.", "f", focus),
    step("Figure 9.9 sets the signs. Light travels to the right, the object is on the left, so u is negative.", "sign", figure),
    step("Add the reciprocals. 1/v + 1/u equals 1/f. Know two, and the third is fixed.", "sum", formula),
  ];
}

function ohm(pageId: string): ExplainStep[] {
  const law = where(pageId, (l) => l.t.includes("R = V/I") || l.t.includes("V/I ="));
  const said = where(pageId, (l) => l.t.includes("called Ohm"));
  return [
    step("You marked Ohm's law. The V-I graph on this page is a straight line through the origin, so V/I stays constant.", "ohm", said),
    step("That constant is the resistance. The page writes R = V/I, which is the same statement as V = IR.", "ohm", law),
    step("Double R and the same voltage drives half the current: I = V/R.", "ohm", where(pageId, (l) => l.t.includes("I = V/R"))),
  ];
}

function coulomb(pageId: string): ExplainStep[] {
  const eq = where(pageId, (l) => l.t.includes("F = k") || l.t.includes("force (F)") || l.t.trim() === "r 2");
  return [
    step("You marked Coulomb's law. Two point charges push or pull along the line joining them.", "coulomb", eq),
    step("The force grows with each charge and shrinks with the square of the distance between them.", "coulomb", eq),
    step("The page writes F = k |q1 q2| / r^2. Like charges repel. Unlike charges attract.", "coulomb", eq),
  ];
}

function raoult(pageId: string): ExplainStep[] {
  const eq = where(pageId, (l) => l.t.includes("Raoult") || l.t.includes("p = K"));
  return [
    step("You marked Raoult's law. Each liquid's vapour pressure follows its share of the solution.", "raoult", eq),
    step("The page writes p = x p0. x is the mole fraction, that liquid's share. p0 is its vapour pressure when pure.", "raoult", eq),
    step("A smaller share means fewer of its molecules at the surface, so less of its vapour.", "raoult", where(pageId, (l) => l.t.includes("surface"))),
  ];
}

function balance(pageId: string): ExplainStep[] {
  const step1 = where(pageId, (l) => l.t.toLowerCase().includes("balance a chemical equation"));
  return [
    step("You marked how this page balances an equation. Count one element on the left and on the right.", "balance", step1),
    step("Box each formula, as the page says, so the short count is visible.", "balance", step1),
    step("Change the number in front of a formula. Leave the small numbers inside it alone.", "balance", where(pageId, (l) => l.t.includes("coefficient"))),
  ];
}

function lessonOf(stage: string): string {
  if (["formula", "u", "v", "f", "sign", "sum", "why", "example", "magnify"].includes(stage)) return "mirror";
  if (stage === "ohm" || stage === "coulomb" || stage === "raoult" || stage === "balance") return stage;
  return "read";
}

export function explain(pageId: string, question: string, marks: Shape[]): { say: string; draw: unknown[]; steps: ExplainStep[]; lesson: string } {
  const marked = hits(pageId, marks);
  const blob = marked.map((l) => l.t).join(" ").toLowerCase();
  const q = question.toLowerCase();
  let steps: ExplainStep[];
  if (pageId === "c10-light" && (marked.length === 0 || /v u|\+ =|1 1|focal|mirror|magnification|object distance/.test(blob + " " + q))) steps = mirror(pageId, question);
  else if (pageId === "c10-electricity" && (marked.length === 0 || /ohm|v\/i|resistance|voltage|current/.test(blob + q))) steps = ohm(pageId);
  else if (pageId === "c12-coulomb" && (marked.length === 0 || /coulomb|charge|force/.test(blob + q))) steps = coulomb(pageId);
  else if (pageId === "c12-raoult" && (marked.length === 0 || /raoult|vapour|vapor|mole|pressure/.test(blob + q))) steps = raoult(pageId);
  else if (pageId === "c10-reactions" && (marked.length === 0 || /balance|equation|atom/.test(blob + q))) steps = balance(pageId);
  else {
    const seen = boxOf(marked);
    const sentence = marked.map((l) => l.t).join(" ").replace(/\s+/g, " ").trim();
    steps = [
      step(sentence ? "You marked this: " + sentence : "Circle the line you want, then ask.", "read", seen),
      step("The explanation stays on that line.", "read", seen),
    ];
  }
  const last = steps[steps.length - 1];
  return { say: last.text, draw: last.draw, steps, lesson: lessonOf(steps[0]?.stage ?? "read") };
}


export function passage(pageId: string, marks: Shape[]): { marked: string; page: string; box: { x: number; y: number; w: number; h: number } | null } {
  const marked = hits(pageId, marks);
  const lines = pages[pageId] ?? [];
  const focus = marked.length ? marked : lines.filter((l) => l.y > 0.12 && l.y < 0.55).slice(0, 18);
  const ys = focus.map((l) => l.y);
  const mid = ys.length ? (Math.min(...ys) + Math.max(...ys)) / 2 : 0.3;
  const nearby = lines.filter((l) => Math.abs(l.y - mid) < 0.14);
  return {
    marked: focus.map((l) => l.t).join(" ").replace(/\s+/g, " ").trim(),
    page: nearby.map((l) => l.t).join("\n"),
    box: markBox(marks),
  };
}

function findPhrase(pageId: string, phrase: string): Box | null {
  const needle = phrase.toLowerCase().replace(/\s+/g, " ").trim();
  if (needle.length < 3) return null;
  const lines = pages[pageId] ?? [];
  const hit = lines.filter((l) => {
    const t = l.t.toLowerCase().replace(/\s+/g, " ").trim();
    if (t.length < 4) return false;
    return needle.includes(t) || t.includes(needle.slice(0, 18));
  });
  return boxOf(hit.slice(0, 6));
}

export function place(pageId: string, raw: unknown, marks: Shape[]): ExplainStep[] {
  if (!Array.isArray(raw)) return [];
  void marks;
  const out: ExplainStep[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as { text?: unknown; mark?: unknown; draw?: unknown; role?: unknown };
    const text = String(rec.text ?? "").replace(/\s+/g, " ").trim();
    if (!text) continue;
    const draw = Array.isArray(rec.draw) ? (rec.draw as Record<string, unknown>[]) : outline(findPhrase(pageId, String(rec.mark ?? "")));
    out.push({ text, stage: String(rec.role || "board"), draw });
  }
  return out;
}
