// Progress over time. Every run of a scene, finished or not, is kept in this
// browser with the day it was practiced and each line's score; the Progress
// page (📈 Progress in the top bar) sums them up. A run is saved again each
// time one of its lines is finished, so a scene left halfway still counts.
//
// A saved run: { id, sceneId, title, from, to, practice, started, updated,
// day, scores, finished, stars }. scores[i] is line i's score (0–1) once
// checked, "skip" if skipped, or null if not reached yet. practice is true
// for a weak-lines or review round, which counts toward the totals but not
// toward the scene's own scores; review is true for a review round (review.js).

const HISTORY_KEY = "scene-translator-history";
const MAX_HISTORY_RUNS = 300;
const HISTORY_WEEKS_SHOWN = 8;
const HISTORY_TREND_SHOWN = 5;

const isHistoryScore = (score) => score === null || score === "skip" || (Number.isFinite(score) && score >= 0 && score <= 1);

function isUsableHistoryRun(run) {
  return (
    Boolean(run) &&
    typeof run === "object" &&
    ["id", "sceneId", "title", "from", "to"].every((field) => typeof run[field] === "string" && run[field] !== "") &&
    Number.isFinite(run.updated) &&
    Number.isInteger(run.day) &&
    Array.isArray(run.scores) &&
    run.scores.length > 0 &&
    run.scores.every(isHistoryScore) &&
    Number.isInteger(run.stars) &&
    run.stars >= 0 &&
    run.stars <= 5
  );
}

// Damaged entries are left out, the same way damaged saved scenes are.
function loadHistory() {
  try {
    const saved = JSON.parse(localStorage.getItem(HISTORY_KEY));
    return Array.isArray(saved) ? saved.filter(isUsableHistoryRun) : [];
  } catch {
    return [];
  }
}

function saveHistory(runs) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(runs.slice(-MAX_HISTORY_RUNS)));
  } catch {
    // Private windows can refuse; practicing still works, just untracked.
  }
  // Sends it to synced devices (sync.js); an older cached page without it skips this.
  if (typeof scheduleSync === "function") {
    scheduleSync();
  }
  if (typeof renderReviewButton === "function") {
    renderReviewButton();
  }
}

const checkedScores = (scores) => scores.filter(Number.isFinite);
const averageOf = (numbers) => (numbers.length === 0 ? null : numbers.reduce((sum, number) => sum + number, 0) / numbers.length);

// A run's score the way its results screen shows it: skipped lines count as
// 0, lines not reached yet don't count.
function runAverage(scores) {
  return averageOf(scores.filter((score) => score !== null).map((score) => (score === "skip" ? 0 : score)));
}

// The saved form of one run, from its results.
function historyEntryFor(results, { id, sceneId, title, from, to, practice, started, now, hintsUsed }) {
  const total = results.length;
  const scores = Array.from({ length: total }, (_, index) => {
    const result = results[index];
    if (!result || result.status === "trying") {
      return null;
    }
    return result.status === "skipped" ? "skip" : result.score;
  });
  const finished = scores.every((score) => score !== null);
  // Each checked line's missed and right words (missed-words.js), by line number.
  const words = {};
  results.forEach((result, index) => {
    if (result && result.status === "checked" && result.words) {
      words[index] = result.words;
    }
  });
  return {
    id,
    sceneId,
    title,
    from,
    to,
    practice,
    started,
    updated: now.getTime(),
    day: localDayNumber(now),
    scores,
    finished,
    stars: finished && !practice ? starsFor(runAverage(scores), hintsUsed) : 0,
    ...(Object.keys(words).length > 0 && { words }),
  };
}

