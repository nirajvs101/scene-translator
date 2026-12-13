// Speech recognition usually returns bare words, so this adds a capital
// letter and an ending mark. Questions are guessed from question words;
// a wrong guess is easy to fix by hand.

const QUESTION_WORDS = {
  en: [
    "what", "where", "when", "why", "who", "whose", "which", "how",
    "can", "could", "would", "will", "should", "shall", "may",
    "do", "does", "did", "is", "are", "was", "were", "am", "have", "has",
  ],
  es: [
    "qué", "cómo", "dónde", "adónde", "cuándo", "cuál", "cuáles", "quién", "quiénes",
    "cuánto", "cuánta", "cuántos", "cuántas", "por qué",
    "puedo", "puedes", "puede", "podemos", "pueden", "podría", "quieres", "tienes",
  ],
  fr: [
    "qu'est-ce", "que", "quoi", "où", "quand", "pourquoi", "qui", "comment",
    "quel", "quelle", "quels", "quelles", "combien", "est-ce",
    "puis-je", "peux-tu", "pouvez-vous", "veux-tu", "voulez-vous", "as-tu", "avez-vous",
  ],
  de: [
    "was", "wo", "wohin", "woher", "wann", "warum", "wer", "wie", "welche", "welcher", "welches",
    "kann", "kannst", "können", "darf", "darfst", "willst", "möchtest", "möchten",
    "hast", "haben", "bist", "ist", "sind", "gehst", "kommst",
  ],
  it: [
    "cosa", "dove", "quando", "perché", "chi", "come", "quale", "quali",
    "quanto", "quanta", "quanti", "quante", "posso", "puoi", "può", "possiamo", "vuoi",
  ],
  hi: ["क्या", "कहाँ", "कहां", "कब", "क्यों", "कौन", "कैसे", "कैसा", "कैसी", "कितना", "कितने", "कितनी"],
  ml: ["എന്ത്", "എന്താ", "എന്താണ്", "എന്തുപറ്റി", "എവിടെ", "എപ്പോൾ", "എന്തുകൊണ്ട്", "ആര്", "ആരാണ്", "എങ്ങനെ", "എത്ര", "ഏത്"],
  te: ["ఏమి", "ఏం", "ఏంటి", "ఏమైంది", "ఎక్కడ", "ఎక్కడికి", "ఎప్పుడు", "ఎందుకు", "ఎవరు", "ఎలా", "ఎంత", "ఏది"],
  kn: ["ಏನು", "ಏನ್", "ಏನಾಯ್ತು", "ಎಲ್ಲಿ", "ಎಲ್ಲಿಗೆ", "ಯಾವಾಗ", "ಯಾಕೆ", "ಏಕೆ", "ಯಾರು", "ಹೇಗೆ", "ಎಷ್ಟು", "ಯಾವುದು"],
  gu: ["શું", "ક્યાં", "ક્યારે", "કેમ", "કોણ", "કેવી", "કેવું", "કેટલું", "કેટલા", "કયું", "કઈ"],
};

// Hindi, Malayalam, Telugu, Kannada, and Gujarati often put the question word
// mid-sentence ("आप क्या लेंगे"), so any position counts there; other
// languages usually lead with it.
const QUESTION_WORD_ANYWHERE = new Set(["hi", "ml", "te", "kn", "gu"]);

// Malayalam yes/no questions end in the vowel sign ോ (ഉണ്ടോ, പറ്റുമോ).
const QUESTION_ENDING = { ml: "ോ" };

// Languages without question words above always get a statement ending.
const SENTENCE_END = { hi: "।", bn: "।", ur: "۔", zh: "。", ja: "。" };

function looksLikeQuestion(text, language) {
  const lower = text.toLowerCase();
  if (QUESTION_ENDING[language] && lower.endsWith(QUESTION_ENDING[language])) {
    return true;
  }
  const words = QUESTION_WORDS[language] || [];
  if (QUESTION_WORD_ANYWHERE.has(language)) {
    const spokenWords = lower.split(/\s+/);
    return words.some((word) => spokenWords.includes(word));
  }
  return words.some((word) => lower === word || lower.startsWith(`${word} `));
}

