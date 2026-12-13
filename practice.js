// Plays a scene one line at a time: the current line is a big card, and
// finished lines stack above it like a chat thread. After the last line
// comes a results screen with stars, the weakest lines, and a full review.

// A line is finished once it reaches this score, or after this many checks.
const GREAT_SCORE = 0.9;
// A correct but word-for-word answer (one a scene marks as literal) is
// capped here, whatever the grader says, and shown a more natural way.
const LITERAL_SCORE = 0.9;
// "My answer means the same" counts a line as great, but not perfect.
const SELF_MARKED_SCORE = 0.9;
const SELF_MARK_LABEL = "✓ My answer means the same";
const MAX_CHECKS = 2;
// Shown when an answer talks to the grader instead of translating; the same
// words as the grader server's (grader-worker/worker.js).
const GRADER_NOTE_FEEDBACK = "Your answer had a message for the grader, so it gets 0. Type only your translation.";
// An answer this close to the original line, and closer to it than to any
// translation, wasn't translated.
const UNTRANSLATED_SCORE = 0.7;
const SLOW_DOWN_CHECK_MESSAGE = "Slow down a little! That's a lot of checks in one minute. Try again in a bit.";
const WEAK_LINES_SHOWN = 3;

// Progress per scene and language pair, like the answers, so switching
// scenes or languages and coming back picks up where you left off.
// results[i] is { status: "trying" | "checked" | "skipped", score, checks },
// hints[i] is how many hints line i has shown, and revealed[i] is whether a
// clip line's words were shown (which counts as a hint).
const runsByPair = {};

function newRun() {
  return { index: 0, results: [], hints: [], revealed: [] };
}

function currentRun() {
  const key = answersKey();
  runsByPair[key] = runsByPair[key] || newRun();
  return runsByPair[key];
}

// Who says a line and the lines just before and after it, in the original
// language ("Waiter: ¿Algo más?"), so the AI grader can tell who or what a
// line means when it leaves that out. A review or weak-lines round takes
// them from the line's own scene, not from the mixed round.
function lineContext(line, index) {
  let source = scene;
  let at = index;
  if (line.reviewOf) {
    source = SCENES.find((option) => option.id === line.reviewOf.sceneId);
    at = line.reviewOf.index;
  } else if (scene.practiceOf && Number.isInteger(line.originalIndex)) {
    source = scene.practiceOf;
    at = line.originalIndex;
  } else if (scene.practiceOf) {
    return null;
  }
  if (!source) {
    return null;
  }
  const named = namedForFromLanguage(source);
  const said = (neighbor) => {
    const text = neighbor && neighbor.text[fromLanguage] && neighbor.text[fromLanguage][0];
    return text ? `${named.speakers[neighbor.speaker].name}: ${text}` : "";
  };
  return {
    speaker: named.speakers[named.lines[at].speaker].name,
    before: said(named.lines[at - 1]),
    after: said(named.lines[at + 1]),
  };
}

// The video a line plays in: its scene's, or, in a review round, which mixes
// lines from several scenes, the one it came from (none for a text scene).
function lineVideo(line) {
  return line.video || scene.video;
}

// Clip scenes, and review rounds, which can mix in clip lines, keep the
// line being translated right under the video, finished ones below.
function isNewestFirst() {
  return Boolean(scene.video || scene.review);
}

function hintsUsedIn(run) {
  return run.hints.reduce((sum, count) => sum + (count || 0), 0) + run.revealed.filter(Boolean).length;
}

function isFinished(result) {
  return Boolean(result) && result.status !== "trying";
}

const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

// Changes the page with a smooth animation where the browser supports it:
// the finished card shrinks into its place in the thread and the next one
// slides in. Resolves true if the browser animated it; otherwise the caller
// slides the new card in with plain CSS.
async function animateChange(update) {
  if (!document.startViewTransition || prefersReducedMotion.matches) {
    update();
    return false;
  }
  await document.startViewTransition(update).finished;
  return true;
}

// Each cheer matches what that score means under the grading rules: a slip
// or two costs about 8 points each, a wrong tense or a bigger part left out
// 15–30, and a wrong meaning puts a line below 50.
const CHEERS = [
  [0.995, "Perfect!"],
  [GREAT_SCORE, "Great!"],
  [0.75, "Almost there!"],
  [0.5, "Getting there."],
  [0.2, "Not quite."],
  [0, "That's way off."],
];

function cheerFor(score) {
  return CHEERS.find(([minimum]) => score >= minimum)[1];
}

// The answers the app may recommend (hints, "One way to say it"): every
// accepted answer except word-for-word ones, with the romanized forms kept at
// the same positions as the native ones.
function recommendedForms(line, language) {
  const { altScript } = LANGUAGES[language];
  const natural = naturalAnswers(line, language);
  const keep = line.text[language].map((form) => natural.includes(form));
  const romanized = altScript && line.text[altScript] ? line.text[altScript].filter((_, index) => keep[index] !== false) : null;
  return { native: natural, romanized: romanized && romanized.length > 0 ? romanized : null };
}

// Whether the answer is one the app recommends, written exactly (capitals,
// punctuation, and accents aside), so it always earns 100%.
function isRecommendedAnswer(answer, line, language) {
  const { byCharacter } = LANGUAGES[language];
  const { native, romanized } = recommendedForms(line, language);
  return scoreTranslation(answer, native, byCharacter, language) === 1 || (romanized !== null && scoreTranslation(answer, romanized) === 1);
}

// Compares an answer with the recommended answers, in the script the learner
// wrote in (for example Manglish instead of Malayalam script).
function compareLine(attempt, line, language) {
  const { byCharacter } = LANGUAGES[language];
  const forms = recommendedForms(line, language);
  const native = compareWithReference(attempt, forms.native, byCharacter, language);
  const romanized = forms.romanized ? compareWithReference(attempt, forms.romanized) : null;
  return { native, romanized, closest: romanized && romanized.score > native.score ? romanized : native };
}

function appendPieces(container, pieces) {
  for (const { text, missed } of pieces) {
    if (missed) {
      const mark = document.createElement("mark");
      mark.className = "missed";
      mark.textContent = text;
      container.appendChild(mark);
    } else {
      container.append(text);
    }
  }
}

