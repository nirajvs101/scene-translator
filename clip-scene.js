// Scenes from YouTube clips: reads the link and times a learner types, asks
// the grader server (which asks Gemini) for the clip's dialogue in chunks,
// turns those into a scene, and plays one chunk at a time in the video.

// A clip is at most 10 minutes. The grader server watches at most 5 minutes
// at a time (to stay within the free quota), so longer clips are imported in
// parts and joined.
const MAX_CLIP_SECONDS = 600;
const CLIP_PART_SECONDS = 300;
// A clip keeps at most this many chunks (the server keeps 150 per part), so
// a pasted Gemini reply can't make a scene of thousands of lines.
const MAX_CLIP_CHUNKS = 300;
// Gemini watches the clip before answering, which can take a minute or two.
const CLIP_IMPORT_WAIT_MS = 240000;
// A moment of extra video around each chunk, so no word is cut off.
const CLIP_PADDING_SECONDS = 0.4;
// Speeds a learner can pick to hear a clip line more slowly. Clips play at
// normal speed until one is picked, and the choice holds until the page closes.
const CLIP_SPEEDS = [0.5, 0.75, 1];
let clipPlaybackRate = 1;

// The 11-character video ID from any common kind of YouTube link, or null.
function parseYouTubeLink(text) {
  let url;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m|music)\./, "");
  let id = null;
  if (host === "youtu.be") {
    id = url.pathname.slice(1).split("/")[0];
  } else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    id = url.searchParams.get("v") || url.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1] || null;
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

// Seconds from "1:30", "1:02:03", "90", or "1m30s"; NaN if it isn't a time.
function parseClipTime(text) {
  const value = text.trim().toLowerCase();
  if (/^\d+(\.\d+)?$/.test(value)) {
    return Number(value);
  }
  if (/^\d+(:[0-5]?\d){1,2}$/.test(value)) {
    return value.split(":").reduce((total, part) => total * 60 + Number(part), 0);
  }
  const units = value.match(/^(?:(\d+)h)?\s*(?:(\d+)m)?\s*(?:(\d+)s)?$/);
  if (units && value !== "") {
    const [, hours = 0, minutes = 0, seconds = 0] = units;
    return Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
  }
  return NaN;
}

function formatClipTime(seconds) {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

// The request for the grader, or throws an error to show the learner.
function clipImportRequest(linkText, startText, endText, sourceLanguage, targetLanguage) {
  const videoId = parseYouTubeLink(linkText);
  if (!videoId) {
    throw new Error("That doesn't look like a YouTube link. Copy it from the address bar or the Share button.");
  }
  const start = parseClipTime(startText);
  const end = parseClipTime(endText);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    throw new Error("Enter where the scene starts and ends, like 1:00 and 3:00, with the end after the start.");
  }
  if (end - start > MAX_CLIP_SECONDS) {
    throw new Error(`That's ${formatClipTime(end - start)} long. Pick a part of at most 10 minutes.`);
  }
  const source = LANGUAGES[sourceLanguage];
  return {
    task: "import",
    videoId,
    start,
    end,
    sourceLanguage: source.name,
    targetLanguage: LANGUAGES[targetLanguage].name,
    romanizedName: source.altScript ? source.romanizedName || `${source.name} in Latin letters` : "",
  };
}

// Google turns free-tier requests away when it's busy, and its smallest model
// gets through only some of the time, so a busy answer is retried after these
// waits: about 3 minutes of trying in all. The Gemini chat route is offered
// from the first busy answer, so nobody has to wait it out.
const CLIP_BUSY_RETRY_SECONDS = [10, 20, 30, 40];
const SLOW_DOWN_IMPORT_MESSAGE = "Slow down a little! That's a lot of imports in one minute. Try again in a bit.";

function isBusyError(error) {
  return error.message.startsWith("Google's AI is too busy");
}

