import { key } from "./env.mjs";

const MODEL = process.env.TTS_MODEL || "gemini-3.8-flash-tts";
const VOICE = process.env.TTS_VOICE || "Kore";
const STYLE = "a warm, relaxed friend explaining to a student the night before an exam, Indian English, unhurried";
const cache = new Map();
const CACHE_MAX = 200;

/** One spoken line as WAV bytes. The same line is only paid for once per server run. */
export function speak(text) {
  const line = String(text || "").replace(/\s+/g, " ").trim().slice(0, 600);
  if (!line) return Promise.reject(new Error("nothing to say"));
  if (cache.has(line)) return cache.get(line);
  const job = synth(line).catch((err) => {
    cache.delete(line);
    throw err;
  });
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(line, job);
  return job;
}

async function synth(line) {
  const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + MODEL + ":generateContent", {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key("GEMINI_API_KEY") },
    signal: AbortSignal.timeout(30000),
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: line, speech_metadata: { style: STYLE } }] }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: { voiceConfig: { voice: VOICE } },
      },
    }),
  });
  if (!r.ok) throw new Error("tts " + r.status);
  const data = await r.json();
  const part = (data.candidates?.[0]?.content?.parts || []).find((p) => p.inlineData?.data || p.inline_data?.data);
  const b64 = part?.inlineData?.data || part?.inline_data?.data;
  if (!b64) throw new Error("tts empty");
  const audio = Buffer.from(b64, "base64");
  const mime = part.inlineData?.mimeType || part.inline_data?.mime_type || "";
  return audio.subarray(0, 4).toString("ascii") === "RIFF" ? audio : wav(audio, rateOf(mime));
}

function rateOf(mime) {
  const m = String(mime).match(/rate=(\d+)/);
  return m ? Number(m[1]) : 24000;
}

/** Raw 16-bit mono PCM wrapped in a WAV header, for when the API sends headerless audio. */
function wav(pcm, rate) {
  const head = Buffer.alloc(44);
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + pcm.length, 4);
  head.write("WAVE", 8);
  head.write("fmt ", 12);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36);
  head.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([head, pcm]);
}
