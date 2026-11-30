import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { browserSay, voiceUrl } from "./voice";

type Rec = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

function speechCtor(): (new () => Rec) | null {
  const w = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function HearBar({ left, photo = "", onPhoto, said = "", onSaid }: {
  left?: ReactNode;
  photo?: string;
  onPhoto?: (photo: string) => void;
  said?: string;
  onSaid?: (said: string) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recRef = useRef<Rec | null>(null);
  const [live, setLive] = useState(false);
  const [listening, setListening] = useState(false);
  const [reading, setReading] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const setPhoto = (p: string) => onPhoto?.(p);
  const setSaid = (t: string) => onSaid?.(t);

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    recRef.current?.stop();
    window.speechSynthesis?.cancel();
  }, []);

  async function camera() {
    setError("");
    if (live) {
      const video = videoRef.current;
      if (!video) return;
      const w = video.videoWidth || 640;
      const h = video.videoHeight || 480;
      const scale = Math.min(1, 960 / w);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
      setPhoto(canvas.toDataURL("image/jpeg", 0.72));
      setReading("");
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      setLive(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      streamRef.current = stream;
      setLive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) videoRef.current.srcObject = stream;
      });
    } catch {
      setError("The camera did not open.");
    }
  }

  function dash() {
    setError("");
    if (listening) {
      recRef.current?.stop();
      setListening(false);
      return;
    }
    const Ctor = speechCtor();
    if (!Ctor) {
      setError("This browser has no microphone.");
      return;
    }
    const rec = new Ctor();
    rec.lang = "en-IN";
    rec.continuous = false;
    rec.interimResults = true;
    rec.onresult = (ev) => {
      let text = "";
      for (let i = 0; i < ev.results.length; i++) text += ev.results[i][0]?.transcript || "";
      setSaid(text.trim());
    };
    rec.onerror = () => setError("I couldn't hear that.");
    rec.onend = () => setListening(false);
    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      setError("The microphone did not start.");
    }
  }

  async function speaker() {
    setError("");
    window.speechSynthesis?.cancel();
    if (!photo) {
      const miss = "Take a photo of the writing first.";
      setError(miss);
      speak(miss);
      return;
    }
    let text = reading;
    if (!text) {
      setBusy(true);
      try {
        const comma = photo.indexOf(",");
        const image = comma >= 0 ? photo.slice(comma + 1) : photo;
        const res = await fetch("/api/read", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ image, mime: "image/jpeg", said }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "I couldn't read the writing.");
        text = String(data.text || "").trim();
        if (!text) throw new Error("I couldn't read the writing.");
        setReading(text);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "I couldn't read the writing.";
        setError(msg);
        setBusy(false);
        return;
      }
      setBusy(false);
    }
    speak(text);
  }

  return (
    <div data-testid="clicky-hear" style={{ position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 30, background: "transparent", padding: "0 10px 10px" }}>
      <div style={{ borderRadius: 14, background: "rgba(238,241,236,0.96)", border: "1px solid var(--chrome-line)", padding: "8px 10px 10px", boxShadow: "0 -8px 28px rgba(0,0,0,0.22)" }}>
        {live && (
          <video ref={videoRef} data-testid="clicky-camera-preview" autoPlay playsInline muted style={{ width: "100%", maxHeight: 180, objectFit: "cover", borderRadius: 10, background: "#111", marginBottom: 8 }} />
        )}
        {reading && <p data-testid="clicky-reading" style={{ margin: "0 0 8px", fontSize: 15, lineHeight: 1.35, color: "var(--ink)" }}>{reading}</p>}
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {left}
          <button data-testid="clicky-camera" onClick={camera} style={btn(live || !!photo)}>
            {live ? "take" : photo ? "photo ✓" : "camera"}
          </button>
          <input
            data-testid="clicky-dash"
            value={said}
            onChange={(e) => setSaid(e.target.value)}
            placeholder={listening ? "listening…" : "Speak with Wispr Flow, or type"}
            aria-label="What you said"
            style={{ ...btn(false), flex: 1, minWidth: 0, cursor: "text", textAlign: "left" }}
          />
          <button data-testid="clicky-mic" onClick={dash} style={btn(listening)}>
            {listening ? "stop" : "mic"}
          </button>
          <button data-testid="clicky-speaker" onClick={speaker} disabled={busy} style={{ ...btn(false), opacity: busy ? 0.6 : 1 }}>
            {busy ? "reading" : "speaker"}
          </button>
        </div>
        {error && <p data-testid="clicky-hear-error" style={{ margin: "6px 0 0", color: "var(--danger)", fontSize: 13 }}>{error}</p>}
      </div>
    </div>
  );
}

let playing: HTMLAudioElement | null = null;

function speak(text: string) {
  playing?.pause();
  voiceUrl(text)
    .then((url) => {
      playing = new Audio(url);
      return playing.play();
    })
    .catch(() => browserSay(text));
}

function btn(on: boolean): CSSProperties {
  return {
    border: "1px solid var(--chrome-line)", borderRadius: 999, padding: "8px 14px", cursor: "pointer",
    background: on ? "var(--chip-on)" : "var(--chip)", color: on ? "var(--chip-on-ink)" : "var(--ink)",
    fontSize: 14, fontFamily: "var(--ui)",
  };
}
