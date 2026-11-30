export type LevelId = "child" | "school" | "college" | "expert";

export type Surface =
  | { kind: "landing" }
  | { kind: "page"; pageId: string }
  | { kind: "photo" };

export const LEVELS: { id: LevelId; label: string }[] = [
  { id: "child", label: "Like I am 5" },
  { id: "school", label: "High school" },
  { id: "college", label: "College" },
  { id: "expert", label: "Expert" },
];

export const HAND_INTENTS: { id: string; label: string; question: string }[] = [
  { id: "explain", label: "Explain this", question: "Explain this" },
  { id: "solve", label: "Solve this", question: "Solve this" },
  { id: "deeper", label: "Go deeper", question: "Go deeper" },
  { id: "example", label: "Show an example", question: "Show an example" },
];

export function canAskExplain(hasMarks: boolean): boolean {
  return hasMarks;
}

export function canAskSolve(hasPhoto: boolean): boolean {
  return hasPhoto;
}

export function shouldSendTranscript(text: string): boolean {
  return text.trim().length > 0;
}

export function nextSurfaceAfterSample(pageId: string): Surface {
  return { kind: "page", pageId };
}

export function nextSurfaceAfterPhoto(): Surface {
  return { kind: "photo" };
}

export function finalizeHold(partial: string, finals: string[]): string {
  return [...finals, partial].map((s) => s.trim()).filter(Boolean).join(" ");
}
