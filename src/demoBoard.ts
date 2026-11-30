import type { Shape } from "./clicky/shapes";

const PX = 0.8;
const PY = 0.52;
const MAX = 1.25;
const RY = 0.42;
const RX = RY * (200 / 360);
const CX = PX - RX;
const FX = (CX + PX) / 2;

function round(n: number): number {
  return Number(n.toFixed(3));
}

function mirrorArc(color: Shape["color"]): Shape {
  const points: [number, number][] = [];
  for (let i = 0; i <= 28; i++) {
    const ang = -MAX + (2 * MAX * i) / 28;
    points.push([round(PX - RX * (1 - Math.cos(ang))), round(PY + RY * Math.sin(ang))]);
  }
  return { kind: "path", color, points, width: 5 };
}

function onMirror(y: number): [number, number] {
  const ang = Math.asin(Math.max(-1, Math.min(1, (y - PY) / RY)));
  return [round(PX - RX * (1 - Math.cos(ang))), round(y)];
}

const axis: Shape = { kind: "line", color: "ink", from: [0.04, PY], to: [0.96, PY] };
const xLeft: Shape = { kind: "label", color: "ink", x: 0.0, y: 0.44, text: "X'" };
const xRight: Shape = { kind: "label", color: "ink", x: 0.92, y: 0.44, text: "X" };
const pole: Shape = { kind: "label", color: "ink", x: 0.82, y: 0.44, text: "P" };
const focus: Shape = { kind: "label", color: "blue", x: round(FX - 0.02), y: 0.44, text: "F" };
const centre: Shape = { kind: "label", color: "green", x: round(CX - 0.02), y: 0.44, text: "C" };
const top = onMirror(PY - RY * Math.sin(MAX));
const bot = onMirror(PY + RY * Math.sin(MAX));
const mLabel: Shape = { kind: "label", color: "ink", x: round(top[0] - 0.04), y: round(top[1] - 0.02), text: "M" };
const nLabel: Shape = { kind: "label", color: "ink", x: round(bot[0] - 0.04), y: round(bot[1]), text: "N" };

function dot(color: Shape["color"]): Shape {
  const rx = 0.012;
  const ry = rx * 1.8;
  return { kind: "path", color, filled: true, width: 2, points: [[PX - rx, PY], [PX, PY - ry], [PX + rx, PY], [PX, PY + ry]] };
}
function object(color: Shape["color"], x = 0.2): Shape {
  return { kind: "arrow", color, from: [x, PY], to: [x, 0.24] };
}
function downArrow(color: Shape["color"], x = 0.42): Shape {
  return { kind: "arrow", color, from: [x, PY], to: [x, 0.78] };
}
const light: Shape = { kind: "arrow", color: "yellow", from: [0.24, 0.3], to: [0.62, 0.3] };
const leftMinus: Shape = { kind: "arrow", color: "red", from: [0.7, 0.62], to: [0.28, 0.62] };
const rightPlus: Shape = { kind: "arrow", color: "blue", from: [0.88, 0.36], to: [0.97, 0.36] };
const hit = onMirror(0.32);
const parallel: Shape = { kind: "path", color: "red", width: 3, points: [[0.2, 0.32], hit, [round(FX), PY]] };
const reflected: Shape = { kind: "arrow", color: "blue", from: [PX, PY], to: [0.28, 0.74] };
const toPole: Shape = { kind: "line", color: "blue", from: [0.2, 0.24], to: [PX, PY] };

export type Level = "child" | "school" | "college" | "expert";

export const LEVELS: { id: Level; label: string }[] = [
  { id: "child", label: "Like I am 5" },
  { id: "school", label: "High school" },
  { id: "college", label: "College" },
  { id: "expert", label: "Expert" },
];

export function isMirror(blob: string): boolean {
  return /mirror|pole|sign convention|focal|principal axis/.test(blob.toLowerCase());
}

const CHILD = [
  "This bend is a mirror, like the inside of a shiny spoon. The dot is the start. The hollow faces the toy.",
  "Stand the toy on the left of that dot. Light from the toy goes toward the spoon.",
  "The toy's side is the backwards side. A step that way gets a minus.",
  "The spoon can make a picture of the toy. An upside-down picture hangs under the line.",
  "Left of the start is minus. Right of the start, behind the spoon, is plus. Up is plus. Down is minus.",
  "The picture hangs under the line. Is that the plus side or the minus side?",
];