function punctuateSpeech(text, language) {
  const trimmed = text.trim();
  if (trimmed === "") {
    return "";
  }
  // Capitalize the first letter, even after an opening ¿ or ¡.
  const capitalized = trimmed.replace(/^([¿¡"«“]*)(.)/u, (match, opening, first) => opening + first.toUpperCase());
  if (/[.!?।۔。？！؟;]$/.test(trimmed)) {
    return capitalized;
  }
  if (!looksLikeQuestion(trimmed, language)) {
    return `${capitalized}${SENTENCE_END[language] || "."}`;
  }
  return language === "es" ? `¿${capitalized}?` : `${capitalized}?`;
}

// --- Punctuation that follows an accepted answer -----------------------
// Each word of a text, with the marks around it: "¿Qué tal?" is
// [{ lead: "¿", core: "Qué", trail: "" }, { lead: "", core: "tal", trail: "?" }].
// `key` is the word as scoring compares it (no accents or capitals).
const WORD_EDGES = /^([^\p{L}\p{M}\p{N}]*)(.*?)([^\p{L}\p{M}\p{N}]*)$/u;

function punctuatedWords(text, language) {
  const words = [];
  let pendingLead = "";
  for (const piece of text.trim().split(/\s+/)) {
    const [, lead, core, trail] = piece.match(WORD_EDGES);
    if (core === "") {
      // A mark standing alone ("Hola ?" or "¿ Qué") belongs to its neighbor.
      if (words.length > 0 && !/[¿¡«“"(]/.test(lead)) {
        words[words.length - 1].trail += lead + trail;
      } else {
        pendingLead += lead + trail;
      }
      continue;
    }
    words.push({ lead: pendingLead + lead, core, trail, key: normalizeText(core, false, language).join(" ") });
    pendingLead = "";
  }
  return words;
}

// What a word's trailing marks do: end a question, end another sentence
// (. and ! both end statements), pause with a comma, or nothing.
function boundaryOf(trail) {
  if (/[?？؟]/.test(trail)) return "question";
  if (/[.!。！।۔…]/.test(trail)) return "end";
  if (/[,，、]/.test(trail)) return "comma";
  return "none";
}

const isSentenceEnd = (boundary) => boundary === "question" || boundary === "end";

// Pairs of positions [inAnswer, inReference] for the words both share, in
// order (the longest common sequence of words).
function alignWords(answerWords, referenceWords) {
  const rows = answerWords.length;
  const columns = referenceWords.length;
  const longest = Array.from({ length: rows + 1 }, () => new Array(columns + 1).fill(0));
  for (let row = rows - 1; row >= 0; row--) {
    for (let column = columns - 1; column >= 0; column--) {
      longest[row][column] =
        answerWords[row].key !== "" && answerWords[row].key === referenceWords[column].key
          ? longest[row + 1][column + 1] + 1
          : Math.max(longest[row + 1][column], longest[row][column + 1]);
    }
  }
  const pairs = [];
  let row = 0;
  let column = 0;
  while (row < rows && column < columns) {
    if (answerWords[row].key !== "" && answerWords[row].key === referenceWords[column].key) {
      pairs.push([row, column]);
      row += 1;
      column += 1;
    } else if (longest[row + 1][column] >= longest[row][column + 1]) {
      row += 1;
    } else {
      column += 1;
    }
  }
  return pairs;
}

// The accepted answers whose words come closest to the text: the best, and
// any within a few points of it (their punctuation is just as acceptable).
const CLOSE_REFERENCE_MARGIN = 0.1;

function closestReferences(text, references, language) {
  const scored = references.map((reference) => ({ reference, score: matchScore(text, reference, false, language) }));
  const best = Math.max(...scored.map(({ score }) => score));
  return { best, references: scored.filter(({ score }) => score >= best - CLOSE_REFERENCE_MARGIN).map(({ reference }) => reference) };
}

// Below this, spoken words are too far from every accepted answer to borrow
// its punctuation.
const PUNCTUATE_LIKE_ANSWER_SCORE = 0.5;

// Speech recognition returns bare words, so a spoken answer takes its marks
// and capitals from the accepted answer it matches best: "good morning what
// can I get you" becomes "Good morning. What can I get you?". Returns null
// when no answer is close enough (punctuateSpeech guesses instead).
function punctuateLikeAnswer(spoken, references, language) {
  if (LANGUAGES[language].byCharacter || references.length === 0) {
    return null;
  }
  const { best, references: closest } = closestReferences(spoken, references, language);
  if (best < PUNCTUATE_LIKE_ANSWER_SCORE) {
    return null;
  }
  const words = punctuatedWords(spoken, language).map((word) => ({ ...word, lead: "", trail: "" }));
  if (words.length === 0) {
    return null;
  }
  const referenceWords = punctuatedWords(closest[0], language);
  for (const [position, referencePosition] of alignWords(words, referenceWords)) {
    const reference = referenceWords[referencePosition];
    const word = words[position];
    word.lead = reference.lead;
    word.trail = reference.trail;
    if (/^\p{Lu}/u.test(reference.core)) {
      word.core = word.core.charAt(0).toUpperCase() + word.core.slice(1);
    }
  }
  const last = words[words.length - 1];
  if (!isSentenceEnd(boundaryOf(last.trail))) {
    last.trail = (referenceWords[referenceWords.length - 1].trail.match(/[.!?…。！？।۔؟]+/u) || ["."])[0];
  }
  // A sentence starts with a capital, even when its first word was unmatched.
  return words
    .map((word, position) => {
      const startsSentence = position === 0 || isSentenceEnd(boundaryOf(words[position - 1].trail));
      const core = startsSentence ? word.core.charAt(0).toUpperCase() + word.core.slice(1) : word.core;
      return `${word.lead}${core}${word.trail}`;
    })
    .join(" ");
}

// Commas a typed answer must have: after a word that opens a sentence by
// itself ("Hey, what…", "Yes, please."), which every style guide requires.
// Other commas are optional and never cost points.
const COMMA_OPENERS = {
  en: ["hey", "hi", "hello", "oh", "well", "yes", "no", "yeah", "okay", "ok", "sorry", "thanks", "wow", "ah"],
};

function isRequiredComma(referenceWords, position, language) {
  const openers = COMMA_OPENERS[language] || [];
  const startsSentence = (index) => index === 0 || isSentenceEnd(boundaryOf(referenceWords[index - 1].trail));
  const word = referenceWords[position].key;
  if (openers.includes(word) && startsSentence(position)) {
    return true;
  }
  // "Excuse me, where is…"
  return language === "en" && word === "me" && position > 0 && referenceWords[position - 1].key === "excuse" && startsSentence(position - 1);
}

// The punctuation mistakes in a typed answer compared with one accepted
// answer: each is { kind, word, mark } for the word it follows.
function mistakesAgainst(answerWords, referenceWords, language) {
  const mistakes = [];
  const lastAnswer = answerWords.length - 1;
  const lastReference = referenceWords.length - 1;
  for (const [position, referencePosition] of alignWords(answerWords, referenceWords)) {
    if (position === lastAnswer || referencePosition === lastReference) {
      continue;
    }
    const word = answerWords[position].core;
    const expected = boundaryOf(referenceWords[referencePosition].trail);
    const given = boundaryOf(answerWords[position].trail);
    if (isSentenceEnd(expected) && given === "none") {
      mistakes.push({ kind: "break", word });
    } else if (isSentenceEnd(expected) && isSentenceEnd(given) && expected !== given) {
      mistakes.push({ kind: "mark", word, mark: expected === "question" ? "?" : "." });
    } else if (expected === "none" && isSentenceEnd(given)) {
      mistakes.push({ kind: "extra", word });
    } else if (expected === "comma" && given === "none" && isRequiredComma(referenceWords, referencePosition, language)) {
      mistakes.push({ kind: "comma", word });
    }
  }
  const expectedEnd = boundaryOf(referenceWords[lastReference].trail);
  const givenEnd = boundaryOf(answerWords[lastAnswer].trail);
  const endMark = expectedEnd === "question" ? "?" : ".";
  if (isSentenceEnd(expectedEnd) && !isSentenceEnd(givenEnd)) {
    mistakes.push({ kind: "end", mark: endMark });
  } else if (isSentenceEnd(expectedEnd) && expectedEnd !== givenEnd) {
    const givenMark = answerWords[lastAnswer].trail.match(/[.!?…。！？।۔؟]/u);
    mistakes.push({ kind: "end", mark: endMark, instead: givenMark ? givenMark[0] : "." });
  }
  return mistakes;
}

// A typed answer's punctuation mistakes, judged against whichever close
// accepted answer it follows best, so any accepted punctuation counts.
// Languages written without spaces aren't checked.
function punctuationMistakes(answer, references, language) {
  if (LANGUAGES[language].byCharacter || references.length === 0) {
    return [];
  }
  const answerWords = punctuatedWords(answer, language);
  if (answerWords.length === 0) {
    return [];
  }
  const { references: closest } = closestReferences(answer, references, language);
  return closest
    .map((reference) => mistakesAgainst(answerWords, punctuatedWords(reference, language), language))
    .reduce((fewest, mistakes) => (mistakes.length < fewest.length ? mistakes : fewest));
}

// What to fix, in a few words: end the sentence after "morning".
function describePunctuationMistake({ kind, word, mark, instead }) {
  switch (kind) {
    case "break":
      return `end the sentence after "${word}"`;
    case "mark":
      return `use "${mark}" after "${word}"`;
    case "extra":
      return `don't end the sentence after "${word}"`;
    case "comma":
      return `add a comma after "${word}"`;
    default:
      return instead ? `end with "${mark}" instead of "${instead}"` : `end with "${mark}"`;
  }
}

if (typeof module !== "undefined") {
  module.exports = { punctuateSpeech, punctuateLikeAnswer, punctuationMistakes, describePunctuationMistake };
}