// "One way to say it", with the words the answer missed underlined. With no
// answer (a skip), nothing is underlined.
// Shows the accepted answer closest to the attempt. `underline` is off after
// an AI grade, since word-matching underlines could contradict it.
function renderReference(line, attempt, { underline = true } = {}) {
  const reference = document.createElement("span");
  reference.className = "reference";
  reference.dir = "auto";
  if (attempt.trim() === "") {
    reference.textContent = referenceText(line, toLanguage);
    return reference;
  }
  const compared = compareLine(attempt, line, toLanguage);
  const plain = (comparison) =>
    comparison && { ...comparison, pieces: comparison.pieces.map((piece) => ({ ...piece, missed: false })) };
  const native = underline ? compared.native : plain(compared.native);
  const romanized = underline ? compared.romanized : plain(compared.romanized);
  const closest = compared.closest === compared.native ? native : romanized;
  // The two scripts list the same sentences in the same order, so the
  // matching form of the closest sentence is at the same position.
  const forms = recommendedForms(line, toLanguage);
  const nativeForms = forms.native;
  const romanizedForms = romanized ? forms.romanized : [];
  if (closest === native) {
    appendPieces(reference, native.pieces);
    if (romanized) {
      const position = nativeForms.indexOf(native.reference);
      reference.append(` (${romanizedForms[position] || romanizedForms[0]})`);
    }
  } else {
    const position = romanizedForms.indexOf(romanized.reference);
    reference.append(`${nativeForms[position] || nativeForms[0]} (`);
    appendPieces(reference, romanized.pieces);
    reference.append(")");
  }
  return reference;
}

// A hint toward the answer, built from the accepted translation closest to
// what's typed so far (or the first one if nothing is), in both scripts for
// languages with a romanized form.
// The hint is built from an answer that can earn 100%: the one closest to
// what's typed so far, or the first one before anything is typed.
function hintText(line, attempt, level) {
  const { byCharacter } = LANGUAGES[toLanguage];
  const { native: nativeForms, romanized: romanizedForms } = recommendedForms(line, toLanguage);
  const typed = attempt.trim() !== "";
  const closestNative = typed ? compareWithReference(attempt, nativeForms, byCharacter, toLanguage).reference : nativeForms[0];
  const nativeHint = hintFor(closestNative, level, byCharacter);
  if (!romanizedForms) {
    return nativeHint;
  }
  const closestRomanized = typed ? compareWithReference(attempt, romanizedForms).reference : romanizedForms[0];
  return `${nativeHint} (${hintFor(closestRomanized, level)})`;
}

function showHint() {
  const run = currentRun();
  run.hints[run.index] = Math.min((run.hints[run.index] || 0) + 1, HINT_LEVELS);
  refreshCurrentCard({ focus: "answer" });
}

// If the answer matches one of the line's literal answers better than any
// natural one, returns the natural answer closest to it; otherwise null.
function naturalWayFor(line, answer, language) {
  const literal = line.literal && line.literal[language];
  if (!literal) {
    return null;
  }
  const { byCharacter } = LANGUAGES[language];
  const score = (reference) => matchScore(answer, reference, byCharacter, language);
  const natural = line.text[language].filter((reference) => !literal.includes(reference));
  if (natural.length === 0) {
    return null;
  }
  const literalBest = Math.max(...literal.map(score));
  const closestNatural = natural.reduce((best, reference) => (score(reference) > score(best) ? reference : best));
  return literalBest >= GREAT_SCORE && literalBest > score(closestNatural) ? closestNatural : null;
}

// True when the answer already says exactly what "One way to say it" would
// show. Languages with a romanized form always show it: someone who typed
// the romanized form still gets to see the native script.
function matchesShownAnswer(line, answer) {
  if (answer.trim() === "" || LANGUAGES[toLanguage].altScript) {
    return false;
  }
  return compareLine(answer, line, toLanguage).closest.score === 1;
}