// Imports the clip, retrying while Google is busy. `onWait(seconds)` is
// called before each wait so the learner knows it's still trying, and once
// `isCancelled()` says so it stops asking.
async function importClipWithRetries(request, onWait = () => {}, isCancelled = () => false) {
  for (const [attempt, seconds] of [...CLIP_BUSY_RETRY_SECONDS, null].entries()) {
    if (isCancelled()) {
      throw new Error("The import was stopped.");
    }
    try {
      // Retries are marked so the server counts them apart from new imports.
      return await importClipFromServer(attempt === 0 ? request : { ...request, retry: true });
    } catch (error) {
      if (!isBusyError(error) || seconds === null) {
        throw error;
      }
      onWait(seconds);
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    }
  }
  throw new Error("unreachable");
}

// The parts the server watches, in order: 5 minutes each, the last one shorter.
function clipParts({ start, end }) {
  const parts = [];
  for (let from = start; from < end; from += CLIP_PART_SECONDS) {
    parts.push({ start: from, end: Math.min(end, from + CLIP_PART_SECONDS) });
  }
  return parts;
}

// Imports a clip of any length up to 10 minutes, one part at a time (each
// with the busy retries), and joins the parts. Each part is told the speaker
// labels found so far, so the same person keeps one name. If a part fails,
// the others are kept and it's listed in failedParts; if every part fails,
// the first part's error is thrown, as for a short clip. Resolves to
// { title, chunks, failedParts, start, end }, where start and end are what
// the parts that worked cover.
async function importLongClip(request, onWait = () => {}, isCancelled = () => false) {
  const parts = clipParts(request);
  const chunks = [];
  const failedParts = [];
  const covered = [];
  let title = "";
  let firstError = null;
  for (const part of parts) {
    const speakers = [...new Set(chunks.map((chunk) => chunk.speaker))].slice(0, MAX_KNOWN_SPEAKERS);
    try {
      const result = await importClipWithRetries(
        { ...request, start: part.start, end: part.end, ...(speakers.length > 0 && { speakers }) },
        onWait,
        isCancelled,
      );
      title = title || result.title;
      chunks.push(...result.chunks);
      covered.push(part);
    } catch (error) {
      if (isCancelled()) {
        throw error;
      }
      firstError = firstError || error;
      failedParts.push(part);
    }
  }
  if (covered.length === 0) {
    throw firstError;
  }
  return { title, chunks, failedParts, start: covered[0].start, end: covered[covered.length - 1].end };
}

// The most speaker labels a part is told about (the server accepts this many).
const MAX_KNOWN_SPEAKERS = 12;

// What to say when a part of a long clip couldn't be imported.
function missingPartsMessage(failedParts) {
  const ranges = failedParts.map((part) => `${formatClipTime(part.start)}–${formatClipTime(part.end)}`).join(" and ");
  return `⚠️ The part from ${ranges} couldn't be imported (Google's AI may have been busy), so this scene has the rest of the clip. Import that part on its own later to practice it too.`;
}

// Asks the grader server to watch the clip once; resolves to its { title,
// chunks } or throws an error to show the learner.
async function importClipFromServer(request) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CLIP_IMPORT_WAIT_MS);
  let response;
  try {
    response = await fetch(aiGraderSettings.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
      signal: controller.signal,
    });
  } catch {
    throw new Error("Couldn't reach the server that watches clips. Check your connection and try again.");
  } finally {
    clearTimeout(timer);
  }
  if (await isRateLimited(response)) {
    const error = new Error(SLOW_DOWN_IMPORT_MESSAGE);
    error.rateLimited = true;
    throw error;
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !Array.isArray(body.chunks)) {
    // The server passes on Google's status: 429 and 5xx mean its AI is busy.
    const busy = /answered (429|5\d\d)/.test(String(body.error));
    throw new Error(
      busy
        ? "Google's AI is too busy to watch the clip right now. Try again in a few minutes."
        : "The clip couldn't be read. It may be private, age-restricted, or not allowed on other sites; try another video.",
    );
  }
  return body;
}

// --- The Gemini chat route ----------------------------------------------
// When the server's free tier is busy, the learner can ask Google's regular
// Gemini chat (gemini.google.com, which runs on Google's consumer capacity)
// and paste its reply back. The chat's times are a little rougher, so these
// scenes get a bigger cushion around each line.