// Saves the current run (called whenever one of its lines changes). A run
// with no finished line yet isn't saved, so just opening a scene isn't practice.
function recordRunProgress() {
  const run = currentRun();
  const results = scene.lines.map((_, index) => run.results[index]);
  if (!results.some((result) => result && result.status !== "trying")) {
    return;
  }
  const now = new Date();
  run.historyId = run.historyId || `${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`;
  run.historyStarted = run.historyStarted || now.getTime();
  const whole = scene.practiceOf || scene;
  const details = {
    id: run.historyId,
    sceneId: whole.id,
    title: whole.title.en || Object.values(whole.title)[0],
    from: fromLanguage,
    to: toLanguage,
    practice: Boolean(scene.practiceOf),
    started: run.historyStarted,
    now,
    hintsUsed: hintsUsedIn(run),
  };
  // A review round mixes scenes, so each scene gets its own entry (review.js).
  const entries = scene.review ? reviewHistoryEntries(results, details) : [historyEntryFor(results, details)];
  const ids = new Set(entries.map((entry) => entry.id));
  saveHistory([...loadHistory().filter((saved) => !ids.has(saved.id)), ...entries]);
}

// Weeks start on Monday. Day numbers count from Thursday, January 1, 1970.
const weekStartOf = (day) => day - ((day + 3) % 7);

// Everything the Progress page shows, from the saved runs, today's day
// number, and the best stars saved per scene (which go back further).
function summarizeHistory(runs, today, bestStars = {}) {
  const sorted = [...runs].sort((first, second) => first.updated - second.updated);
  const allChecked = sorted.flatMap((run) => checkedScores(run.scores));

  const thisWeek = weekStartOf(today);
  const weeks = Array.from({ length: HISTORY_WEEKS_SHOWN }, (_, position) => {
    const startDay = thisWeek - 7 * (HISTORY_WEEKS_SHOWN - 1 - position);
    const scores = sorted.filter((run) => weekStartOf(run.day) === startDay).flatMap((run) => checkedScores(run.scores));
    return { startDay, lines: scores.length, average: averageOf(scores) };
  });

  const pairs = new Map();
  for (const run of sorted) {
    const key = `${run.from}-${run.to}`;
    const pair = pairs.get(key) || { from: run.from, to: run.to, scores: [] };
    pair.scores.push(...checkedScores(run.scores));
    pairs.set(key, pair);
  }

  const scenes = new Map();
  for (const run of sorted) {
    const key = `${run.sceneId}:${run.from}-${run.to}`;
    const entry = scenes.get(key) || { key, sceneId: run.sceneId, title: run.title, from: run.from, to: run.to, trend: [], practiceRounds: 0, reviewRounds: 0, latest: null };
    entry.title = run.title;
    entry.updated = run.updated;
    if (run.review) {
      entry.reviewRounds += 1;
    } else if (run.practice) {
      entry.practiceRounds += 1;
    } else {
      if (run.finished) {
        entry.trend.push(runAverage(run.scores));
      }
      entry.latest = run;
    }
    scenes.set(key, entry);
  }

  return {
    totals: {
      scenesFinished: sorted.filter((run) => run.finished && !run.practice).length,
      linesTranslated: allChecked.length,
      daysPracticed: new Set(sorted.map((run) => run.day)).size,
      average: averageOf(allChecked),
    },
    weeks,
    pairs: [...pairs.values()]
      .map(({ from, to, scores }) => ({ from, to, lines: scores.length, average: averageOf(scores) }))
      .filter((pair) => pair.lines > 0)
      .sort((first, second) => second.lines - first.lines),
    scenes: [...scenes.values()]
      .sort((first, second) => second.updated - first.updated)
      .map(({ key, sceneId, title, from, to, trend, practiceRounds, reviewRounds, latest }) => {
        const savedBest = bestStars[key];
        const bestFromRuns = Math.max(0, ...sorted.filter((run) => `${run.sceneId}:${run.from}-${run.to}` === key).map((run) => run.stars));
        const unfinished = latest && !latest.finished
          ? { done: latest.scores.filter((score) => score !== null).length, total: latest.scores.length, average: runAverage(latest.scores) }
          : null;
        return {
          sceneId,
          title,
          from,
          to,
          bestStars: Math.max(Number.isInteger(savedBest) ? savedBest : 0, bestFromRuns),
          trend: trend.slice(-HISTORY_TREND_SHOWN),
          finishedCount: trend.length,
          practiceRounds,
          reviewRounds,
          unfinished,
        };
      }),
  };
}

