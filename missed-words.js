// "Words you keep missing" on the Progress page: the words of accepted
// answers a learner most often leaves out or gets wrong, for the chosen
// language pair, from the words saved with each checked line (progress.js).
// A word leaves the list once it's been right twice since it was last
// missed. "🔁 Practice these words" runs a round of the lines they're in.

const MISSED_WORDS_SHOWN = 10;
const RIGHT_TIMES_TO_CLEAR = 2;
const MAX_WORD_PRACTICE_LINES = 10;

// Little words that are about phrasing more than vocabulary, left out of the list.
const COMMON_WORDS = {
  en: "a an the of to in on at for and or but is are was were be am i you he she it we they me my your his her its our their this that these those do does did not no yes so as with by from".split(" "),
  es: "el la los las un una unos unas de del al a en y o que es son se lo le les me te mi tu su por con para no sí".split(" "),
  fr: "le la les un une des de du à au aux en et ou que qui est sont je tu il elle on nous vous ils elles me te se ne pas oui non".split(" "),
  de: "der die das den dem des ein eine einen einem einer und oder ist sind ich du er sie es wir ihr zu in im am an auf mit von nicht ja nein".split(" "),
};

const wordKey = (word, language) => normalizeText(word, false, language).join(" ");

function isCommonWord(word, language) {
  const key = wordKey(word, language);
  return key.length <= 1 || (COMMON_WORDS[language] || []).some((common) => wordKey(common, language) === key);
}

// The words to practice for a language pair, most missed first: { word,
// missed, lines: [{ sceneId, index, title }] }. Replays the history oldest first.
function wordsToPractice(runs, from, to, limit = MISSED_WORDS_SHOWN) {
  const stats = new Map();
  const statFor = (word) => {
    const key = wordKey(word, to);
    if (!stats.has(key)) {
      stats.set(key, { word, missed: 0, rightSinceMiss: 0, lastMissed: 0, lines: new Map() });
    }
    return stats.get(key);
  };
  const sorted = runs.filter((run) => run.from === from && run.to === to && run.words).sort((first, second) => first.updated - second.updated);
  for (const run of sorted) {
    for (const [index, words] of Object.entries(run.words)) {
      for (const word of words.missed || []) {
        if (isCommonWord(word, to)) {
          continue;
        }
        const stat = statFor(word);
        stat.word = word;
        stat.missed += 1;
        stat.rightSinceMiss = 0;
        stat.lastMissed = run.updated;
        stat.lines.set(`${run.sceneId}:${index}`, { sceneId: run.sceneId, index: Number(index), title: run.title });
      }
      for (const word of words.right || []) {
        const stat = stats.get(wordKey(word, to));
        if (stat) {
          stat.rightSinceMiss += 1;
        }
      }
    }
  }
  return [...stats.values()]
    .filter((stat) => stat.missed > 0 && stat.rightSinceMiss < RIGHT_TIMES_TO_CLEAR)
    .sort((first, second) => second.missed - first.missed || second.lastMissed - first.lastMissed)
    .slice(0, limit)
    .map(({ word, missed, lines }) => ({ word, missed, lines: [...lines.values()] }));
}

// The lines to practice: each word's lines, most missed word first, no repeats.
function wordPracticeLines(words) {
  const seen = new Set();
  return words
    .flatMap((entry) => entry.lines)
    .filter(({ sceneId, index }) => {
      const key = `${sceneId}:${index}`;
      return !seen.has(key) && seen.add(key);
    })
    .slice(0, MAX_WORD_PRACTICE_LINES);
}

function renderMissedWords() {
  const section = document.getElementById("history-words-section");
  const words = wordsToPractice(loadHistory(), fromLanguage, toLanguage);
  document.getElementById("history-words-pair").textContent = `${languageName(fromLanguage)} → ${languageName(toLanguage)}`;
  const list = document.getElementById("history-words");
  const empty = document.getElementById("history-words-empty");
  const button = document.getElementById("practice-words");
  empty.hidden = words.length > 0;
  list.hidden = words.length === 0;
  button.hidden = words.length === 0;
  list.replaceChildren(
    ...words.map(({ word, missed, lines }) => {
      const item = document.createElement("li");
      item.className = "history-word";
      const name = document.createElement("b");
      name.lang = toLanguage;
      name.textContent = word;
      const detail = document.createElement("span");
      detail.className = "history-row-detail";
      const titles = [...new Set(lines.map((line) => line.title))];
      detail.textContent = `missed ${missed} ${missed === 1 ? "time" : "times"} · ${titles.join(", ")}`;
      item.append(name, detail);
      return item;
    }),
  );
  const lineCount = wordPracticeLines(words).length;
  button.textContent = `🔁 Practice these words (${lineCount} ${lineCount === 1 ? "line" : "lines"})`;
  section.hidden = false;
}

// A round of the lines with those words, like a review round.
function practiceMissedWords() {
  const runs = loadHistory();
  const lines = wordPracticeLines(wordsToPractice(runs, fromLanguage, toLanguage));
  const round = reviewSceneFor(lines, runs, scene, {
    title: "🔁 Words you keep missing",
    description: `${lines.length} ${lines.length === 1 ? "line" : "lines"} with the words you've missed most. Get a word right twice and it leaves your list.`,
  });
  if (!round) {
    return;
  }
  showPage("practice");
  stopListening();
  stopSpeaking();
  scene = round;
  showScene();
  document.querySelector(".practice").scrollIntoView({ behavior: prefersReducedMotion.matches ? "auto" : "smooth", block: "start" });
}

function setUpMissedWords() {
  document.getElementById("practice-words").addEventListener("click", practiceMissedWords);
}
