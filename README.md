# Hey Clicky

A voice-first tutor that teaches on the student's own page.

The student opens a textbook page or photographs a homework question, circles the part they are stuck on, and asks out loud. The tutor answers in a spoken voice and writes on the page as it talks, like a teacher with a red pen: it circles the phrase it is talking about, marks readings on a graph, and draws a figure and the working for a question.

## Run it

```bash
docker compose up --build
```

Then open http://localhost:3000.

The app starts with no keys and no `.env` file. You can open the sample pages, take a photo, and circle things. When a feature needs the AI it shows a "Key not set" message.

To turn the tutor on, copy `.env.example` to `.env`, add a Google Gemini key, and start it again:

```bash
cp .env.example .env    # then set GEMINI_API_KEY
docker compose up --build
```

**Figures in a Docker run.** The ray diagrams on the solve board are drawn by a separate diagram renderer that is not part of this repo. In a plain `docker compose up` the tutor still explains, marks the page, speaks, and writes out the working for a question step by step, but the figure is not drawn; the board says "Couldn't draw the figure — following with steps." The hosted demo has the renderer attached, so figures are drawn there.

Without Docker (Node 22 or newer):

```bash
npm install
npm run dev
```

## What to try

1. Pick **10 · Electricity**, circle the graph, tap the hand button and choose **Explain this**. You get an eight-step spoken lesson that marks the graph as it goes.
2. On the same page, hold the mic and ask a question, for example "why does the temperature have to stay the same?". A specific question gets a short answer; "give me a summary of this page" gets three to five points, each marked where the page says it.
3. Pick **Q · Light Q10**, circle a question, and choose **Solve this**. The circled question is pinned at the top and the rest of the screen becomes a board with the figure and the working, one step at a time.
4. Tap the camera to use your own page or homework.

Voice input uses the browser's speech recognition, so use Chrome.

## How it works

- **The model says what, the code decides where.** The model sees an enlarged crop of the marked area with a numbered grid drawn on it, and returns marks in grid coordinates. The server maps them back onto the page, straightens lines, and places labels, so marks land where a teacher would put them.
- **The question decides the shape.** "Explain this" gets the full eight-beat lesson. A specific question gets a shorter cut of the same story. A summary gets a few marked points. A homework question gets its own eight steps: read, goal, givens, figure, method, work, answer, next.
- **Every lesson is checked before it is shown.** A lesson that drifts off the marked topic or comes back incomplete is retried once and otherwise refused with a plain message.
- **One process.** The API routes live in a Vite plugin (`server/teach.mjs`), so the page and the API are served together on one port.

| Path | What is there |
|---|---|
| `src/` | React app: the page, the ink layer, the board, voice in and out |
| `server/eye.mjs` | Prompts and model calls for explaining, structuring and solving |
| `server/ink.mjs` | Turns the model's marks into page ink |
| `server/png-crop.mjs` | PNG crop, upscale and reference grid, with no image library |
| `server/lesson-check.mjs` | Checks and repairs a lesson before it is shown |
| `server/voice.mjs` | Spoken voice |
| `server/*.test.mjs` | Unit tests: `node --test server/*.test.mjs src/clicky/*.test.mjs src/shell/*.test.mjs` |

## What it depends on

| Service | Used for | If it is missing |
|---|---|---|
| Google Gemini (`GEMINI_API_KEY`) | Reading the page, writing the lesson, speaking | "Key not set"; the page still opens and can be marked |
| OpenRouter, Zhipu (optional keys) | Fallback models if Gemini fails | Skipped |
| Browser speech recognition | Asking by voice | Use the hand button instead |
| Diagram renderer (optional, set `AITUTOR_BRICKS_ROOT`) | Ray diagrams on the solve board | The solution continues with the working steps and no figure |

## Sample pages

The sample pages are from NCERT Science textbooks (Class 10 and Class 12) and are included only so the demo has something to teach from.
