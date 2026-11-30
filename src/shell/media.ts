/** Camera capture + optional read-aloud helpers for the shell. */

export async function openCameraPreview(video: HTMLVideoElement): Promise<MediaStream> {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
  video.srcObject = stream;
  await video.play().catch(() => {});
  return stream;
}

export function snapFromVideo(video: HTMLVideoElement): string {
  const w = video.videoWidth || 640;
  const h = video.videoHeight || 480;
  const scale = Math.min(1, 960 / w);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.72);
}

export async function readPhotoAloud(photo: string, said: string): Promise<string> {
  const comma = photo.indexOf(",");
  const image = comma >= 0 ? photo.slice(comma + 1) : photo;
  const res = await fetch("/api/read", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ image, mime: "image/jpeg", said }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "I couldn't read the writing.");
  const text = String(data.text || "").trim();
  if (!text) throw new Error("I couldn't read the writing.");
  return text;
}
