/** Background everyday picture for the analogy beat. Late or failed = stay on the book. */

export type AnalogyPic = { title: string; board: unknown[] };

const cache = new Map<string, Promise<AnalogyPic | null>>();

export function fetchAnalogy(lesson: string, text: string, level = "school"): Promise<AnalogyPic | null> {
  const key = lesson + "|" + text + "|" + level;
  const hit = cache.get(key);
  if (hit) return hit;
  const job = fetch("/api/analogy", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ lesson, text, level }),
  })
    .then(async (res) => {
      if (!res.ok) return null;
      const data = await res.json();
      if (!Array.isArray(data.board) || data.board.length < 2) return null;
      return { title: String(data.title || "like this"), board: data.board as unknown[] };
    })
    .catch(() => null);
  cache.set(key, job);
  return job;
}