// The answer's words split into missed and right, lowercased, from the
// accepted answer it's closest to. Languages compared letter by letter
// (Chinese, Japanese) have no words to list.
function wordsOfAnswer(line, attempt) {
  if (LANGUAGES[toLanguage].byCharacter) {
    return null;
  }
  const words = { missed: [], right: [] };
  for (const piece of compareLine(attempt, line, toLanguage).closest.pieces) {
    const word = piece.text.replace(/[^\p{L}\p{M}\p{N}'’-]/gu, "").toLowerCase();
    if (word !== "") {
      words[piece.missed ? "missed" : "right"].push(word);
    }
  }
  return words;
}

function missedWords(line, attempt) {
  return compareLine(attempt, line, toLanguage)
    .closest.pieces.filter((piece) => piece.missed)
    .map((piece) => piece.text.replace(/[^\p{L}\p{M}\p{N}'’-]/gu, ""))
    .filter((word) => word !== "");
}

function scoreChip(result) {
  const chip = document.createElement("span");
  if (result.status === "skipped") {
    chip.className = "chip skipped";
    chip.textContent = "skipped";
  } else {
    chip.className = `chip ${scoreLabel(result.score)}`;
    chip.textContent = `${Math.round(result.score * 100)}%`;
  }
  return chip;
}

// A finished line, shrunk into the thread: who said what, and how you did.
function renderPastLine(line, index, result, answer) {
  const speaker = scene.speakers[line.speaker];
  const item = document.createElement("li");
  item.className = "past-line";
  item.dataset.lineIndex = String(index);
  item.style.setProperty("--speaker-color", speaker.color);
  item.style.viewTransitionName = `line-${index}`;

  const name = document.createElement("span");
  name.className = "past-speaker";
  name.textContent = speaker.name;
  const original = document.createElement("span");
  original.className = "past-original";
  original.lang = fromLanguage;
  original.dir = "auto";
  original.textContent = lineText(line, fromLanguage).main;
  const mine = document.createElement("span");
  mine.className = "past-answer";
  mine.dir = "auto";
  mine.textContent = result.status === "skipped" || answer.trim() === "" ? "Skipped" : answer;
  mine.append(" ", scoreChip(result));
  item.append(name, " ", original, mine);
  return item;
}

// What the punctuation cost and what to fix: "✏️ Punctuation (−6): end the
// sentence after "morning"; end with "?" instead of ".".
function appendPunctuationNote(container, result) {
  if (!result.punctuation) {
    return;
  }
  const note = document.createElement("span");
  note.className = "punctuation-note";
  const cost = Math.round(PUNCTUATION_MISTAKE_COST * 100 * result.punctuation.length);
  note.textContent = `✏️ Punctuation (−${cost}): ${result.punctuation.join("; ")}. `;
  container.append(note);
}

// The AI's one-sentence reason, or a note that word matching was used
// because the AI couldn't answer in time.
function appendGradeNote(container, result) {
  if (result.literal) {
    container.append("Correct, but word-for-word. ");
  } else if (result.aiFeedback) {
    const note = document.createElement("span");
    note.className = "ai-feedback";
    note.textContent = `🤖 ${result.aiFeedback} `;
    container.append(note);
  } else if (result.aiUnavailable) {
    const note = document.createElement("span");
    note.className = "ai-feedback";
    note.textContent =
      result.status === "trying"
        ? "🤖 The AI was busy, so this was scored by matching words, which misses rewordings. Press Check again to ask the AI. "
        : "🤖 The AI was busy, so this was scored by matching words, which misses rewordings. ";
    container.append(note);
  }
  appendPunctuationNote(container, result);
}

function actionButton(text, onClick, { primary = false, id = "" } = {}) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = text;
  if (primary) {
    button.className = "primary";
  }
  if (id) {
    button.id = id;
  }
  button.addEventListener("click", onClick);
  return button;
}

// The line being translated: the original, an answer box, and feedback
// that changes as you check, retry, skip, and move on.
function renderCurrentCard(line, index, run) {
  const speaker = scene.speakers[line.speaker];
  const targetName = languageName(toLanguage);
  const answers = currentAnswers();
  const result = run.results[index];
  const finished = isFinished(result);
  const isLastLine = index === scene.lines.length - 1;

  const item = document.createElement("li");
  item.className = "line current-card";
  item.dataset.lineIndex = String(index);
  item.style.setProperty("--speaker-color", speaker.color);
  item.style.viewTransitionName = `line-${index}`;

  const name = document.createElement("div");
  name.className = "speaker-name";
  name.textContent = speaker.name;

  const status = document.createElement("div");
  status.className = "mic-status";
  status.setAttribute("aria-live", "polite");

  const input = document.createElement("textarea");
  input.rows = 2;
  input.lang = toLanguage;
  input.dir = "auto";
  input.placeholder = `${speaker.name}'s line in ${targetName}…`;
  input.setAttribute("aria-label", `Your ${targetName} translation of ${speaker.name}, line ${index + 1}`);
  input.value = answers[index] || "";
  input.readOnly = finished;
  input.addEventListener("input", () => {
    answers[index] = input.value;
  });

  const micButton = document.createElement("button");
  micButton.type = "button";
  micButton.className = "mic";
  micButton.textContent = "🎤";
  micButton.disabled = finished;
  micButton.setAttribute("aria-pressed", "false");
  micButton.setAttribute("aria-label", `Speak ${speaker.name}'s line in ${targetName}`);
  micButton.title = `Speak your translation in ${targetName}`;
  micButton.addEventListener("click", () => {
    if (micButton.classList.contains("listening")) {
      activeListening.stop();
    } else {
      status.textContent = "";
      // A browser can pair a cached old punctuation.js with this file, so
      // the newer function is checked for before it's used.
      const punctuate = (spoken, language) =>
        (typeof punctuateLikeAnswer === "function" && punctuateLikeAnswer(spoken, line.text[language] || [], language)) ||
        punctuateSpeech(spoken, language);
      startListening(
        input,
        micButton,
        status,
        () => {
          answers[index] = input.value;
          spokenAnswers()[index] = input.value;
        },
        punctuate,
      );
    }
  });

  const speakAnswer = createSpeakButton(`Hear your ${targetName} translation`, () => input.value, toLanguage, status);
  const answerRow = document.createElement("div");
  answerRow.className = "answer-row";
  answerRow.append(input, speakAnswer, micButton);

  const feedback = document.createElement("div");
  feedback.className = "result";
  feedback.setAttribute("aria-live", "polite");

  const actions = document.createElement("div");
  actions.className = "card-actions";

  const hintsShown = run.hints[index] || 0;
  const hint = document.createElement("p");
  hint.className = "hint";
  hint.dir = "auto";
  hint.setAttribute("aria-live", "polite");
  hint.hidden = finished || hintsShown === 0;
  if (!hint.hidden) {
    const label = document.createElement("strong");
    label.textContent = `💡 Hint ${hintsShown} of ${HINT_LEVELS}: `;
    hint.append(label, hintText(line, input.value, hintsShown));
  }
  const hintButton = () => {
    const button = actionButton("💡 Hint", showHint, { id: "hint-button" });
    button.title = hintsShown === 0 ? "Show the shape of the answer" : "Fill in more of the answer";
    return button;
  };

  if (!result) {
    actions.append(
      actionButton("Check", () => checkCurrentLine(input, status), { primary: true, id: "check-button" }),
      actionButton("Skip", skipCurrentLine, { id: "skip-button" }),
    );
    if (hintsShown < HINT_LEVELS) {
      actions.append(hintButton());
    }
  } else if (result.status === "trying") {
    feedback.classList.add(scoreLabel(result.score));
    const score = document.createElement("strong");
    score.textContent = `${Math.round(result.score * 100)}% match`;
    feedback.append(score, ` · ${cheerFor(result.score)} `);
    appendGradeNote(feedback, result);
    feedback.append("Change your answer and check once more, or see the answer.");
    actions.append(
      actionButton("Check again", () => checkCurrentLine(input, status), { primary: true, id: "check-button" }),
      actionButton("Show answer", () => finishCurrentLine("checked")),
    );
    if (hintsShown < HINT_LEVELS) {
      actions.append(hintButton());
    }
    if (canMarkAsSame(result)) {
      actions.append(actionButton(SELF_MARK_LABEL, markAsMeaningTheSame, { id: "self-mark-button" }));
    }
  } else {
    const speakReference = createSpeakButton(
      `Hear one way to say it in ${targetName}`,
      () => lineText(line, toLanguage).main,
      toLanguage,
      status,
    );
    if (result.status === "skipped") {
      feedback.classList.add("skipped");
      feedback.append("Skipped. One way to say it: ", renderReference(line, ""), " ", speakReference);
    } else if (result.selfMarked) {
      feedback.classList.add("good");
      const score = document.createElement("strong");
      score.textContent = `${Math.round(result.score * 100)}% match`;
      feedback.append(score, " · You marked your answer as meaning the same. One way to say it: ", renderReference(line, ""), " ", speakReference);
    } else {
      feedback.classList.add(scoreLabel(result.score));
      const score = document.createElement("strong");
      score.textContent = `${Math.round(result.score * 100)}% match`;
      feedback.append(score, ` · ${cheerFor(result.score)} `);
      appendGradeNote(feedback, result);
      if (result.naturalWay) {
        const speakNatural = createSpeakButton(`Hear a more natural way in ${targetName}`, () => result.naturalWay, toLanguage, status);
        const natural = document.createElement("span");
        natural.className = "reference";
        natural.dir = "auto";
        natural.textContent = result.naturalWay;
        feedback.append("A more natural way to say it: ", natural, " ", speakNatural);
      } else if (result.punctuation || !matchesShownAnswer(line, input.value)) {
        // Underlines come from word matching, so they'd contradict an AI
        // grade (underlining "coffee with milk" after "a latte" got 100).
        const underline = result.gradedBy !== "ai";
        feedback.append("One way to say it: ", renderReference(line, input.value, { underline }), " ", speakReference);
      }
      if (result.score >= GREAT_SCORE) {
        item.classList.add("celebrate");
      }
    }
    actions.append(actionButton(isLastLine ? "See results →" : "Next line →", goToNextLine, { primary: true, id: "next-button" }));
    if (result.status === "checked" && !result.selfMarked && canMarkAsSame(result) && result.score < GREAT_SCORE) {
      actions.append(actionButton(SELF_MARK_LABEL, markAsMeaningTheSame, { id: "self-mark-button" }));
    }
  }

  // Enter checks or moves on; Shift+Enter still starts a new line in the box.
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      actions.querySelector(".primary").click();
    }
  });

  const original = lineVideo(line) ? renderClipControls(line, index, run) : renderOriginal(line, status);
  item.append(name, original, answerRow, hint, status, feedback, actions);
  return item;
}

function setClipCue(text) {
  const cue = currentCard() && currentCard().querySelector(".clip-cue");
  if (cue) {
    cue.textContent = text;
  }
}

// Plays a clip line in the video. With the lead-in, the short lines before it
// ("okay", "yes") play first, and the cue says when the line to translate starts.
function playClipLine(line, { withLeadIn }) {
  const from = withLeadIn ? line.playFrom : line.start;
  const speakerName = scene.speakers[line.speaker].name;
  setClipCue(from < line.start ? "👂 Listen…" : "");
  playClipSegment({
    from,
    to: line.end,
    turnAt: line.start,
    // Clips imported through the Gemini chat have rougher times, so a bigger cushion.
    padding: lineVideo(line).padding ?? CLIP_PADDING_SECONDS,
    // Scenes saved before these limits existed play with the full cushion.
    notBefore: line.notBefore,
    notAfter: line.notAfter,
    onTurn: () => setClipCue(`🎯 ${speakerName}: translate this line`),
    onDone: (outcome) => setClipCue(outcome === "done" ? `↻ Replay to hear ${speakerName} again.` : ""),
  });
}

function renderClipOriginal(line) {
  const { main, alt } = lineText(line, fromLanguage);
  const texts = document.createElement("div");
  texts.className = "original-text";
  const mainText = document.createElement("p");
  mainText.lang = fromLanguage;
  mainText.dir = "auto";
  mainText.textContent = main;
  texts.append(mainText);
  if (alt) {
    const romanized = document.createElement("p");
    romanized.className = "romanized";
    romanized.textContent = alt;
    texts.append(romanized);
  }
  return texts;
}

// A clip line is heard, not read: ↻ replays it, and its words show only when
// asked for (which counts as a hint) or once the line is finished.
function renderClipControls(line, index, run) {
  const box = document.createElement("div");
  box.className = "original clip-controls";
  const buttons = document.createElement("div");
  buttons.className = "clip-buttons";
  const replay = actionButton("↻ Replay", () => playClipLine(line, { withLeadIn: false }));
  replay.title = `Hear ${scene.speakers[line.speaker].name}'s line again`;
  buttons.append(replay);
  if (line.playFrom < line.start) {
    const withBefore = actionButton("⏮ With what came before", () => playClipLine(line, { withLeadIn: true }));
    withBefore.title = "Also play the short lines just before it";
    buttons.append(withBefore);
  }
  const cue = document.createElement("p");
  cue.className = "clip-cue";
  cue.setAttribute("aria-live", "polite");
  box.append(buttons, renderClipSpeeds(line), cue);

  if (run.revealed[index] || isFinished(run.results[index])) {
    box.append(renderClipOriginal(line));
  } else {
    const show = actionButton("👁 Show what they said", () => {
      run.revealed[index] = true;
      refreshCurrentCard({ focus: "answer" });
    });
    show.classList.add("clip-show");
    show.title = "Shows the words; counts as a hint toward your stars";
    buttons.append(show);
  }
  return box;
}

// Speed choices for hearing a clip line more slowly: picking one replays
// the line at that speed, and it stays picked for the next lines.
function renderClipSpeeds(line) {
  const group = document.createElement("div");
  group.className = "clip-speeds";
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", "Playback speed");
  const label = document.createElement("span");
  label.className = "clip-speeds-label";
  label.textContent = "🐢 Speed";
  // The buttons stay together; on a narrow screen only the label moves up.
  const choices = document.createElement("span");
  choices.className = "clip-speed-choices";
  group.append(label, choices);
  for (const rate of CLIP_SPEEDS) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "clip-speed";
    button.textContent = `${rate}×`;
    button.setAttribute("aria-pressed", String(rate === clipPlaybackRate));
    button.title = rate === 1 ? "Normal speed" : `Play at ${rate}× speed`;
    button.addEventListener("click", () => {
      clipPlaybackRate = rate;
      for (const other of group.querySelectorAll(".clip-speed")) {
        other.setAttribute("aria-pressed", String(other === button));
      }
      playClipLine(line, { withLeadIn: false });
    });
    choices.append(button);
  }
  return group;
}

