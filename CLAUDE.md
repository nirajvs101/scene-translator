# Scene Translator

A language-practice app built around real dialogue. The user works through a scene line by line, translating each speaker's lines between any two of the supported languages, and gets feedback on accuracy from word matching against a reference and from an AI grader. Speaking a line (🎤) and hearing it read aloud (🔊) are supported. Longer term: pick or supply a ~10-minute clip (movie, show, podcast, news) and practice its dialogue.

`PLAN.md` has the current state, what's next, and the history of decisions. Read it at the start of every session.

## Platform and stack

- **Web app**: plain HTML/CSS/JS with no build step. Each feature lives in its own script (`scoring.js`, `speak.js`, `clip-scene.js`, …); `DEVELOPING.md` lists what each file does.
- **AI grader**: a Cloudflare Worker in `grader-worker/` that calls Gemini (free tier). The Gemini key lives only in Cloudflare as the secret `GEMINI_API_KEY`. Never put it in the repo, the site, or a chat. When the grader is unavailable, grading falls back to word matching.
- **Hosting**: this public repo (`nirajvs101/scene-translator`). The project is on `main`; GitHub Pages serves the `gh-pages` branch, which holds only the app files. Publish with `./deploy.sh`. The session logs are kept apart, in the private repo `nirajvs101/scene-translator-ai-logs`.

## Run, test, deploy

See `README.md` and `DEVELOPING.md` for the full steps. In short:

- Run: `python3 -m http.server 8124`, then open <http://localhost:8124>.
- Test: with the server running, open <http://localhost:8124/tests.html>. The top of the page shows how many tests passed. Hard-reload (Cmd+Shift+R) after code changes. Tests never call the real grader.
- Deploy the site: commit, then `./deploy.sh`.
- Deploy the grader: `cd grader-worker && npm install && npm run deploy`.

## Keeping PLAN.md

Claude keeps `PLAN.md` current. Update it whenever something below changes, and always before committing at the end of a session, so a reader who never saw the conversation can follow the project.

- **The app:** what it does, who it is for, and why I want it.
- **Done:** features that work, newest last, one line each.
- **Next:** what I want to build next, in order.
- **Decisions:** each significant choice, with the reason and the alternatives considered. Record my reasoning in my terms.
- **Problems:** bugs or obstacles that took real effort, what caused them, and how they were resolved.

Keep entries short and dated. Don't invent progress or reasons I didn't give; if a reason is unclear, ask.

## How I like to work

- **Style:** Claude writes the code and explains what it's doing and why as it goes.
- When starting a task, briefly summarize the process as you go.
- Stop and explain what was built when I ask.
- When explaining something, include questions that check I understand.
- **Standing correction:** I'll say what done looks like before asking for a change. Use my description as the finish line instead of proposing one.
- When you make a choice I didn't ask for, say so in a sentence so I can overrule it.
- When finishing a feature, check what you can yourself, then give me one quick action to try in the running app. A feature isn't done in `PLAN.md` or a commit message until I've tried it, unless I say to skip it.

## Git

- Commit when something works (it runs, tests pass, I've tried it), then push right away.
- At the end of a session: update `PLAN.md`, commit, push (even if unfinished; say what's unfinished), and confirm `git status` is up to date with `origin`.
- Never force-push, rewrite history, or delete branches. Never commit secrets (`.env`, keys, tokens) or build output.
- Commit messages explain *why*. One logical change per commit.

## Code quality and testing

- Standard formatting, no trailing whitespace, descriptive names, no dead code or `TODO`s that won't get done. Treat warnings as bugs and fix the cause.
- Extract a helper when five or more lines repeat; don't over-abstract.
- Add at least one test for each new feature, and a regression test for each bug fix. Test user-facing behavior, not trivia.
- Run the tests before committing. If something breaks, fix it before adding features.

## Usability and security

- Someone opening the app with no context should know what to do. Handle loading, empty, populated, and error states. Every action gives visible feedback. Text and controls are comfortable to read and tap on a phone.
- No hardcoded secrets. Validate user input. HTTPS only. Don't log personal data.
