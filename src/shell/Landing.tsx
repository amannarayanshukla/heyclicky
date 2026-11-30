import type { CSSProperties } from "react";
import { PAGES } from "./pages";
import { QUESTIONS } from "./questions";

const chip: CSSProperties = {
  border: "1px solid rgba(238,241,236,0.2)",
  background: "rgba(238,241,236,0.1)",
  color: "#eef1ec",
  borderRadius: 999,
  padding: "8px 12px",
  fontSize: 13,
  cursor: "pointer",
  fontFamily: "var(--ui)",
};

export function Landing({ onSnap, onSample, onQuestion }: {
  onSnap: () => void;
  onSample: (pageId: string) => void;
  onQuestion: (questionId: string) => void;
}) {
  return (
    <div
      data-testid="clicky-landing"
      style={{
        minHeight: "100%",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 28,
        padding: 28,
        color: "#eef1ec",
        fontFamily: "var(--ui)",
      }}
    >
      <strong style={{ fontFamily: "var(--display)", fontSize: 36, letterSpacing: "-0.04em" }}>Hey Clicky</strong>
      <p style={{ margin: 0, opacity: 0.8, textAlign: "center", maxWidth: 320, lineHeight: 1.4 }}>
        Snap a textbook page or a homework question
      </p>
      <button
        data-testid="clicky-camera"
        type="button"
        onClick={onSnap}
        style={{
          width: 96,
          height: 96,
          borderRadius: "50%",
          border: "2px dashed rgba(238,241,236,0.45)",
          background: "rgba(238,241,236,0.08)",
          color: "#eef1ec",
          fontSize: 32,
          cursor: "pointer",
        }}
        aria-label="Snap a page"
      >
        📷
      </button>
      <div style={{ display: "flex", flexDirection: "column", gap: 10, alignItems: "center", maxWidth: 420 }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "center" }}>
          {PAGES.map((p) => (
            <button
              key={p.id}
              type="button"
              data-testid={`sample-${p.id}`}
              onClick={() => onSample(p.id)}
              style={chip}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "center" }}>
          {QUESTIONS.map((q) => (
            <button
              key={q.id}
              type="button"
              data-testid={`question-${q.id}`}
              onClick={() => onQuestion(q.id)}
              style={{ ...chip, borderColor: "rgba(15,107,92,0.55)", background: "rgba(15,107,92,0.28)" }}
            >
              {q.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
