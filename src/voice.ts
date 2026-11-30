/** Gemini's voice for a line, as a playable URL. Each line is fetched once, so back/replay is free. */
const cache = new Map<string, Promise<string>>();

export function voiceUrl(text: string): Promise<string> {
  const line = text.replace(/\s+/g, " ").trim();
  const hit = cache.get(line);
  if (hit) return hit;
  const job = fetch("/api/speak", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text: line }),
  }).then(async (res) => {
    if (!res.ok) throw new Error("The voice did not answer.");
    return URL.createObjectURL(await res.blob());
  });
  job.catch(() => cache.delete(line));
  cache.set(line, job);
  return job;
}

/** Speak with the browser's own voice; the fallback when Gemini's voice is unavailable. */
export function browserSay(text: string, onEnd?: () => void, onWord?: (charIndex: number) => void): boolean {
  const synth = window.speechSynthesis;
  if (!synth) return false;
  synth.cancel();
  const say = new SpeechSynthesisUtterance(text);
  say.lang = "en-IN";
  if (onWord) say.onboundary = (e) => onWord(e.charIndex);
  if (onEnd) say.onend = onEnd;
  synth.speak(say);
  return true;
}
