// The review deck: lines you scored under 75% come back for review a day
// later. Each time you get one right in review it waits longer (3 days,
// then 7) and after that it's done; miss it and it's back the next day.
// The schedule is worked out from the progress history (progress.js), so it
// syncs between devices along with it. A review round works like a
// weak-lines round, with lines from any scene, clips included.

const REVIEW_PASS_SCORE = 0.75; // the same line as practice.js's WEAK_LINE_SCORE
// Days until a line comes back: after a miss, then after each right answer in review.
const REVIEW_WAIT_DAYS = [1, 3, 7];

const reviewKey = (sceneId, from, to, index) => `${sceneId}:${from}-${to}:${index}`;

// Every line waiting for review: { sceneId, from, to, index, step, due },
// where due is the day it comes back and step how many times it's been
// right in review. Replays the history oldest first.
function reviewSchedule(runs) {
  const schedule = new Map();
  for (const run of [...runs].sort((first, second) => first.updated - second.updated)) {
    run.scores.forEach((saved, index) => {
      if (saved === null) {
        return;
      }
      const score = saved === "skip" ? 0 : saved;
      const key = reviewKey(run.sceneId, run.from, run.to, index);
      const waiting = schedule.get(key);
      const missed = { sceneId: run.sceneId, from: run.from, to: run.to, index, step: 0, due: run.day + REVIEW_WAIT_DAYS[0] };
      if (score < REVIEW_PASS_SCORE) {
        schedule.set(key, missed);
      } else if (run.review && waiting) {
        const step = waiting.step + 1;
        if (step >= REVIEW_WAIT_DAYS.length) {
          schedule.delete(key);
        } else {
          schedule.set(key, { ...waiting, step, due: run.day + REVIEW_WAIT_DAYS[step] });
        }
      }
    });
  }
  return [...schedule.values()];
}

// The lines for this language pair that are due today (oldest first), and
// how many come back tomorrow.
function reviewQueue(runs, today, from, to) {
  const forPair = reviewSchedule(runs).filter((entry) => entry.from === from && entry.to === to);
  return {
    due: forPair.filter((entry) => entry.due <= today).sort((first, second) => first.due - second.due),
    tomorrow: forPair.filter((entry) => entry.due === today + 1).length,
  };
}

// A round of the due lines whose scenes are still here (a deleted scene's
// lines are left out). Each line keeps where it came from, its own video
// if it's from a clip, and its last score, for the before → after results.
function reviewSceneFor(entries, runs, returnTo, { title, description } = {}) {
  const speakers = {};
  const lines = [];
  for (const entry of entries) {
    const source = SCENES.find((option) => option.id === entry.sceneId);
    const named = source && namedForFromLanguage(source);
    const line = named && named.lines[entry.index];
    if (!line) {
      continue;
    }
    const speakerKey = `${source.id}:${line.speaker}`;
    const speaker = named.speakers[line.speaker];
    speakers[speakerKey] = { ...speaker, name: `${speaker.name} · ${source.title.en || Object.values(source.title)[0]}` };
    const lastScore = lastScoreOf(runs, entry);
    lines.push({
      ...line,
      speaker: speakerKey,
      video: line.video || source.video,
      scoreBefore: lastScore,
      reviewOf: { sceneId: source.id, index: entry.index, total: source.lines.length, title: source.title },
    });
  }
  if (lines.length === 0) {
    return null;
  }
  const sceneCount = new Set(lines.map((line) => line.reviewOf.sceneId)).size;
  return {
    id: `review:${Date.now()}`,
    languages: [fromLanguage, toLanguage],
    title: { en: title || "🔁 Review" },
    description:
      description ||
      `${lines.length} ${lines.length === 1 ? "line" : "lines"} you missed before, from ${sceneCount} ${sceneCount === 1 ? "scene" : "scenes"}. Get one right and it waits longer before coming back; miss it and it's back tomorrow.`,
    speakers,
    lines,
    review: true,
    practiceOf: returnTo.practiceOf || returnTo,
  };
}

function lastScoreOf(runs, { sceneId, from, to, index }) {
  const scores = runs
    .filter((run) => run.sceneId === sceneId && run.from === from && run.to === to && run.scores[index] !== null)
    .sort((first, second) => first.updated - second.updated)
    .map((run) => (run.scores[index] === "skip" ? 0 : run.scores[index]));
  return scores.length > 0 ? scores[scores.length - 1] : 0;
}

// A review round is saved as one history entry per scene its lines came
// from, with scores only at the reviewed lines, so each line's schedule and
// each scene's Progress row stay with their own scene.
function reviewHistoryEntries(results, details) {
  const bySource = new Map();
  scene.lines.forEach((line, index) => {
    const { sceneId, total, title } = line.reviewOf;
    const source = bySource.get(sceneId) || { sceneId, title, results: Array(total).fill(undefined) };
    source.results[line.reviewOf.index] = results[index];
    bySource.set(sceneId, source);
  });
  return [...bySource.values()]
    .filter((source) => source.results.some((result) => result && result.status !== "trying"))
    .map((source) => ({
      ...historyEntryFor(source.results, {
        ...details,
        id: `${details.id}:${source.sceneId}`,
        sceneId: source.sceneId,
        title: source.title.en || Object.values(source.title)[0],
        practice: true,
      }),
      review: true,
    }));
}

// --- The 🔁 Review button ---------------------------------------------------

function renderReviewButton() {
  const button = document.getElementById("review-button");
  const { due, tomorrow } = reviewQueue(loadHistory(), localDayNumber(new Date()), fromLanguage, toLanguage);
  const reviewing = Boolean(scene.review);
  button.hidden = (due.length === 0 && tomorrow === 0) || reviewing;
  button.disabled = due.length === 0;
  if (due.length > 0) {
    button.textContent = `🔁 Review · ${due.length} ${due.length === 1 ? "line" : "lines"} due`;
    button.title = "Practice the lines you missed before, from every scene";
  } else {
    button.textContent = `🔁 Review · nothing due today · ${tomorrow} ${tomorrow === 1 ? "line" : "lines"} tomorrow`;
    button.title = "Lines you miss come back here the next day";
  }
}

function startReview() {
  const runs = loadHistory();
  const { due } = reviewQueue(runs, localDayNumber(new Date()), fromLanguage, toLanguage);
  const round = reviewSceneFor(due, runs, scene);
  if (!round) {
    renderReviewButton();
    return;
  }
  stopListening();
  stopSpeaking();
  scene = round;
  showScene();
  document.querySelector(".practice").scrollIntoView({ behavior: prefersReducedMotion.matches ? "auto" : "smooth", block: "start" });
}

function setUpReview() {
  document.getElementById("review-button").addEventListener("click", startReview);
  document.addEventListener("visibilitychange", renderReviewButton);
  renderReviewButton();
}