const GEMINI_CHAT_URL = "https://gemini.google.com/app";
const CHAT_CLIP_PADDING_SECONDS = 1;

function clipChatPrompt({ videoId, start, end, sourceLanguage, targetLanguage, romanizedName }) {
  const from = formatClipTime(start);
  const to = formatClipTime(end);
  const romanizedNote = romanizedName
    ? `- "romanized": the same words in ${romanizedName} (${sourceLanguage} in Latin letters), as people commonly type it`
    : `- "romanized": an empty string`;
  return `Watch this YouTube video from ${from} to ${to} (${start} to ${end} seconds): https://www.youtube.com/watch?v=${videoId}

It is a scene in ${sourceLanguage}, for a language-practice app: learners watch one short chunk of dialogue at a time and translate it into ${targetLanguage}.

Listen to the audio and split ALL the dialogue between ${from} and ${to} into chunks, right up to ${to}:
- Each chunk is ONE speaker only. Listen for every change of voice: whenever a different person starts talking, start a new chunk, even for a reply of one or two words ("Oh", "Sir?", "Yes"), which gets its own chunk with "practice": false. Never put two people's words in one chunk; if you're unsure whether the voice changed, split.
- If one person talks for long, split their turn into chunks of at most 3 sentences.
- Skip music, background noise, and anything nobody says.

For each chunk give:
- "speaker": a short label for who is talking, the same label every time for the same person: their name if it is said in the scene, otherwise a short description such as "Waiter" or "Man in grey shirt"
- "start" and "end": when the chunk's speech starts and ends, as the video's own time (minutes:seconds, as YouTube shows it, so between ${from} and ${to}), with one decimal: for example "${formatClipTime(start + 7)}.5". Write them exactly like that, as text; don't convert them to seconds. Be as precise as you can: these times play exactly that chunk, so "start" is when its first word begins and "end" is when its last word ends, before the next person speaks.
- "original": exactly what is said, in ${sourceLanguage}'s own script (words said in another language, such as English, as they are said)
${romanizedNote}
- "translation": a natural ${targetLanguage} translation a learner could be graded against
- "alternatives": up to 3 other natural ${targetLanguage} translations with the same meaning, worded differently, including casual everyday wordings
- "practice": false when there is nothing worth translating: a filler or reply of one or two words such as "okay", "yes", "no", "hmm", a name called out, or a line already spoken in ${targetLanguage}; otherwise true

Reply with only this JSON in a code block:
{"title":"Short English title","chunks":[{"speaker":"...","start":"M:SS.s","end":"M:SS.s","original":"...","romanized":"...","translation":"...","alternatives":["..."],"practice":true}]}`;
}

const NOT_A_CLIP_REPLY = "That doesn't look like Gemini's reply. Copy its whole answer (the part with \"chunks\") and paste it here again.";