function renderProgress(run) {
  const total = scene.lines.length;
  const done = run.results.filter(isFinished).length;
  const label = document.getElementById("progress-label");
  label.textContent = run.index >= total ? `All ${total} lines done` : `Line ${run.index + 1} of ${total}`;
  document.getElementById("progress-fill").style.width = `${(done / total) * 100}%`;
  document.getElementById("progress-bar").setAttribute("aria-valuenow", String(done));
  document.getElementById("progress-bar").setAttribute("aria-valuemax", String(total));
}

// Draws the thread, or the results once every line is done.
function renderDialogue() {
  stopListening();
  stopScenePlayback();
  stopSpeaking();
  stopClipPlayback();
  const run = currentRun();
  const answers = currentAnswers();
  const list = document.getElementById("dialogue");
  list.replaceChildren();
  renderProgress(run);

  const lastShown = Math.min(run.index, scene.lines.length);
  const pastLines = [];
  for (let index = 0; index < lastShown; index++) {
    pastLines.push(renderPastLine(scene.lines[index], index, run.results[index], answers[index] || ""));
  }
  const allDone = run.index >= scene.lines.length;
  const current = allDone ? [] : [renderCurrentCard(scene.lines[run.index], run.index, run)];
  // A clip's line is heard in its video, so the line being translated sits
  // right under the video with finished ones below it, newest first, and the
  // video never scrolls away. Other scenes read top to bottom like a chat.
  if (isNewestFirst()) {
    list.append(...current, ...pastLines.reverse());
  } else {
    list.append(...pastLines, ...current);
  }
  list.classList.toggle("newest-first", isNewestFirst());
  // A review round shows the video of the line being translated, if it has one.
  if (scene.review) {
    showClipVideo(allDone ? null : scene.lines[run.index].video);
  }
  document.getElementById("results").hidden = !allDone;
  document.getElementById("skip-all-button").hidden = allDone;
  closeSkipAllConfirm();
  if (allDone) {
    renderResults(run);
  }
  saveProgressIfAvailable();
}