const COLLEGE = [
  "A concave mirror. The hollow faces the object. Light travels to the right, and that direction is positive. Distances start at the pole P.",
  "The object stands on the left, against the light. That distance, u, is negative.",
  "A ray comes in parallel to the axis, hits the front of the mirror, and turns through the focus F. F is on the left of P.",
  "The image is on that same left side, so v is negative too. The book draws a downward arrow there.",
  "Heights above the axis are positive. An upside-down image hangs below the axis, so its height is negative.",
  "The pole is the origin. X' is on the left, X is on the right, and the centre C is on the left of P.",
  "The book writes 1/v + 1/u = 1/f. The size is m = -v/u. A negative m means the image is upside down.",
  "This image hangs below the axis. What is the sign of its height, and what does that say about m?",
];

const EXPERT = [
  "New Cartesian convention. The pole is the origin. Positive x is the direction of the incident light, toward the right.",
  "A real object is on the incident side, so u is negative. For this concave mirror, C and F are on that same side, so f is negative too.",
  "A paraxial ray parallel to the axis reflects through F. A ray aimed at the pole reflects so that its angle with the axis is unchanged.",
  "Both rays stay in front of the mirror. With these signs, similar triangles give 1/v + 1/u = 1/f.",
  "Transverse magnification is m = h'/h = -v/u. The minus sign is the convention: it marks an inversion.",
  "A virtual image forms behind the mirror, on the outgoing side, so v is positive and the image is erect.",
  "Numbers: f = -10 cm and u = -20 cm give v = -20 cm and m = -1. Real, inverted, same size, at the centre.",
  "If v and u have the same sign, what is the sign of m, and is the image erect or inverted?",
];

export function levelScript(level: Level, blob: string): string[] | null {
  if (!isMirror(blob) || level === "school") return null;
  if (level === "child") return CHILD;
  if (level === "college") return COLLEGE;
  return EXPERT;
}

function childBoard(at: number): Shape[] {
  const spoon = mirrorArc(at === 0 ? "red" : "ink");
  const start: Shape = { kind: "label", color: "red", x: 0.68, y: 0.4, text: "start" };
  const toy = object(at === 1 ? "red" : "ink");
  const toyL: Shape = { kind: "label", color: at === 1 ? "red" : "ink", x: 0.04, y: 0.2, text: "toy" };
  const hang = downArrow(at === 3 || at === 5 ? "red" : "green");
  if (at <= 0) return [axis, spoon, dot("red"), start];
  if (at === 1) return [axis, spoon, dot("ink"), start, toy, toyL, light];
  if (at === 2) return [axis, spoon, dot("ink"), toy, leftMinus, { kind: "label", color: "red", x: 0.06, y: 0.72, text: "minus" }];
  if (at === 3) return [axis, spoon, dot("ink"), toy, hang, { kind: "label", color: "red", x: 0.06, y: 0.86, text: "upside down" }];
  if (at === 4) {
    return [
      axis, spoon, dot("ink"), toy, hang,
      { kind: "label", color: "red", x: 0.28, y: 0.36, text: "minus" },
      { kind: "label", color: "blue", x: 0.84, y: 0.32, text: "plus" },
      { kind: "label", color: "ink", x: 0.04, y: 0.2, text: "up +" },
      { kind: "label", color: "ink", x: 0.06, y: 0.86, text: "down -" },
    ];
  }
  return [axis, spoon, dot("ink"), toy, hang, { kind: "label", color: "red", x: 0.06, y: 0.86, text: "plus or minus?" }];
}

function schoolBoard(at: number): Shape[] {
  const mirror = mirrorArc(at === 0 ? "red" : "ink");
  const base: Shape[] = [axis, xLeft, xRight, mirror, mLabel, nLabel, pole, light, { kind: "label", color: "yellow", x: 0.26, y: 0.22, text: "light" }];
  const obj = object(at === 1 ? "red" : "ink");
  const objL: Shape = { kind: "label", color: at === 1 ? "red" : "ink", x: 0.04, y: 0.2, text: "object" };
  const down = downArrow(at === 3 || at === 7 ? "red" : "green");
  const up: Shape = { kind: "label", color: "ink", x: 0.04, y: 0.2, text: "h up +" };
  const below: Shape = { kind: "label", color: at === 3 ? "red" : "green", x: 0.06, y: 0.86, text: "h' down -" };
  if (at <= 0) return base;
  if (at === 1) return base.concat([obj, objL]);
  if (at === 2) return base.concat([obj, leftMinus, { kind: "label", color: "red", x: 0.06, y: 0.72, text: "left -" }]);
  if (at === 3) return [axis, xLeft, xRight, mirror, mLabel, nLabel, pole, obj, up, down, below];
  if (at === 4) return [axis, xLeft, xRight, mirror, pole, obj, down, leftMinus, rightPlus, { kind: "label", color: "red", x: 0.06, y: 0.72, text: "left -" }, { kind: "label", color: "blue", x: 0.84, y: 0.28, text: "right +" }];
  if (at === 5) return [axis, xLeft, xRight, mirror, pole, dot("red"), { kind: "label", color: "red", x: 0.48, y: 0.42, text: "0 at P" }, obj];
  if (at === 6) return [axis, mirror, pole, obj, down, { kind: "label", color: "red", x: 0.04, y: 0.12, text: "1/v + 1/u = 1/f" }];
  return [axis, mirror, pole, obj, down, { kind: "label", color: "red", x: 0.06, y: 0.86, text: "sign?" }];
}

