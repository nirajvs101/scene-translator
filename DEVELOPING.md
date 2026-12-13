# Developing Scene Translator

Details for working on the code. For an overview, see [README.md](README.md).

## Deploy

The live app is at <https://nirajvs101.github.io/scene-translator/>. This repo's `main` branch holds the project; GitHub Pages serves the `gh-pages` branch, which holds only the app files. After committing a change, publish it with:

```bash
./deploy.sh
```

The site updates about a minute later.

## AI grading

Answers are graded by a small server, a free Cloudflare Worker named `scene-grader` (https://scene-grader.niraj-vs.workers.dev), that asks Google's Gemini (free tier) to label how each sentence of the original came through (same, slip, statement↔question, changed claim, …); the server turns the labels into a score. The same server imports YouTube clips: Gemini watches the chosen part and lists who says what, when. Its code is in `grader-worker/worker.js`. The Gemini API key is stored only in Cloudflare as a secret named `GEMINI_API_KEY`; never put it in this repo, the site, or a chat. The Google project has no billing, so the key can't cost money; when the free tier is busy or past its daily limit, grading falls back to word matching and imports say to try again later.

Each internet address gets a per-minute allowance (30 checks, 3 imports, and 5 automatic import retries), counted exactly by a small Durable Object per address; over it, the server answers 429 and the app pops up a notice to slow down. The same server also stores synced devices' data, one Durable Object (`SyncStore`) per sync code, allowing 30 syncs and 3 new codes a minute.

To change the grader, you need Node (`brew install node`) once, then:

1. Edit `grader-worker/worker.js` (or its settings in `grader-worker/wrangler.toml`) here and commit it.
2. Deploy it:

```bash
cd grader-worker && npm install && npm run deploy
```

The first time, `npx wrangler login` (in `grader-worker`) signs Wrangler in to the Cloudflare account in your browser.

The app's side is `ai-grader.js` (the grader's address, which models to ask, and how long to wait). Tests never call the real grader.

## Files

- `index.html`: page layout
- `style.css`: styling
- `scene.js`: supported languages and the café scene (speakers, lines, reference translations in every language)
- `doctor-scene.js`, `directions-scene.js`, `train-scene.js`: the other built-in scenes, in the same shape
- `character-names.js`: names for the built-in scenes' characters in every language, shown for the language they're speaking
- `scoring.js`: compares a translation to the reference (ignores accents, capitalization, and punctuation; works in any script)
- `punctuation.js`: adds capitals and ending punctuation to spoken answers
- `language-picker.js`: the searchable From/To language menus
- `scene-search.js`: finds scenes by title, keywords, and description, most relevant first
- `speak.js`: reads lines aloud, picking the best voice (natural device voice, then a Piper AI voice, then the basic device voice)
- `ai-voices.js`: which Piper AI voice each language uses, and asks the background worker to make speech
- `voice-worker.js`: downloads, caches, and runs Piper voices in the background so the page never freezes
- `custom-scene.js`: writes the request for an AI, turns its reply into a scene, and saves custom scenes in the browser
- `clip-scene.js`: imports a YouTube clip (link and times → the grader server → a scene of timed chunks, or, when Google's free tier is busy, a request to paste into the Gemini chat and its reply pasted back) and plays one chunk at a time in the video
- `tests.html`, `tests.js`: browser tests (not published to the live site)
- `deploy.sh`: publishes the app files to the live site
- `share-qr.png`: QR code for the live link
- `ai-grader.js`: sends an answer to the AI grader and picks the grade to use
- `celebrate.js`: the glow, confetti, and chime
- `greeting-wall.js`: the page background, "hello" in every language
- `word-of-the-day.js`: the daily word card: its words in every language (101 everyday, 15 for US holidays), which word shows each day, and the midnight switch
- `streak.js`: the daily streak pill: which days count, how long the streak is, and its message
- `grader-worker/worker.js`: the AI grader's server code (deployed to Cloudflare by hand)
- `progress.js`: saves each run's dated line scores and draws the Progress page (📈 Progress)
- `settings.js`: ⚙️ Settings: light/dark, text size, high contrast, and the background wall (loaded first, so colors are right before the page draws)
- `tour.js`: the welcome tour shown on a first visit (and from ⚙️ Settings)
- `shortcuts.js`: keyboard shortcuts (press ? for the list) and the draggable ⬇ Scene button
- `manifest.webmanifest`, `icon.svg`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`: the app icon and Add to Home Screen
- `preview.png`: the card shown when the link is shared
- `missed-words.js`: "Words you keep missing" on the Progress page and its practice round
- `review.js`: the review deck: which missed lines are due (from the progress history), the 🔁 Review button, and review rounds mixing scenes and clips
- `sync.js`: the 🔗 Sync dialog and automatic syncing of progress, stars, scenes, and streak through the grader server
- `sync-merge.js`: how two devices' synced data combine (used by both the app and the server)
- `practice.js`: the line-by-line game: the current card, the thread of finished lines, and the results screen
- `app.js`: sets up scenes, languages, speaking, listening, and reading aloud