// Keeps the Progress page's history up to date (progress.js). A browser
// still holding an older cached copy without it just skips this.
function saveProgressIfAvailable() {
  if (typeof recordRunProgress === "function") {
    recordRunProgress();
  }
}

function currentCard() {
  return document.querySelector("#dialogue .current-card");
}

// Redraws just the current card after a check, keeping your place on the page.
function refreshCurrentCard({ focus }) {
  const run = currentRun();
  const fresh = renderCurrentCard(scene.lines[run.index], run.index, run);
  currentCard().replaceWith(fresh);
  saveProgressIfAvailable();
  if (focus === "answer") {
    const input = fresh.querySelector("textarea");
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  } else {
    fresh.querySelector(".card-actions .primary").focus({ preventScroll: true });
  }
}

let gradingInProgress = false;

// While the AI grades, the card says so and its buttons wait.
function showCheckingState() {
  const card = currentCard();
  for (const button of card.querySelectorAll(".card-actions button, .mic")) {
    button.disabled = true;
  }
  card.querySelector("textarea").readOnly = true;
  const feedback = card.querySelector(".result");
  feedback.className = "result checking";
  feedback.textContent = "🤖 Checking with AI…";
}

// Grades the answer with the AI grader when it's set up, falling back to
// word matching if it can't answer in time; otherwise by word matching.
async function checkCurrentLine(input, status) {
  const run = currentRun();
  const index = run.index;
  if (input.value.trim() === "") {
    status.textContent = "Type or speak your translation first, or press Skip.";
    input.focus();
    return;
  }
  if (gradingInProgress) {
    return;
  }
  stopListening();
  const line = scene.lines[index];
  const answer = input.value.trim();
  let score = scoreLine(answer, line, toLanguage);
  let grading = { gradedBy: "words" };
  const sourceScore = scoreLine(answer, line, fromLanguage);
  const untranslated = sourceScore >= UNTRANSLATED_SCORE && sourceScore > score;
  const graderNote = !untranslated && isMessageToGrader(answer, Object.values(line.text).flat());
  // A recommended answer (from a hint or "One way to say it") always earns
  // 100%, so the AI isn't asked and can't nitpick it.
  const recommended = !graderNote && !untranslated && isRecommendedAnswer(answer, line, toLanguage);
  if (untranslated) {
    score = 0;
    grading = {
      gradedBy: "words",
      untranslated: true,
      aiFeedback: `That's still in ${languageName(fromLanguage)}. Try translating it into ${languageName(toLanguage)}.`,
    };
  } else if (graderNote) {
    score = 0;
    grading = { gradedBy: "words", graderNote: true, aiFeedback: GRADER_NOTE_FEEDBACK };
  } else if (recommended) {
    score = 1;
  }
  const request =
    !graderNote && !untranslated && !recommended && aiGradingAvailable()
      ? gradeRequestFor(line, answer, fromLanguage, toLanguage, lineContext(line, index))
      : null;
  if (request) {
    gradingInProgress = true;
    showCheckingState();
    const grade = await gradeWithAi(request);
    gradingInProgress = false;
    // Ignore a grade that arrives after the learner moved on (Start over,
    // Skip to results, or another scene).
    const card = currentCard();
    if (currentRun() !== run || run.index !== index || !card || card.dataset.lineIndex !== String(index)) {
      return;
    }
    // Too many checks this minute: nothing is graded, and the card goes back
    // to how it was so the learner can check again in a bit.
    if (grade?.rateLimited) {
      refreshCurrentCard({ focus: "answer" });
      showSlowDownNotice(SLOW_DOWN_CHECK_MESSAGE);
      return;
    }
    if (grade) {
      score = grade.score;
      grading = { gradedBy: "ai", aiFeedback: grade.feedback, ...(grade.graderNote && { graderNote: true }) };
    } else {
      grading = { gradedBy: "words", aiUnavailable: true };
    }
  }
  const naturalWay = grading.graderNote ? null : naturalWayFor(line, answer, toLanguage);
  if (naturalWay) {
    grading.naturalWay = naturalWay;
    if (score > LITERAL_SCORE) {
      // The AI may have called it "completely natural"; the scene knows better.
      score = LITERAL_SCORE;
      grading = { gradedBy: grading.gradedBy, naturalWay, literal: true };
    }
  }
  const wasSpoken = spokenAnswers()[index] === input.value;
  if (!wasSpoken && score > 0 && !grading.graderNote && !grading.untranslated) {
    const mistakes = punctuationMistakes(answer, line.text[toLanguage], toLanguage);
    if (mistakes.length > 0) {
      score = Math.max(0, score - PUNCTUATION_MISTAKE_COST * mistakes.length);
      grading.punctuation = mistakes.map(describePunctuationMistake);
    }
  }
  // A check the AI couldn't grade doesn't count, so a busy moment never
  // locks in a word-matching score that misses a good rewording; nor does
  // an untranslated answer, which isn't an attempt.
  const previousChecks = run.results[index] ? run.results[index].checks : 0;
  const checks = grading.aiUnavailable || grading.untranslated ? previousChecks : previousChecks + 1;
  const done = score >= GREAT_SCORE || checks >= MAX_CHECKS;
  // Which words of the accepted answer were missed and which were right,
  // for "Words you keep missing" on the Progress page (missed-words.js).
  const words = grading.graderNote || grading.untranslated ? null : wordsOfAnswer(line, answer);
  run.results[index] = { status: done ? "checked" : "trying", score, checks, ...grading, ...(words && { words }) };
  refreshCurrentCard({ focus: done ? "next" : "answer" });
  if (score >= GREAT_SCORE) {
    celebrateLine(currentCard());
  }
}