// --- The Progress page ---------------------------------------------------

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function dayLabel(day) {
  const date = new Date(day * 86400000);
  return `${MONTH_NAMES[date.getUTCMonth()]} ${date.getUTCDate()}`;
}

const asPercent = (score) => `${Math.round(score * 100)}%`;

function historyElement(tag, className, text = "") {
  const element = document.createElement(tag);
  if (className) {
    element.className = className;
  }
  element.textContent = text;
  return element;
}

function renderHistoryTotals(totals) {
  const streak = typeof streakStatus === "function" ? streakStatus(loadStreak(), localDayNumber(new Date())).count : 0;
  const tiles = [
    ["🔥", streak, "day streak"],
    ["📅", totals.daysPracticed, totals.daysPracticed === 1 ? "day practiced" : "days practiced"],
    ["🎬", totals.scenesFinished, totals.scenesFinished === 1 ? "scene finished" : "scenes finished"],
    ["✍️", totals.linesTranslated, totals.linesTranslated === 1 ? "line translated" : "lines translated"],
    ["🎯", totals.average === null ? "–" : asPercent(totals.average), "average score"],
  ];
  document.getElementById("history-totals").replaceChildren(
    ...tiles.map(([icon, value, label]) => {
      const tile = historyElement("li", "history-tile");
      tile.append(historyElement("span", "history-tile-icon", icon), historyElement("b", "", String(value)), historyElement("span", "", label));
      return tile;
    }),
  );
}

function renderHistoryWeeks(weeks) {
  const chart = document.getElementById("history-weeks");
  chart.replaceChildren(
    ...weeks.map(({ startDay, lines, average }) => {
      const column = historyElement("li", "history-week");
      const label = `Week of ${dayLabel(startDay)}`;
      column.setAttribute("aria-label", average === null ? `${label}: no lines` : `${label}: ${asPercent(average)} over ${lines} ${lines === 1 ? "line" : "lines"}`);
      const track = historyElement("span", "history-week-track");
      const bar = historyElement("span", "history-week-bar");
      bar.style.height = average === null ? "0" : `${Math.max(4, average * 100)}%`;
      track.append(bar);
      // Month above day, so eight weeks fit side by side on a phone.
      const [month, date] = dayLabel(startDay).split(" ");
      const day = historyElement("span", "history-week-day");
      day.append(historyElement("span", "", month), historyElement("span", "", date));
      column.append(historyElement("span", "history-week-value", average === null ? "–" : asPercent(average)), track, day);
      return column;
    }),
  );
}

function renderHistoryPairs(pairs) {
  document.getElementById("history-pairs").replaceChildren(
    ...pairs.map(({ from, to, lines, average }) => {
      const item = historyElement("li", "history-row");
      item.append(
        historyElement("span", "history-row-name", `${languageName(from)} → ${languageName(to)}`),
        historyElement("span", "history-row-detail", `${lines} ${lines === 1 ? "line" : "lines"} · ${asPercent(average)} average`),
      );
      return item;
    }),
  );
}

