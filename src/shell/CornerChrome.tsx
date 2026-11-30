import { useState, type ReactNode } from "react";
import { HoldMic } from "./HoldMic";
import { HAND_INTENTS, LEVELS, type LevelId } from "./session";
import type { Tool } from "../clicky/state";
import { PAINT, type Ink } from "../clicky/shapes";

const TOOLS: Tool[] = ["mark", "ellipse", "path", "highlight", "rect", "arrow", "underline", "eraser"];
const INKS: Ink[] = ["red", "blue", "green", "yellow", "ink"];

export function CornerChrome({
  brand,
  level,
  onLevel,
  hasPhoto,
  hasMarks,
  asking,
  tool,
  color,
  onTool,
  onColor,
  onUndo,
  onClear,
  onHandAsk,
  onHoldAsk,
  onChangePage,
  onResnap,
  onSpeak,
  overflowExtra,
}: {
  brand?: ReactNode;
  level: LevelId;
  onLevel: (lv: LevelId) => void;
  hasPhoto: boolean;
  hasMarks: boolean;
  asking: boolean;
  tool: Tool;
  color: Ink;
  onTool: (t: Tool) => void;
  onColor: (c: Ink) => void;
  onUndo: () => void;
  onClear: () => void;
  onHandAsk: (question: string) => void;
  onHoldAsk: (text: string) => void;
  onChangePage: () => void;
  onResnap: () => void;
  onSpeak: () => void;
  overflowExtra?: ReactNode;
}) {
  const [handOpen, setHandOpen] = useState(false);
  const [levelOpen, setLevelOpen] = useState(false);
  const [overflowOpen, setOverflowOpen] = useState(false);
  const [penOpen, setPenOpen] = useState(false);
  const levelLabel = LEVELS.find((l) => l.id === level)?.label ?? "High school";

  return (
    <div data-testid="clicky-corner-chrome" style={{ position: "fixed", inset: 0, zIndex: 12, pointerEvents: "none" }}>
      <button
        type="button"
        data-testid="clicky-brand"
        onClick={() => { setOverflowOpen((o) => !o); setHandOpen(false); setLevelOpen(false); setPenOpen(false); }}
        style={{
          position: "absolute", top: 14, left: 16, zIndex: 8, pointerEvents: "auto",
          border: "none", background: "transparent", color: "rgba(238,241,236,0.9)",
          fontFamily: "var(--display)", fontSize: 16, fontWeight: 700, letterSpacing: "-0.03em",
          cursor: "pointer", textShadow: "0 1px 8px rgba(0,0,0,0.5)",
        }}
      >
        {brand ?? "Hey Clicky"}
      </button>

      <div style={{ position: "absolute", top: 12, right: 12, zIndex: 8, pointerEvents: "auto" }}>
        <button
          type="button"
          data-testid="clicky-level-pill"
          onClick={() => { setLevelOpen((o) => !o); setHandOpen(false); setOverflowOpen(false); }}
          style={pill()}
        >
          {levelLabel} ▾
        </button>
        {levelOpen && (
          <div data-testid="clicky-level-menu" style={{ ...menu(), right: 0, top: 40, width: 140 }}>
            {LEVELS.map((lv) => (
              <button
                key={lv.id}
                type="button"
                data-testid={"clicky-level-" + lv.id}
                onClick={() => { onLevel(lv.id); setLevelOpen(false); }}
                style={item(lv.id === level)}
              >
                {lv.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {overflowOpen && (
        <div data-testid="clicky-overflow" style={{ ...menu(), left: 16, top: 44, width: 160, pointerEvents: "auto" }}>
          <button type="button" data-testid="page-picker" onClick={() => { onChangePage(); setOverflowOpen(false); }} style={item(false)}>Change page</button>
          <button type="button" data-testid="clicky-overflow-resnap" onClick={() => { onResnap(); setOverflowOpen(false); }} style={item(false)}>Re-snap</button>
          <button type="button" data-testid="clicky-speaker" onClick={() => { onSpeak(); setOverflowOpen(false); }} style={item(false)}>Read photo</button>
          <button type="button" data-testid="clicky-pen-kit" onClick={() => { setPenOpen((p) => !p); }} style={item(penOpen)}>Pen kit</button>
          {overflowExtra}
        </div>
      )}

      {penOpen && (
        <div data-testid="clicky-pen-panel" style={{ ...menu(), left: 16, top: overflowOpen ? 200 : 44, width: 200, pointerEvents: "auto" }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, padding: 4 }}>
            {TOOLS.map((t) => (
              <button key={t} type="button" data-testid={`clicky-tool-${t}`} onClick={() => onTool(t)} style={item(tool === t)}>{t}</button>
            ))}
          </div>
          <div style={{ display: "flex", gap: 4, padding: 4 }}>
            {INKS.map((c) => (
              <button key={c} type="button" data-testid={`clicky-color-${c}`} onClick={() => onColor(c)} style={{ ...item(color === c), padding: "6px 8px" }}>
                <span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 999, background: PAINT[c] }} />
              </button>
            ))}
          </div>
          <button type="button" data-testid="clicky-undo" onClick={onUndo} style={item(false)}>undo</button>
          <button type="button" data-testid="clicky-clear" onClick={onClear} style={item(false)}>clear</button>
        </div>
      )}

      <div style={{ position: "absolute", left: 16, bottom: 16, zIndex: 8, pointerEvents: "auto" }}>
        <button
          type="button"
          data-testid="clicky-hand"
          onClick={() => { setHandOpen((o) => !o); setLevelOpen(false); setOverflowOpen(false); }}
          style={{
            width: 36, height: 36, borderRadius: "50%",
            background: "rgba(20,24,28,0.78)", color: "#eef1ec",
            border: "1px solid rgba(238,241,236,0.2)", fontSize: 15, cursor: "pointer",
          }}
          aria-label="Ask"
        >
          ✋
        </button>
        {handOpen && (
          <div data-testid="clicky-hand-menu" style={{ ...menu(), left: 0, bottom: 44, width: 140 }}>
            {HAND_INTENTS.map((h) => {
              const blocked = (h.id === "solve" && !hasPhoto) || (h.id === "explain" && !hasMarks);
              return (
                <button
                  key={h.id}
                  type="button"
                  data-testid={`clicky-chip-${h.id}`}
                  disabled={asking || blocked}
                  onClick={() => { setHandOpen(false); onHandAsk(h.question); }}
                  style={{ ...item(false), opacity: asking || blocked ? 0.45 : 1 }}
                >
                  {h.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div style={{ position: "absolute", right: 16, bottom: 16, zIndex: 8, pointerEvents: "auto" }}>
        <HoldMic disabled={asking} onTranscript={onHoldAsk} />
      </div>
    </div>
  );
}

function pill(): React.CSSProperties {
  return {
    background: "rgba(20,24,28,0.72)", color: "#eef1ec",
    border: "1px solid rgba(238,241,236,0.18)", borderRadius: 999,
    padding: "5px 9px", fontSize: 11, fontWeight: 600, cursor: "pointer",
    fontFamily: "var(--ui)", backdropFilter: "blur(8px)",
  };
}

function menu(): React.CSSProperties {
  return {
    position: "absolute",
    background: "rgba(20,24,28,0.94)", border: "1px solid rgba(238,241,236,0.15)",
    borderRadius: 12, padding: 6, boxShadow: "0 12px 28px rgba(0,0,0,0.35)",
    backdropFilter: "blur(10px)", display: "flex", flexDirection: "column", gap: 2,
  };
}

function item(on: boolean): React.CSSProperties {
  return {
    border: "none", textAlign: "left", width: "100%",
    background: on ? "#0f6b5c" : "transparent", color: "#eef1ec",
    fontSize: 12, fontWeight: 600, padding: "8px 10px", borderRadius: 8,
    cursor: "pointer", fontFamily: "var(--ui)",
  };
}