function finishCurrentLine(status) {
  const run = currentRun();
  const previous = run.results[run.index];
  // Keeps what the last check found (such as the AI's feedback); a skip
  // starts fresh.
  run.results[run.index] =
    status === "skipped"
      ? { status, score: 0, checks: previous ? previous.checks : 0 }
      : { ...previous, status };
  refreshCurrentCard({ focus: "next" });
}

// What the microphone wrote in each line's box. An answer still exactly as
// spoken isn't graded on punctuation, which the app wrote, not the learner;
// once edited, it's graded like a typed one. Kept with the scene's answers,
// so starting over clears both.
function spokenAnswers() {
  const answers = currentAnswers();
  answers.spoken = answers.spoken || [];
  return answers.spoken;
}

// Each punctuation mistake in a typed answer costs this much: a missing
// sentence break, a wrong or missing end mark, or a missing required comma.
const PUNCTUATION_MISTAKE_COST = 0.03;

// A grader note or an untranslated line got 0 for not translating, so it
// can't be marked as meaning the same.
function canMarkAsSame(result) {
  return !result.graderNote && !result.untranslated;
}

// The scoring only compares words, so it can't know that "a latte" means
// "a coffee with milk". This lets the learner say so, on the honor system.
function markAsMeaningTheSame() {
  const run = currentRun();
  const previous = run.results[run.index];
  run.results[run.index] = { status: "checked", score: SELF_MARKED_SCORE, checks: previous.checks, selfMarked: true };
  refreshCurrentCard({ focus: "next" });
  celebrateLine(currentCard());
}

function skipCurrentLine() {
  stopListening();
  finishCurrentLine("skipped");
}

async function goToNextLine() {
  stopListening();
  stopSpeaking();
  const run = currentRun();
  const animated = await animateChange(() => {
    run.index += 1;
    renderDialogue();
  });
  const next = currentCard();
  if (next) {
    if (!animated && !prefersReducedMotion.matches) {
      next.classList.add("entering");
    }
    const behavior = prefersReducedMotion.matches ? "auto" : "smooth";
    // In a clip, keep the video in view: the new card is right under it.
    const hasVideo = Boolean(lineVideo(scene.lines[currentRun().index]));
    const showFrom = hasVideo ? document.getElementById("clip-video") : next;
    showFrom.scrollIntoView({ behavior, block: hasVideo ? "start" : "nearest" });
    next.querySelector("textarea").focus({ preventScroll: true });
    playCurrentClipLine();
  } else {
    document.getElementById("results").scrollIntoView({ behavior: "smooth", block: "start" });
    countTodayIfPracticed();
    celebrateResultsIfEarned();
  }
}

// A clip line plays its moment of the video when its card appears (with the
// short lines before it), since it's heard, not read; a text line is only
// read aloud when its 🔊 is pressed. Browsers only allow sound once the
// person has clicked something on the page, so before that this does nothing.
function playCurrentClipLine() {
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) {
    return;
  }
  const run = currentRun();
  const currentLine = scene.lines[run.index];
  if (currentLine && lineVideo(currentLine) && !isFinished(run.results[run.index])) {
    playClipLine(currentLine, { withLeadIn: true });
  }
}

function askToSkipAll() {
  const run = currentRun();
  const remaining = scene.lines.length - run.results.filter(isFinished).length;
  document.getElementById("skip-all-message").textContent =
    `Skip the remaining ${remaining} ${remaining === 1 ? "line" : "lines"} and see your results? Skipped lines count as 0%.`;
  document.getElementById("skip-all-confirm").hidden = false;
  document.getElementById("skip-all-no").focus();
}

function closeSkipAllConfirm() {
  document.getElementById("skip-all-confirm").hidden = true;
}

// Finishes the scene now: unfinished lines count as skipped, except a line
// you've already checked once, which keeps that score.
async function skipToResults() {
  closeSkipAllConfirm();
  stopListening();
  stopSpeaking();
  const run = currentRun();
  for (let index = run.index; index < scene.lines.length; index++) {
    const result = run.results[index];
    if (!isFinished(result)) {
      run.results[index] = result ? { ...result, status: "checked" } : { status: "skipped", score: 0, checks: 0 };
    }
  }
  await animateChange(() => {
    run.index = scene.lines.length;
    renderDialogue();
  });
  document.getElementById("results").scrollIntoView({ behavior: "smooth", block: "start" });
  countTodayIfPracticed();
  celebrateResultsIfEarned();
}

function resetRun() {
  answersByPair[answersKey()] = [];
  runsByPair[answersKey()] = newRun();
  animateChange(renderDialogue).then(playCurrentClipLine);
}

function renderStars(count) {
  const stars = document.getElementById("result-stars");
  stars.replaceChildren();
  stars.setAttribute("aria-label", `${count} out of 5 stars`);
  for (let star = 1; star <= 5; star++) {
    const symbol = document.createElement("span");
    symbol.className = star <= count ? "star earned" : "star";
    symbol.style.setProperty("--star-delay", `${star * 90}ms`);
    symbol.textContent = "★";
    symbol.setAttribute("aria-hidden", "true");
    stars.appendChild(symbol);
  }
}

function renderWeakLines(run) {
  const answers = currentAnswers();
  const list = document.getElementById("weak-lines");
  list.replaceChildren();
  const weakest = scene.lines
    .map((line, index) => ({ line, index, result: run.results[index] }))
    .filter(({ result }) => result.score < GREAT_SCORE)
    .sort((first, second) => first.result.score - second.result.score)
    .slice(0, WEAK_LINES_SHOWN);
  document.getElementById("weak-section").hidden = weakest.length === 0;
  for (const { line, index, result } of weakest) {
    const item = document.createElement("li");
    const original = document.createElement("p");
    const name = document.createElement("strong");
    name.textContent = `${scene.speakers[line.speaker].name}: `;
    original.append(name, lineText(line, fromLanguage).main);
    original.dir = "auto";
    const detail = document.createElement("p");
    detail.className = "weak-detail";
    const answer = answers[index] || "";
    if (result.status === "skipped") {
      detail.append("Skipped · One way to say it: ", referenceText(line, toLanguage));
    } else if (result.aiFeedback) {
      detail.append(`🤖 ${result.aiFeedback} One way to say it: `, referenceText(line, toLanguage));
    } else {
      const words = missedWords(line, answer);
      detail.append(words.length > 0 ? "Missed: " : `${Math.round(result.score * 100)}% · One way to say it: `);
      if (words.length > 0) {
        for (const word of words) {
          const chip = document.createElement("span");
          chip.className = "missed-word";
          chip.textContent = word;
          detail.append(chip, " ");
        }
      } else {
        detail.append(referenceText(line, toLanguage));
      }
    }
    item.append(original, detail);
    list.appendChild(item);
  }
}