// Seconds from a time Gemini wrote: "11:09.5", "1:02:03", or plain seconds.
// Asked for numbers of seconds, Gemini wrote 1 minute 13 seconds as 1.13, so
// it writes times as text and the arithmetic happens here.
function parseTimestamp(value) {
  if (typeof value === "number") {
    return value;
  }
  const text = String(value ?? "").trim();
  const clock = text.match(/^(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/);
  if (clock) {
    const [, hours = 0, minutes, seconds] = clock;
    return Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
  }
  return /^\d+(?:\.\d+)?$/.test(text) ? Number(text) : NaN;
}

// The chat is asked for the video's own times; if every time is earlier than
// the clip and fits within its length, it measured from the clip's start
// instead, so the start is added.
function chatTimesToVideoTimes(times, { start, end }) {
  const fromClipStart =
    start > 0 && times.every((time) => !Number.isFinite(time) || (time <= end - start + 2 && time < start - 2));
  return fromClipStart ? times.map((time) => time + start) : times;
}

// Keeps the chunks that make sense for the chosen part, in order, at most
// MAX_CLIP_CHUNKS, the same way the server cleans its own answer.
function cleanClipChunks(chunks, start, end) {
  const text = (value) => (typeof value === "string" ? value.trim().slice(0, AI_MAX_TEXT_LENGTH) : "");
  const times = chatTimesToVideoTimes(
    chunks.flatMap((chunk) => [parseTimestamp(chunk?.start), parseTimestamp(chunk?.end)]),
    { start, end },
  );
  return chunks
    .map((chunk, index) => ({
      speaker: text(chunk?.speaker).slice(0, 40) || "Speaker",
      start: times[2 * index],
      end: times[2 * index + 1],
      original: text(chunk?.original),
      romanized: text(chunk?.romanized),
      translation: text(chunk?.translation),
      alternatives: (Array.isArray(chunk?.alternatives) ? chunk.alternatives : []).map(text).filter(Boolean).slice(0, 3),
      practice: chunk?.practice !== false,
    }))
    .filter(
      (chunk) =>
        Number.isFinite(chunk.start) &&
        Number.isFinite(chunk.end) &&
        chunk.end > chunk.start &&
        chunk.start >= start - 2 &&
        chunk.end <= end + 2 &&
        chunk.original !== "" &&
        chunk.translation !== "",
    )
    .sort((first, second) => first.start - second.start)
    .slice(0, MAX_CLIP_CHUNKS);
}

// Turns a pasted Gemini reply into { title, chunks }, or throws an error to
// show the learner. Chat replies often wrap the JSON in a sentence or a code block.
function parseClipReply(reply, { start, end }) {
  let parsed;
  try {
    parsed = JSON.parse(reply.slice(reply.indexOf("{"), reply.lastIndexOf("}") + 1));
  } catch {
    throw new Error(NOT_A_CLIP_REPLY);
  }
  if (!parsed || !Array.isArray(parsed.chunks)) {
    throw new Error(NOT_A_CLIP_REPLY);
  }
  const chunks = cleanClipChunks(parsed.chunks, start, end);
  if (chunks.length === 0) {
    throw new Error("Gemini's reply has no lines between the times you chose. Check the times, then ask Gemini again.");
  }
  return { title: typeof parsed.title === "string" ? parsed.title.trim().slice(0, 80) : "", chunks };
}

// A line said in the language it's being translated into ("Two orange juices
// also") needs no translating. Gemini is asked to mark those, and this catches
// the ones it misses: the words said already match the translation. In a
// Malayalam test clip, mostly-English lines matched 0.75 or more and real
// Malayalam lines at most 0.04.
const ALREADY_TRANSLATED_SCORE = 0.7;

function isAlreadyInTargetLanguage(chunk, targetLanguage) {
  const said = chunk.romanized || chunk.original;
  const { byCharacter } = LANGUAGES[targetLanguage];
  return scoreTranslation(said, [chunk.translation], byCharacter, targetLanguage) >= ALREADY_TRANSLATED_SCORE;
}

function isWorthTranslating(chunk, targetLanguage) {
  return chunk.practice !== false && !isAlreadyInTargetLanguage(chunk, targetLanguage);
}

// A chunk short enough to play as the cue just before a line ("Sir?",
// "Oh!") rather than as dialogue of its own, and how close before the line it
// has to be. Longer chunks not worth translating (a sentence already in the
// target language) play only with the whole scene, so a line never starts
// with someone else's unrelated dialogue.
const LEAD_IN_MAX_SECONDS = 2.5;
const LEAD_IN_MAX_GAP_SECONDS = 2;
const LEAD_IN_MAX_CHUNKS = 2;

// Which chunks before chunks[index] lead into it: the run of short chunks
// not worth translating that end right before it. Returns the first one's index.
function leadInStartIndex(chunks, index, targetLanguage) {
  let first = index;
  while (
    first > 0 &&
    index - first < LEAD_IN_MAX_CHUNKS &&
    !isWorthTranslating(chunks[first - 1], targetLanguage) &&
    chunks[first - 1].end - chunks[first - 1].start <= LEAD_IN_MAX_SECONDS &&
    chunks[first].start - chunks[first - 1].end <= LEAD_IN_MAX_GAP_SECONDS
  ) {
    first -= 1;
  }
  return first;
}

// Turns the server's chunks into a scene. Chunks not worth translating
// ("okay", "yes", or already in the target language) aren't lines of their
// own; a short one right before a line plays first as its cue. Each line
// keeps when its own speech starts and ends; `playFrom`, where to start so
// its cue plays first; and `notBefore`/`notAfter`, the ends of the chunks
// around it, so the cushion of extra video never reaches into someone
// else's dialogue. Where Gemini's times overlap, the line gives way.
function clipSceneFromImport(
  { title, chunks },
  { videoId, start, end },
  sourceLanguage,
  targetLanguage,
  { padding = CLIP_PADDING_SECONDS } = {},
) {
  const { altScript } = LANGUAGES[sourceLanguage];
  const speakers = {};
  const speakerKeys = new Map();
  const speakerKeyFor = (name) => {
    if (!speakerKeys.has(name)) {
      const position = speakerKeys.size;
      speakerKeys.set(name, `speaker${position}`);
      speakers[`speaker${position}`] = { name, color: CUSTOM_SPEAKER_COLORS[position % CUSTOM_SPEAKER_COLORS.length] };
    }
    return speakerKeys.get(name);
  };

  const lines = [];
  let watchOnlyCount = 0;
  chunks.forEach((chunk, index) => {
    if (!isWorthTranslating(chunk, targetLanguage)) {
      watchOnlyCount += 1;
      return;
    }
    const firstIndex = leadInStartIndex(chunks, index, targetLanguage);
    const previous = chunks[firstIndex - 1];
    const next = chunks[index + 1];
    const notBefore = previous ? Math.max(start, previous.end) : start;
    const notAfter = next ? Math.min(end, next.start) : end;
    // Gemini's times can overlap a neighbor's; the line keeps at least its own words.
    const lineStart = chunk.start < notBefore && notBefore < chunk.end ? notBefore : chunk.start;
    const lineEnd = chunk.end > notAfter && notAfter > lineStart ? notAfter : chunk.end;
    const translations = [chunk.translation, ...(chunk.alternatives || [])].filter(
      (translation, index, all) => translation && all.indexOf(translation) === index,
    );
    const text = { [sourceLanguage]: [chunk.original], [targetLanguage]: translations };
    if (altScript && chunk.romanized) {
      text[altScript] = [chunk.romanized];
    }
    lines.push({
      speaker: speakerKeyFor(chunk.speaker),
      text,
      start: lineStart,
      end: lineEnd,
      playFrom: firstIndex < index ? chunks[firstIndex].start : lineStart,
      notBefore: Math.min(notBefore, lineStart),
      notAfter: Math.max(notAfter, lineEnd),
    });
  });
  if (lines.length === 0) {
    throw new Error("No dialogue to translate was found in that part of the video. Try a part where people talk more.");
  }
  return {
    id: `clip-${Date.now()}`,
    languages: [sourceLanguage, targetLanguage],
    title: { en: title || "YouTube clip" },
    description: `A YouTube clip, ${formatClipTime(start)}–${formatClipTime(end)}.`,
    keywords: ["video", "youtube", "clip", "custom", "own"],
    speakers,
    video: { id: videoId, start, end, padding },
    lines,
    watchOnlyCount,
  };
}

// --- The video player -------------------------------------------------

const clipVideo = {
  player: null,
  videoId: null,
  readyPromise: null,
  pollTimer: null,
  playback: null,
};

function loadYouTubeApi() {
  if (window.YT && window.YT.Player) {
    return Promise.resolve();
  }
  if (!loadYouTubeApi.promise) {
    loadYouTubeApi.promise = new Promise((resolve, reject) => {
      const previousReady = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        if (typeof previousReady === "function") {
          previousReady();
        }
        resolve();
      };
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      script.onerror = () => reject(new Error("YouTube's player couldn't load."));
      document.head.append(script);
    });
  }
  return loadYouTubeApi.promise;
}

