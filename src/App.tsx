import { useEffect, useRef, useState } from "react";
import ClickyOverlay, { type ClickyApi } from "./clicky/ClickyOverlay";
import type { Ink } from "./clicky/shapes";
import type { Tool } from "./clicky/state";
import { fakeAsk } from "./fakeAsk";
import { browserSay, voiceUrl } from "./voice";
import { CornerChrome } from "./shell/CornerChrome";
import { Landing } from "./shell/Landing";
import { openCameraPreview, readPhotoAloud, snapFromVideo } from "./shell/media";
import { PAGES } from "./shell/pages";
import { QUESTIONS } from "./shell/questions";
import {
  nextSurfaceAfterPhoto,
  nextSurfaceAfterSample,
  type LevelId,
  type Surface,
} from "./shell/session";

function Page({ src }: { src: string }) {
  return (
    <img
      src={src}
      alt=""
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain", background: "#fff" }}
    />
  );
}

export default function App() {
  const [surface, setSurface] = useState<Surface>({ kind: "landing" });
  const [pageId, setPageId] = useState<string>(PAGES[0].id);
  const [photo, setPhoto] = useState("");
  const [photoFrame, setPhotoFrame] = useState({ w: 960, h: 1280 });
  const [said, setSaid] = useState("");
  const [level, setLevel] = useState<LevelId>("school");
  const [markCount, setMarkCount] = useState(0);
  const [asking, setAsking] = useState(false);
  const [tool, setTool] = useState<Tool>("mark");
  const [color, setColor] = useState<Ink>("red");
  const [camLive, setCamLive] = useState(false);
  const [shellError, setShellError] = useState("");
  const apiRef = useRef<ClickyApi | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const page = PAGES.find((p) => p.id === pageId) ?? PAGES[0];

  useEffect(() => {
    (window as unknown as { __setClickyPhoto?: (p: string) => void }).__setClickyPhoto = (p) => {
      setPhoto(p);
      if (p) setSurface(nextSurfaceAfterPhoto());
    };
    return () => { delete (window as unknown as { __setClickyPhoto?: (p: string) => void }).__setClickyPhoto; };
  }, []);

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
  }, []);

  // The ink layer must have the photo's own shape, or every mark slides off a photo that is not 3:4.
  useEffect(() => {
    if (!photo) return;
    const img = new Image();
    img.onload = () => { if (img.naturalWidth && img.naturalHeight) setPhotoFrame({ w: img.naturalWidth, h: img.naturalHeight }); };
    img.src = photo;
  }, [photo]);

  async function startSnap() {
    setShellError("");
    try {
      setCamLive(true);
      requestAnimationFrame(async () => {
        if (!videoRef.current) return;
        try {
          streamRef.current = await openCameraPreview(videoRef.current);
        } catch {
          setCamLive(false);
          setShellError("The camera did not open.");
        }
      });
    } catch {
      setShellError("The camera did not open.");
    }
  }

  function takeSnap() {
    const video = videoRef.current;
    if (!video) return;
    const data = snapFromVideo(video);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCamLive(false);
    setPhoto(data);
    setSurface(nextSurfaceAfterPhoto());
  }

  function goLanding() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCamLive(false);
    setSurface({ kind: "landing" });
  }

  async function speakPhoto() {
    setShellError("");
    if (!photo) {
      setShellError("Take a photo of the writing first.");
      return;
    }
    try {
      const text = await readPhotoAloud(photo, said);
      setSaid(text);
      voiceUrl(text).then((url) => new Audio(url).play()).catch(() => browserSay(text));
    } catch (e) {
      setShellError(e instanceof Error ? e.message : "I couldn't read the writing.");
    }
  }

  function askNow(question: string) {
    apiRef.current?.askNow(question, level);
  }

  if (surface.kind === "landing") {
    return (
      <>
        <Landing
          onSnap={() => void startSnap()}
          onSample={(id) => {
            setPageId(id);
            setSurface(nextSurfaceAfterSample(id));
          }}
          onQuestion={(id) => {
            const q = QUESTIONS.find((x) => x.id === id);
            if (!q) return;
            const img = new Image();
            img.crossOrigin = "anonymous";
            img.onload = () => {
              const canvas = document.createElement("canvas");
              canvas.width = img.naturalWidth || 960;
              canvas.height = img.naturalHeight || 1280;
              canvas.getContext("2d")?.drawImage(img, 0, 0);
              const data = canvas.toDataURL("image/jpeg", 0.92);
              setPhoto(data);
              setSaid(q.ask);
              setSurface(nextSurfaceAfterPhoto());
            };
            img.src = q.src;
          }}
        />
        {camLive && (
          <div style={{ position: "fixed", inset: 0, zIndex: 40, background: "rgba(0,0,0,0.85)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 12, padding: 16 }}>
            <video ref={videoRef} data-testid="clicky-camera-preview" autoPlay playsInline muted style={{ width: "min(100%, 480px)", borderRadius: 12, background: "#111" }} />
            <button type="button" data-testid="clicky-camera-take" onClick={takeSnap} style={{ padding: "10px 18px", borderRadius: 999, border: "none", background: "#0f6b5c", color: "#fff", fontWeight: 700, cursor: "pointer" }}>take</button>
            <button type="button" onClick={() => { streamRef.current?.getTracks().forEach((t) => t.stop()); streamRef.current = null; setCamLive(false); }} style={{ background: "transparent", border: "none", color: "#ccc", cursor: "pointer" }}>cancel</button>
          </div>
        )}
        {shellError && <p style={{ position: "fixed", bottom: 24, left: 0, right: 0, textAlign: "center", color: "#ff8a80" }}>{shellError}</p>}
      </>
    );
  }

  const src = surface.kind === "photo" && photo ? photo : page.src;
  const frame = surface.kind === "photo" ? photoFrame : { w: 935, h: 1254 };

  return (
    <>
      <ClickyOverlay
        key={surface.kind === "photo" ? "photo" : page.id}
        frame={frame}
        apiRef={apiRef}
        level={level}
        onMarksChange={setMarkCount}
        onAskingChange={setAsking}
        ask={async (q, marks, lv) => {
          if (q.trim().toLowerCase() === "solve this") {
            if (!photo) throw new Error("Take a photo of the question first.");
            setSurface(nextSurfaceAfterPhoto());
          }
          return fakeAsk(q, marks, page.id, { level: lv, photo, said, onPhoto: surface.kind === "photo" });
        }}
      >
        <Page src={src} />
      </ClickyOverlay>
      <CornerChrome
        level={level}
        onLevel={setLevel}
        hasPhoto={!!photo}
        hasMarks={markCount > 0}
        asking={asking}
        tool={tool}
        color={color}
        onTool={(t) => { setTool(t); apiRef.current?.setTool(t); }}
        onColor={(c) => { setColor(c); apiRef.current?.setColor(c); }}
        onUndo={() => apiRef.current?.undo()}
        onClear={() => apiRef.current?.clear()}
        onHandAsk={askNow}
        onHoldAsk={(text) => { setSaid(text); askNow(text); }}
        onChangePage={goLanding}
        onResnap={() => void startSnap()}
        onSpeak={() => void speakPhoto()}
      />
      {camLive && (
        <div style={{ position: "fixed", inset: 0, zIndex: 40, background: "rgba(0,0,0,0.85)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 12, padding: 16 }}>
          <video ref={videoRef} autoPlay playsInline muted style={{ width: "min(100%, 480px)", borderRadius: 12, background: "#111" }} />
          <button type="button" onClick={takeSnap} style={{ padding: "10px 18px", borderRadius: 999, border: "none", background: "#0f6b5c", color: "#fff", fontWeight: 700, cursor: "pointer" }}>take</button>
          <button type="button" onClick={() => { streamRef.current?.getTracks().forEach((t) => t.stop()); streamRef.current = null; setCamLive(false); }} style={{ background: "transparent", border: "none", color: "#ccc", cursor: "pointer" }}>cancel</button>
        </div>
      )}
      {shellError && <p data-testid="clicky-hear-error" style={{ position: "fixed", bottom: 64, left: 16, right: 16, zIndex: 20, textAlign: "center", color: "#ff8a80" }}>{shellError}</p>}
    </>
  );
}