function renderReview(run) {
  const answers = currentAnswers();
  const list = document.getElementById("review-lines");
  list.replaceChildren();
  const status = document.getElementById("review-status");
  scene.lines.forEach((line, index) => {
    const result = run.results[index];
    const answer = answers[index] || "";
    const item = document.createElement("li");
    item.style.setProperty("--speaker-color", scene.speakers[line.speaker].color);
    const original = document.createElement("p");
    const name = document.createElement("strong");
    name.textContent = `${scene.speakers[line.speaker].name}: `;
    original.dir = "auto";
    original.append(name, lineText(line, fromLanguage).main);
    const mine = document.createElement("p");
    mine.dir = "auto";
    mine.append(`You: ${result.status === "skipped" ? "Skipped" : answer} `, scoreChip(result));
    if (result.selfMarked) {
      mine.append(" (you marked it as meaning the same)");
    } else if (result.aiFeedback) {
      mine.append(` 🤖 ${result.aiFeedback}`);
    }
    const reference = document.createElement("p");
    const attempt = result.status === "skipped" ? "" : answer;
    if (result.naturalWay) {
      reference.append(`A more natural way to say it: ${result.naturalWay} `);
    } else {
      reference.append("One way to say it: ", renderReference(line, attempt, { underline: result.gradedBy !== "ai" }), " ");
    }
    reference.appendChild(
      createSpeakButton(`Hear one way to say it in ${languageName(toLanguage)}`, () => lineText(line, toLanguage).main, toLanguage, status),
    );
    item.append(original, mine, reference);
    list.appendChild(item);
  });
  document.getElementById("review-summary").textContent = `Review all ${scene.lines.length} lines`;
}

const BEST_STARS_KEY = "scene-translator-best-stars";

// Best stars per scene and language pair, kept in this browser.
function loadBestStars() {
  try {
    const saved = JSON.parse(localStorage.getItem(BEST_STARS_KEY));
    return saved && typeof saved === "object" ? saved : {};
  } catch {
    return {};
  }
}

function bestStarsFor(sceneId, from, to) {
  const stars = loadBestStars()[`${sceneId}:${from}-${to}`];
  return Number.isInteger(stars) && stars >= 1 && stars <= 5 ? stars : 0;
}

function saveBestStars(stars) {
  const best = loadBestStars();
  best[answersKey()] = stars;
  try {
    localStorage.setItem(BEST_STARS_KEY, JSON.stringify(best));
  } catch {
    // The stars still show until the page closes.
  }
  // Sends it to synced devices (sync.js); an older cached page without it skips this.
  if (typeof scheduleSync === "function") {
    scheduleSync();
  }
}

function starText(count) {
  return "★".repeat(count) + "☆".repeat(5 - count);
}

// Saves a finished run's stars if they beat the best, once per run, and
// says how they compare.
function renderBestStars(run, stars) {
  if (run.bestBefore === undefined) {
    run.bestBefore = bestStarsFor(scene.id, fromLanguage, toLanguage);
    if (stars > run.bestBefore) {
      saveBestStars(stars);
    }
  }
  const note = document.getElementById("result-best");
  if (run.bestBefore === 0) {
    note.textContent = "⭐ Saved: you'll see these stars under the scene's button.";
  } else if (stars > run.bestBefore) {
    note.textContent = `🎉 New best! Up from ${starText(run.bestBefore)}`;
  } else {
    note.textContent = `Your best here: ${starText(run.bestBefore)}`;
  }
  updateSceneStars();
}

// 5 stars or beating your best earns a headline and a big celebration,
// once per run (not again when you come back to these results).
function renderCelebration(run, stars) {
  const fiveStars = stars === 5;
  const newBest = run.bestBefore > 0 && stars > run.bestBefore;
  const headline = document.getElementById("result-celebration");
  headline.hidden = !fiveStars && !newBest;
  if (fiveStars && newBest) {
    headline.textContent = "🎉 5 stars, a new best!";
  } else {
    headline.textContent = fiveStars ? "🎉 5 stars!" : "🎉 New best!";
  }
  if (!headline.hidden && run.celebrated === undefined) {
    run.celebrated = false;
  }
}

// A finished scene counts toward the daily streak if at least one line was
// actually checked; skipping every line doesn't count.
function countTodayIfPracticed() {
  if (currentRun().results.some((result) => result && result.status === "checked")) {
    recordPractice();
  }
}

// Called once the results are on screen, so the confetti comes from them.
function celebrateResultsIfEarned() {
  const run = currentRun();
  if (run.celebrated === false) {
    run.celebrated = true;
    setTimeout(() => celebrateScene(document.querySelector(".results-hero")), 350);
  }
}

// --- Practicing weak lines ----------------------------------------------

// A line is weak below this score; skipped lines count as 0%.
const WEAK_LINE_SCORE = 0.75;

function weakLineIndexes(run) {
  return run.results.flatMap((result, index) => (result && result.score < WEAK_LINE_SCORE ? [index] : []));
}

// A practice round is a scene of its own: copies of the weak lines, each
// remembering its score before, so its results can show before → after. A
// fresh id keeps its answers and progress apart, and its stars are never
// saved, so the whole scene's stars still mean a full run.
function weakLinesScene(fromScene, run) {
  const whole = fromScene.practiceOf || fromScene;
  const indexes = weakLineIndexes(run);
  const count = indexes.length;
  return {
    ...fromScene,
    id: `${whole.id}:weak-lines:${Date.now()}`,
    title: Object.fromEntries(Object.entries(whole.title).map(([code, title]) => [code, `${title} · weak lines`])),
    description: `Practicing the ${count} ${count === 1 ? "line" : "lines"} you scored under 75%. The whole scene's stars stay as they were.`,
    lines: indexes.map((index) => ({
      ...fromScene.lines[index],
      scoreBefore: run.results[index].score,
      // Where it sits in the whole scene, for the grader's context (lineContext).
      originalIndex: fromScene.practiceOf ? fromScene.lines[index].originalIndex : index,
    })),
    practiceOf: whole,
  };
}