function setClipVideoMessage(text) {
  document.getElementById("clip-video-message").textContent = text;
}

// YouTube's error codes, in words a learner can act on.
function clipVideoErrorMessage(code) {
  if (code === 101 || code === 150) {
    return "This video's owner doesn't allow playing it on other sites, so it can't be practiced here.";
  }
  if (code === 100) {
    return "This video was removed or made private.";
  }
  return "The video couldn't play. Check your connection and try again.";
}

// Shows the video area for a clip scene (or hides it for other scenes) and
// gets the player ready with that video, paused at the clip's start.
function showClipVideo(video) {
  const area = document.getElementById("clip-video");
  area.hidden = !video;
  if (!video) {
    stopClipPlayback();
    return;
  }
  if (clipVideo.videoId === video.id && clipVideo.readyPromise) {
    return;
  }
  clipVideo.videoId = video.id;
  setClipVideoMessage("Loading the video…");
  clipVideo.readyPromise = loadYouTubeApi()
    .then(
      () =>
        new Promise((resolve) => {
          if (clipVideo.player) {
            clipVideo.player.cueVideoById({ videoId: video.id, startSeconds: video.start });
            setClipVideoMessage("");
            resolve(clipVideo.player);
            return;
          }
          new YT.Player("clip-player", {
            videoId: video.id,
            playerVars: { start: Math.floor(video.start), playsinline: 1, rel: 0 },
            events: {
              onReady: (event) => {
                clipVideo.player = event.target;
                setClipVideoMessage("");
                resolve(clipVideo.player);
              },
              onError: (event) => {
                stopClipPlayback();
                setClipVideoMessage(clipVideoErrorMessage(event.data));
              },
            },
          });
        }),
    )
    .catch((error) => {
      setClipVideoMessage(`${error.message} Check your connection and reload the page.`);
      clipVideo.readyPromise = null;
      return null;
    });
}

