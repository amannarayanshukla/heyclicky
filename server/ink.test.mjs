import test from "node:test";
import assert from "node:assert/strict";
import { inkToPage } from "./ink.mjs";

const rect = { x: 0.1, y: 0.2, w: 0.4, h: 0.2 };
const near = (a, b) => Math.abs(a - b) < 1e-6;

test("a circle on the crop lands on the same spot of the page", () => {
  const [shape] = inkToPage([{ kind: "circle", box: [0, 0, 500, 500] }], rect);
  assert.equal(shape.kind, "ellipse");
  assert.equal(shape.width, 2);
  assert.ok(near(shape.x, 0.1 - 0.002) && near(shape.y, 0.2 - 0.002));
});

test("an arrow reads y before x", () => {
  const [shape] = inkToPage([{ kind: "arrow", from: [1000, 0], to: [0, 1000] }], rect);
  assert.deepEqual(shape.from, [0.1, 0.4]);
  assert.ok(near(shape.to[0], 0.5) && near(shape.to[1], 0.2));
});

test("a dash is drawn where the model put it, with its reading at the axis end", () => {
  const shapes = inkToPage([
    { kind: "dash", from: [500, 500], to: [700, 500], text: "0.2 A" },
  ], rect);
  assert.equal(shapes[0].dashed, true);
  assert.ok(near(shapes[0].to[0], 0.3) && near(shapes[0].to[1], 0.2 + 0.2 * 0.7));
  assert.equal(shapes[1].kind, "label");
  assert.equal(shapes[1].text, "0.2 A");
  assert.ok(shapes[1].size < 16);
});

test("a box covering the whole crop is dropped", () => {
  const shapes = inkToPage([{ kind: "circle", box: [0, 0, 1000, 1000] }, { kind: "underline", box: [400, 100, 420, 900] }], rect, 2);
  assert.deepEqual(shapes.map((s) => s.kind), ["underline"]);
});

test("a dash whose end was written x-first is read the way it was meant", () => {
  // dot at y=600,x=400; the level dash to the y axis (x=240) came back as [240, 600]
  const [dash] = inkToPage([{ kind: "dash", from: [600, 400], to: [240, 600] }], { x: 0, y: 0, w: 1, h: 1 });
  assert.ok(near(dash.to[0], 0.24) && near(dash.to[1], 0.6));
});

test("a circle around a whole paragraph becomes a bar in the margin", () => {
  const page = { x: 0, y: 0, w: 1, h: 1 };
  const [bar] = inkToPage([{ kind: "circle", box: [300, 200, 420, 900] }], page);
  assert.equal(bar.kind, "line");
  assert.ok(bar.from[0] < 0.2 && near(bar.from[1], 0.3) && near(bar.to[1], 0.42));
  // a word-sized circle is still a ring
  assert.equal(inkToPage([{ kind: "circle", box: [300, 200, 320, 300] }], page)[0].kind, "ellipse");
});