function practiceWeakLines() {
  scene = weakLinesScene(scene, currentRun());
  showScene();
  document.querySelector(".practice").scrollIntoView({ behavior: prefersReducedMotion.matches ? "auto" : "smooth", block: "start" });
}

function backToWholeScene() {
  scene = scene.practiceOf;
  showScene();
}

const percent = (score) => `${Math.round(score * 100)}%`;

// A practice round's result: how many lines are now 75%+, and each line's
// score before and after, instead of stars.
function renderPracticeResult(run) {
  const total = scene.lines.length;
  const nowGood = run.results.filter((result) => result.score >= WEAK_LINE_SCORE).length;
  document.getElementById("result-average").textContent =
    nowGood === total
      ? `🎉 All ${total} ${total === 1 ? "line is" : "lines are"} now 75%+!`
      : `${nowGood} of ${total} ${total === 1 ? "line is" : "lines are"} now 75%+`;
  const list = document.getElementById("practice-lines");
  list.replaceChildren();
  scene.lines.forEach((line, index) => {
    const after = run.results[index].score;
    const item = document.createElement("li");
    item.className = after > line.scoreBefore ? "better" : after < line.scoreBefore ? "worse" : "same";
    const words = document.createElement("span");
    words.className = "practice-line-text";
    words.dir = "auto";
    words.textContent = `${scene.speakers[line.speaker].name}: ${lineText(line, fromLanguage).main}`;
    const change = document.createElement("strong");
    change.className = "practice-change";
    change.textContent = `${percent(line.scoreBefore)} → ${percent(after)}`;
    item.append(words, change);
    list.append(item);
  });
}

function renderPracticeButtons(run) {
  const weakCount = weakLineIndexes(run).length;
  const practiceButton = document.getElementById("practice-weak");
  practiceButton.hidden = weakCount === 0;
  practiceButton.textContent = `🔁 Practice your weak lines (${weakCount})`;
  practiceButton.title = "Go through just the lines you scored under 75%";
  document.getElementById("back-to-scene").hidden = !scene.practiceOf;
}

function renderResults(run) {
  const total = scene.lines.length;
  const average = run.results.reduce((sum, result) => sum + result.score, 0) / total;
  const isPractice = Boolean(scene.practiceOf);
  for (const id of ["result-stars", "result-best", "star-rule"]) {
    document.getElementById(id).hidden = isPractice;
  }
  document.getElementById("practice-lines").hidden = !isPractice;
  renderPracticeButtons(run);
  if (isPractice) {
    document.getElementById("result-celebration").hidden = true;
    document.getElementById("result-hint-note").hidden = true;
    renderPracticeResult(run);
  } else {
    const hintsUsed = hintsUsedIn(run);
    const stars = starsFor(average, hintsUsed);
    renderStars(stars);
    renderBestStars(run, stars);
    renderCelebration(run, stars);
    const hintNote = document.getElementById("result-hint-note");
    const cappedByHints = stars < starsFor(average);
    hintNote.hidden = !cappedByHints;
    hintNote.textContent = cappedByHints
      ? `You'd have 5 stars, but 5 stars allows at most ${MAX_HINTS_FOR_FIVE_STARS} hint and you used ${hintsUsed}.`
      : "";
    document.getElementById("result-average").textContent = `Average match ${Math.round(average * 100)}%`;
  }
  document.getElementById("stat-checked").textContent = String(run.results.filter((result) => result.status === "checked").length);
  document.getElementById("stat-retried").textContent = String(run.results.filter((result) => result.checks > 1).length);
  document.getElementById("stat-skipped").textContent = String(run.results.filter((result) => result.status === "skipped").length);
  renderStudySection(run);
  renderWeakLines(run);
  renderReview(run);
}

// "What to study next": hidden behind a button, since it asks the AI and
// takes a few seconds. Starts fresh for every finished run.
function renderStudySection(run) {
  const button = document.getElementById("study-button");
  button.hidden = false;
  button.disabled = false;
  button.textContent = "🤖 What should I study?";
  button.onclick = () => showStudySummary(run);
  setStudyStatus("");
  document.getElementById("study-overall").hidden = true;
  document.getElementById("study-points").replaceChildren();
}

function setStudyStatus(text, { checking = false } = {}) {
  const status = document.getElementById("study-status");
  status.textContent = text;
  status.classList.toggle("checking", checking);
}

async function showStudySummary(run) {
  const button = document.getElementById("study-button");
  const request = summaryRequestFor(scene.lines, currentAnswers(), run.results, fromLanguage, toLanguage);
  if (!request) {
    setStudyStatus("You skipped every line, so there's nothing to look over yet. Play again and try a few.");
    return;
  }
  button.disabled = true;
  setStudyStatus("🤖 Looking over your answers…", { checking: true });
  const summary = await summarizeWithAi(request);
  // Ignore a summary that arrives after Play again or another scene.
  if (currentRun() !== run || document.getElementById("results").hidden) {
    return;
  }
  if (!summary) {
    button.disabled = false;
    button.textContent = "Try again";
    setStudyStatus("The AI couldn't answer just now. Wait a minute and try again.");
    return;
  }
  button.hidden = true;
  setStudyStatus("");
  const overall = document.getElementById("study-overall");
  overall.textContent = summary.points.length > 0 ? summary.overall : `${summary.overall} Nothing stands out to study here.`;
  overall.hidden = false;
  document.getElementById("study-points").replaceChildren(...summary.points.map(renderStudyPoint));
}

// One thing to study: the pattern, the learner's own words, and the fix.
function renderStudyPoint({ topic, example, fix }) {
  const item = document.createElement("li");
  const title = document.createElement("strong");
  title.textContent = topic;
  const wrote = document.createElement("p");
  wrote.className = "study-example";
  wrote.dir = "auto";
  wrote.textContent = `You wrote: ${example}`;
  const better = document.createElement("p");
  better.className = "study-fix";
  better.dir = "auto";
  better.textContent = `Try: ${fix}`;
  item.append(title, wrote, better);
  return item;
}

function pickAnotherScene() {
  const search = document.getElementById("scene-search");
  search.scrollIntoView({ behavior: "smooth", block: "center" });
  search.focus({ preventScroll: true });
}
