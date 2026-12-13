# Scene Translator

Scene Translator helps you practice a language by translating real dialogue. Pick a scene and two of 29 languages, then translate it one line at a time. Each answer gets a score and a natural way to say it. It's for anyone learning a language who wants practice that feels like an actual conversation instead of a vocabulary list.

![Practicing the café scene: a finished line scored 100%, and the next line being translated](docs/screenshot.webp)

## Try it

Open <https://nirajvs101.github.io/scene-translator/> on a computer or phone. There's nothing to install or sign up for. A short tour shows you around on your first visit.

You can use a built-in scene, describe your own scene and have an AI write it, or import a clip from YouTube. You can type your answers or speak them with 🎤, and hear any line read aloud with 🔊. The 🎤 needs Chrome or Safari, and Safari can't recognize speech in some languages.

## Run it from the code

You need Python 3, which macOS already has. From this folder, run:

```bash
python3 -m http.server 8124
```

Then open <http://localhost:8124>. To run the tests, open <http://localhost:8124/tests.html> while the server is running; the top of the page says how many passed.

[DEVELOPING.md](DEVELOPING.md) covers deploying, the AI grader server, and what each file does.

## Built with

- Plain HTML, CSS, and JavaScript, with no framework or build step
- The browser's own speech recognition and voices, plus [Piper](https://github.com/rhasspy/piper) AI voices when a device has no natural voice
- A [Cloudflare Worker](https://workers.cloudflare.com/) that asks Google's Gemini to grade answers and import clips, and keeps devices in sync
- GitHub Pages for hosting

## How it was made

I built this by directing [Claude Code](https://claude.com/claude-code): I decided what the app should do and checked the results, and Claude wrote the code.

## License

[PolyForm Noncommercial 1.0.0](LICENSE): you can use, change, and share this project for any noncommercial purpose, but not sell it or use it commercially. Third-party parts, such as the Piper voices and Google Fonts, keep their own licenses.