function renderHistoryScenes(scenes) {
  document.getElementById("history-scenes").replaceChildren(
    ...scenes.map((entry) => {
      const item = historyElement("li", "history-scene");
      const heading = historyElement("p", "history-scene-title");
      heading.append(historyElement("b", "", entry.title), historyElement("span", "history-row-detail", ` · ${languageName(entry.from)} → ${languageName(entry.to)}`));
      item.append(heading);
      const details = historyElement("p", "history-scene-details");
      if (entry.bestStars > 0) {
        const stars = historyElement("span", "history-stars", "★".repeat(entry.bestStars) + "☆".repeat(5 - entry.bestStars));
        stars.setAttribute("aria-label", `Best: ${entry.bestStars} out of 5 stars`);
        details.append(stars);
      }
      if (entry.trend.length > 0) {
        const times = entry.finishedCount === 1 ? "Finished once" : `Finished ${entry.finishedCount} times`;
        details.append(historyElement("span", "history-trend", `${times}: ${entry.trend.map(asPercent).join(" → ")}`));
      }
      if (entry.unfinished) {
        const { done, total, average } = entry.unfinished;
        const soFar = average === null ? "" : `, ${asPercent(average)} so far`;
        details.append(historyElement("span", "history-unfinished", `Unfinished · ${done} of ${total} lines${soFar}`));
      }
      if (entry.practiceRounds > 0) {
        details.append(historyElement("span", "history-row-detail", `🔁 ${entry.practiceRounds} weak-line ${entry.practiceRounds === 1 ? "round" : "rounds"}`));
      }
      if (entry.reviewRounds > 0) {
        details.append(historyElement("span", "history-row-detail", `📚 Reviewed ${entry.reviewRounds} ${entry.reviewRounds === 1 ? "time" : "times"}`));
      }
      item.append(details);
      return item;
    }),
  );
}

// Scenes with best stars from before progress was tracked, so they still show.
function scenesFromBeforeTracking(trackedScenes, bestStars, allScenes) {
  const tracked = new Set(trackedScenes.map((entry) => `${entry.sceneId}:${entry.from}-${entry.to}`));
  return Object.entries(bestStars).flatMap(([key, stars]) => {
    const match = key.match(/^(.*):([^:-]+)-([^:-]+)$/);
    const found = match && allScenes.find((option) => option.id === match[1]);
    if (!found || tracked.has(key) || !Number.isInteger(stars) || stars < 1 || stars > 5) {
      return [];
    }
    return [{ sceneId: found.id, title: found.title.en || Object.values(found.title)[0], from: match[2], to: match[3], bestStars: stars, trend: [], finishedCount: 0, practiceRounds: 0, reviewRounds: 0, unfinished: null }];
  });
}

function renderProgressPage() {
  const bestStars = loadBestStars();
  const summary = summarizeHistory(loadHistory(), localDayNumber(new Date()), bestStars);
  const scenes = [...summary.scenes, ...scenesFromBeforeTracking(summary.scenes, bestStars, SCENES)];
  const isEmpty = scenes.length === 0;
  document.getElementById("history-empty").hidden = !isEmpty;
  document.getElementById("history-content").hidden = isEmpty;
  if (isEmpty) {
    return;
  }
  renderHistoryTotals(summary.totals);
  renderHistoryWeeks(summary.weeks);
  renderHistoryPairs(summary.pairs);
  document.getElementById("history-pairs-section").hidden = summary.pairs.length === 0;
  renderHistoryScenes(scenes);
  if (typeof renderMissedWords === "function") {
    renderMissedWords();
  }
}

// The Practice | Progress switch in the top bar. Practice is the page as it
// always was; Progress is drawn fresh each time it's opened.
function showPage(name) {
  const showingProgress = name === "progress";
  if (showingProgress) {
    stopListening();
    stopSpeaking();
    stopScenePlayback();
    stopClipPlayback();
    renderProgressPage();
    // Catches up with synced devices; the page redraws when their data arrives.
    if (typeof syncNow === "function") {
      syncNow();
    }
  }
  document.getElementById("practice-page").hidden = showingProgress;
  document.getElementById("progress-page").hidden = !showingProgress;
  for (const button of document.querySelectorAll(".page-switch button")) {
    const isCurrent = button.dataset.page === name;
    button.setAttribute("aria-pressed", String(isCurrent));
    button.classList.toggle("current", isCurrent);
  }
  window.scrollTo({ top: 0 });
}

function setUpPageSwitch() {
  for (const button of document.querySelectorAll("button[data-page]")) {
    button.addEventListener("click", () => showPage(button.dataset.page));
  }
}
