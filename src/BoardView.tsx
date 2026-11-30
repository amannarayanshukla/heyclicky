import { useMemo } from "react";
import type { Shape } from "./clicky/shapes";
import { toSvg } from "./clicky/shapes";
import { levelBoard, type Level } from "./demoBoard";

export function BoardView({ shapes, at, lesson, text, level }: { shapes: Shape[]; at: number; lesson: string; text: string; level: Level }) {
  const drawn = useMemo(() => levelBoard(level, at, lesson + " " + text) ?? shapes, [shapes, at, lesson, text, level]);
  const html = useMemo(() => toSvg(drawn, 360, 200), [drawn]);
  return (
    <div
      data-testid="clicky-board"
      style={{ background: "#fff", borderRadius: 8, overflow: "hidden" }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
