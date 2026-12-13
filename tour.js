// The welcome tour: on someone's first visit, a few bubbles point at the main
// parts of the page, one at a time, with Back, Next, and ✕. It's shown once
// per device; ⚙️ Settings can show it again.

const TOUR_SEEN_KEY = "scene-translator-tour-seen";

// Each step: what to point at (the first selector found on the page) and what to say.
const TOUR_STEPS = [
  {
    target: [".language-choice"],
    title: "Pick your languages",
    text: "Choose the language you're learning and the one you'll translate into.",
  },
  {
    target: [".scene-choice"],
    title: "Choose a scene",
    text: "Pick a conversation, make your own, or import a YouTube clip.",
  },
  {
    target: ["#dialogue .current-card", ".practice"],
    title: "Translate line by line",
    text: "Type your translation and press Check to see how close you got. Stuck? 💡 Hint helps.",
  },
  {
    target: [".page-switch"],
    title: "Track your progress",
    text: "Progress shows how your scores change, and lines you miss come back in 🔁 Review.",
  },
  {
    target: [".top-bar-actions"],
    title: "Sync and settings",
    text: "🔗 Sync keeps your progress synced across your devices. ⚙️ has dark mode, text size, and keyboard shortcuts.",
  },
];

const tour = { step: 0, bubble: null, spotlight: null, onMove: null };

function hasSeenTour() {
  try {
    return localStorage.getItem(TOUR_SEEN_KEY) === "yes";
  } catch {
    return true;
  }
}

function markTourSeen() {
  try {
    localStorage.setItem(TOUR_SEEN_KEY, "yes");
  } catch {
    // It may show again next visit; nothing breaks.
  }
}

const isTourOpen = () => Boolean(tour.bubble);

function tourTarget(step) {
  return step.target.map((selector) => document.querySelector(selector)).find((element) => element && element.offsetParent !== null);
}

function buildTourBubble() {
  const bubble = document.createElement("div");
  bubble.className = "tour-bubble";
  bubble.setAttribute("role", "dialog");
  bubble.setAttribute("aria-labelledby", "tour-title");
  bubble.innerHTML = `
    <span class="tour-arrow" aria-hidden="true"></span>
    <button type="button" class="tour-close" aria-label="Close the tour">✕</button>
    <p class="tour-count"></p>
    <h2 id="tour-title" class="tour-title"></h2>
    <p class="tour-text"></p>
    <div class="tour-buttons">
      <button type="button" class="tour-back">Back</button>
      <button type="button" class="tour-next primary">Next</button>
    </div>`;
  bubble.querySelector(".tour-close").addEventListener("click", () => endTour());
  bubble.querySelector(".tour-back").addEventListener("click", () => showTourStep(tour.step - 1));
  bubble.querySelector(".tour-next").addEventListener("click", () => {
    if (tour.step === TOUR_STEPS.length - 1) {
      endTour();
    } else {
      showTourStep(tour.step + 1);
    }
  });
  return bubble;
}

// Puts the spotlight around the target and the bubble just below it (or
// above, if there's no room below), with its arrow pointing at the target.
function positionTour() {
  const target = tourTarget(TOUR_STEPS[tour.step]);
  if (!target || !tour.bubble) {
    return;
  }
  const rect = target.getBoundingClientRect();
  const pad = 6;
  Object.assign(tour.spotlight.style, {
    top: `${rect.top - pad}px`,
    left: `${rect.left - pad}px`,
    width: `${rect.width + pad * 2}px`,
    height: `${rect.height + pad * 2}px`,
  });
  const bubble = tour.bubble;
  const gap = 16;
  const margin = 12;
  const width = bubble.offsetWidth;
  const height = bubble.offsetHeight;
  const roomBelow = window.innerHeight - rect.bottom;
  const below = roomBelow >= height + gap + margin || roomBelow >= rect.top;
  const top = below ? Math.min(rect.bottom + gap, window.innerHeight - height - margin) : Math.max(margin, rect.top - gap - height);
  const centerX = rect.left + rect.width / 2;
  const left = Math.min(Math.max(margin, centerX - width / 2), window.innerWidth - width - margin);
  bubble.style.top = `${top}px`;
  bubble.style.left = `${left}px`;
  bubble.classList.toggle("tour-above", !below);
  const arrowX = Math.min(Math.max(24, centerX - left), width - 24);
  bubble.querySelector(".tour-arrow").style.left = `${arrowX}px`;
}

function showTourStep(index) {
  tour.step = Math.max(0, Math.min(index, TOUR_STEPS.length - 1));
  const step = TOUR_STEPS[tour.step];
  const bubble = tour.bubble;
  bubble.querySelector(".tour-count").textContent = `${tour.step + 1} of ${TOUR_STEPS.length}`;
  bubble.querySelector(".tour-title").textContent = step.title;
  bubble.querySelector(".tour-text").textContent = step.text;
  bubble.querySelector(".tour-back").hidden = tour.step === 0;
  bubble.querySelector(".tour-next").textContent = tour.step === TOUR_STEPS.length - 1 ? "Done" : "Next";
  const target = tourTarget(step);
  // Top-bar targets are always on screen; others are scrolled to the middle.
  if (target && !target.closest(".top-bar")) {
    target.scrollIntoView({ block: "center" });
  }
  positionTour();
  bubble.querySelector(".tour-next").focus({ preventScroll: true });
}

function startTour() {
  endTour({ remember: false });
  if (typeof showPage === "function" && !document.getElementById("progress-page").hidden) {
    showPage("practice");
  }
  tour.spotlight = document.createElement("div");
  tour.spotlight.className = "tour-spotlight";
  tour.spotlight.setAttribute("aria-hidden", "true");
  tour.bubble = buildTourBubble();
  document.body.append(tour.spotlight, tour.bubble);
  tour.onMove = () => positionTour();
  window.addEventListener("resize", tour.onMove);
  window.addEventListener("scroll", tour.onMove, { passive: true });
  showTourStep(0);
}

// Closing it any way (✕, Done, Esc) counts as having seen it.
function endTour({ remember = true } = {}) {
  if (!tour.bubble) {
    return;
  }
  tour.bubble.remove();
  tour.spotlight.remove();
  window.removeEventListener("resize", tour.onMove);
  window.removeEventListener("scroll", tour.onMove);
  tour.bubble = tour.spotlight = tour.onMove = null;
  if (remember) {
    markTourSeen();
  }
}

function setUpTour() {
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && isTourOpen()) {
      event.preventDefault();
      endTour();
    }
  });
  document.getElementById("tour-again").addEventListener("click", () => {
    document.getElementById("settings-dialog").close();
    window.scrollTo({ top: 0 });
    startTour();
  });
  if (!hasSeenTour()) {
    startTour();
  }
}
