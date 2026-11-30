import { useRef, useState } from "react";
import { finalizeHold, shouldSendTranscript } from "./session";

type RecError = { error?: string };
type Rec = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<{ isFinal?: boolean } & ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev?: RecError) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

function speechCtor(): (new () => Rec) | null {
  const w = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

const SHORT_TAP_MS = 280;
const END_WAIT_MS = 700;

export function HoldMic({ onTranscript, disabled }: {
  onTranscript: (text: string) => void;
  disabled?: boolean;
}) {
  const [holding, setHolding] = useState(false);
  const [latched, setLatched] = useState(false);
  const [live, setLive] = useState("");
  const [hint, setHint] = useState("");
  const recRef = useRef<Rec | null>(null);
  const finalsRef = useRef<string[]>([]);
  const partialRef = useRef("");
  const activeRef = useRef(false);
  const latchedRef = useRef(false);
  const downAtRef = useRef(0);
  const finishingRef = useRef(false);

  function showHint(msg: string, ms = 1800) {
    setHint(msg);
    window.setTimeout(() => setHint(""), ms);
  }

  function applyResult(ev: { results: ArrayLike<{ isFinal?: boolean } & ArrayLike<{ transcript: string }>> }) {
    let partial = "";
    const finals: string[] = [];
    for (let i = 0; i < ev.results.length; i++) {
      const row = ev.results[i];
      const piece = row[0]?.transcript || "";
      if (row.isFinal) finals.push(piece);
      else partial = piece;
    }
    finalsRef.current = finals;
    partialRef.current = partial;
    setLive(finalizeHold(partial, finals));
  }

  function finishWithText() {
    if (finishingRef.current) return;
    finishingRef.current = true;
    const text = finalizeHold(partialRef.current, finalsRef.current);
    finalsRef.current = [];
    partialRef.current = "";
    setLive("");
    setHolding(false);
    setLatched(false);
    activeRef.current = false;
    latchedRef.current = false;
    finishingRef.current = false;
    if (!shouldSendTranscript(text)) {
      showHint("Say something while holding");
      return;
    }
    setHint("");
    onTranscript(text);
  }

  /** Stop recognition and wait for late finals (onend) before reading the transcript. */
  function stopRecognition() {
    const rec = recRef.current;
    recRef.current = null;
    if (!rec) {
      finishWithText();
      return;
    }
    let done = false;
    const doneOnce = () => {
      if (done) return;
      done = true;
      finishWithText();
    };
    rec.onend = doneOnce;
    rec.onerror = (ev) => {
      if (ev?.error === "aborted") {
        doneOnce();
        return;
      }
      doneOnce();
    };
    try {
      rec.stop();
    } catch {
      doneOnce();
      return;
    }
    window.setTimeout(doneOnce, END_WAIT_MS);
  }

  function stopAndSend() {
    if (!activeRef.current && !latchedRef.current) return;
    // Stop the restart-on-end loop, but keep the bubble up until finals arrive.
    activeRef.current = false;
    latchedRef.current = false;
    setLatched(false);
    stopRecognition();
  }

  function startHold() {
    if (disabled || activeRef.current || finishingRef.current) return;
    const Ctor = speechCtor();
    if (!Ctor) {
      showHint("No mic in this browser", 2000);
      return;
    }
    activeRef.current = true;
    latchedRef.current = false;
    finishingRef.current = false;
    setHolding(true);
    setLatched(false);
    setHint("");
    setLive("");
    finalsRef.current = [];
    partialRef.current = "";
    const rec = new Ctor();
    rec.lang = "en-IN";
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = applyResult;
    rec.onerror = (ev) => {
      const err = ev?.error || "";
      // aborted: we called stop(). no-speech: keep listening while still active.
      if (err === "aborted" || err === "no-speech") return;
      if (err === "not-allowed") {
        activeRef.current = false;
        latchedRef.current = false;
        setHolding(false);
        setLatched(false);
        setLive("");
        try { recRef.current?.stop(); } catch { /* ignore */ }
        recRef.current = null;
        showHint("Mic permission needed", 2500);
        return;
      }
      if (activeRef.current || latchedRef.current) stopAndSend();
    };
    rec.onend = () => {
      if (!(activeRef.current || latchedRef.current)) return;
      try { rec.start(); } catch { /* ignore */ }
    };
    recRef.current = rec;
    try {
      rec.start();
    } catch {
      activeRef.current = false;
      latchedRef.current = false;
      setHolding(false);
      setLatched(false);
      setLive("");
      showHint("Mic did not start", 2000);
    }
  }

  function onPointerDown(e: React.PointerEvent<HTMLButtonElement>) {
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    downAtRef.current = Date.now();
    // Second tap while latched → send what we heard.
    if (latchedRef.current) {
      stopAndSend();
      return;
    }
    startHold();
  }

  function onPointerUp() {
    if (latchedRef.current) return;
    if (!activeRef.current) return;
    const heldMs = Date.now() - downAtRef.current;
    // Quick tap: keep listening until the next tap (click-to-talk).
    if (heldMs < SHORT_TAP_MS) {
      latchedRef.current = true;
      setLatched(true);
      return;
    }
    stopAndSend();
  }

  const bubble = holding
    ? (live || (latched ? "Listening — tap mic when done" : "listening…"))
    : hint;

  return (
    <div style={{ position: "relative" }}>
      <button
        type="button"
        data-testid="clicky-mic"
        disabled={disabled}
        aria-label="Hold to talk"
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onLostPointerCapture={onPointerUp}
        onContextMenu={(e) => e.preventDefault()}
        style={{
          width: 40,
          height: 40,
          borderRadius: "50%",
          border: "1px solid rgba(255,255,255,0.12)",
          background: holding ? "#148f7b" : "#0f6b5c",
          color: "#f4fffb",
          fontSize: 16,
          cursor: disabled ? "default" : "pointer",
          boxShadow: holding
            ? "0 0 0 6px rgba(15,107,92,0.28), 0 8px 20px rgba(0,0,0,0.4)"
            : "0 6px 18px rgba(0,0,0,0.35)",
          opacity: disabled ? 0.5 : 1,
          touchAction: "none",
          fontFamily: "var(--ui)",
        }}
      >
        🎙️
      </button>
      {bubble && (
        <span
          data-testid={holding ? "clicky-mic-live" : "clicky-mic-hint"}
          style={{
            position: "absolute",
            right: 0,
            bottom: 48,
            maxWidth: 260,
            whiteSpace: "pre-wrap",
            fontSize: 12,
            lineHeight: 1.35,
            background: "rgba(14,18,22,0.92)",
            color: holding && !live ? "rgba(244,255,251,0.55)" : "#f4fffb",
            padding: "6px 10px",
            borderRadius: 10,
            border: "1px solid rgba(255,255,255,0.08)",
            boxShadow: "0 8px 24px rgba(0,0,0,0.35)",
            pointerEvents: "none",
          }}
        >
          {bubble}
        </span>
      )}
    </div>
  );
}