function stopClipPlayback() {
  if (clipVideo.playback) {
    clipVideo.playback.stop();
  }
  if (clipVideo.player && clipVideo.player.pauseVideo) {
    clipVideo.player.pauseVideo();
  }
}

function isClipPlaying() {
  return clipVideo.playback !== null;
}

// Plays the video from `from` to `to` (seconds), calling onTurn once it
// reaches `turnAt` (where the line to translate starts) and onDone with
// "done" or "stopped" at the end. `padding` is the extra video around it,
// so no word is cut off, kept between `notBefore` and `notAfter` so it
// doesn't run into the dialogue around it. Plays at the speed picked on the
// card (normal until one is picked). Resolves once playback has ended either way.
async function playClipSegment({
  from,
  to,
  turnAt = from,
  padding = CLIP_PADDING_SECONDS,
  notBefore = 0,
  notAfter = Infinity,
  onTurn = () => {},
  onDone = () => {},
}) {
  stopClipPlayback();
  const player = clipVideo.readyPromise && (await clipVideo.readyPromise);
  if (!player) {
    onDone("stopped");
    return "stopped";
  }
  return new Promise((resolve) => {
    let reachedTurn = false;
    const finish = (outcome) => {
      clearInterval(clipVideo.pollTimer);
      clipVideo.playback = null;
      onDone(outcome);
      resolve(outcome);
    };
    clipVideo.playback = { stop: () => finish("stopped") };
    const start = Math.max(0, notBefore, from - padding);
    const stopAt = Math.min(notAfter, to + padding);
    player.setPlaybackRate(clipPlaybackRate);
    player.seekTo(start, true);
    player.playVideo();
    if (turnAt <= from) {
      reachedTurn = true;
      onTurn();
    }
    clipVideo.pollTimer = setInterval(() => {
      const now = player.getCurrentTime();
      if (!reachedTurn && now >= Math.max(start, turnAt - padding)) {
        reachedTurn = true;
        onTurn();
      }
      if (now >= stopAt) {
        player.pauseVideo();
        finish("done");
      }
    }, 50);
  });
}