function collegeBoard(at: number): Shape[] {
  const mirror = mirrorArc(at === 0 ? "red" : "ink");
  const base: Shape[] = [axis, xLeft, xRight, mirror, mLabel, nLabel, pole];
  const obj = object(at === 1 ? "red" : "ink");
  if (at <= 0) return base.concat([light, { kind: "label", color: "yellow", x: 0.26, y: 0.22, text: "+ light" }]);
  if (at === 1) return base.concat([obj, leftMinus, { kind: "label", color: "red", x: 0.04, y: 0.72, text: "u is minus" }]);
  if (at === 2) return base.concat([obj, focus, parallel]);
  if (at === 3) return base.concat([obj, focus, parallel, downArrow("red"), { kind: "label", color: "red", x: 0.06, y: 0.86, text: "v is minus" }]);
  if (at === 4) return base.concat([obj, downArrow("red"), { kind: "label", color: "ink", x: 0.04, y: 0.2, text: "h +" }, { kind: "label", color: "red", x: 0.06, y: 0.86, text: "h' -" }]);
  if (at === 5) return [axis, xLeft, xRight, mirror, pole, centre, focus, dot("red")];
  if (at === 6) return base.concat([obj, downArrow("green"), { kind: "label", color: "red", x: 0.02, y: 0.18, text: "1/v+1/u=1/f" }, { kind: "label", color: "blue", x: 0.02, y: 0.28, text: "m = -v/u" }]);
  return base.concat([obj, downArrow("red"), { kind: "label", color: "red", x: 0.06, y: 0.86, text: "sign of h'?" }]);
}

function expertBoard(at: number): Shape[] {
  const mirror = mirrorArc("ink");
  const base: Shape[] = [axis, xLeft, xRight, mirror, mLabel, nLabel, pole, centre, focus, light, { kind: "label", color: "yellow", x: 0.34, y: 0.22, text: "+x" }, rightPlus];
  const obj = object("ink");
  if (at <= 0) return base;
  if (at === 1) return base.concat([object("red"), { kind: "label", color: "red", x: 0.02, y: 0.18, text: "u < 0, f < 0" }]);
  if (at === 2) return base.concat([obj, toPole, parallel, reflected]);
  if (at === 3) return base.concat([obj, parallel, reflected, downArrow("green"), { kind: "label", color: "red", x: 0.02, y: 0.16, text: "1/v+1/u=1/f" }]);
  if (at === 4) return base.concat([obj, downArrow("red"), { kind: "label", color: "red", x: 0.02, y: 0.16, text: "m = -v/u" }]);
  if (at === 5) {
    const erect: Shape = { kind: "arrow", color: "green", from: [0.9, PY], to: [0.9, 0.3] };
    return [axis, mirror, pole, rightPlus, erect, { kind: "label", color: "green", x: 0.66, y: 0.24, text: "v > 0 erect" }];
  }
  if (at === 6) return [axis, mirror, pole, centre, focus, object("red", round(CX)), downArrow("green", round(CX)), { kind: "label", color: "red", x: 0.02, y: 0.18, text: "v=-20 m=-1" }];
  return base.concat([obj, downArrow("red"), { kind: "label", color: "red", x: 0.02, y: 0.16, text: "sign of m?" }]);
}

export function mirrorBoard(at: number, lesson: string, text: string): Shape[] | null {
  if (!isMirror(lesson + " " + text)) return null;
  return schoolBoard(Math.min(at, 7));
}

export function levelBoard(level: Level, at: number, blob: string): Shape[] | null {
  if (!isMirror(blob)) return null;
  if (level === "child") return childBoard(Math.min(at, 5));
  if (level === "college") return collegeBoard(Math.min(at, 7));
  if (level === "expert") return expertBoard(Math.min(at, 7));
  return schoolBoard(Math.min(at, 7));
}
