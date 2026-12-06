// Keyboard shortcuts (listed in ⚙️ Settings, or press ?) and the floating
// "Jump to the scene" button that follows you down the page until the scene
// is on screen.

// Each shortcut: the key, what it says in the list, and what it does. They
// only work while you're not typing in a box (Esc leaves the answer box).
const KEYBOARD_SHORTCUTS = [
  { key: "n", label: "N", does: "Next line (or see results)", run: () => clickIfShown("next-button") },
  { key: "r", label: "R", does: "Hear the line again", run: () => clickIfShown(hearLineButton()) },
  { key: "h", label: "H", does: "Show a hint", run: () => clickIfShown("hint-button") },
  { key: "j", label: "J", does: "Jump to the line you're translating", run: () => jumpToScene() },
  { key: "/", label: "/", does: "Search scenes", run: () => focusSceneSearch() },
  { key: "p", label: "P", does: "Switch between Practice and Progress", run: () => togglePage() },
  { key: "?", label: "?", does: "Show these shortcuts", run: () => openShortcuts() },
];

function clickIfShown(target) {
  const button = typeof target === "string" ? document.getElementById(target) : target;
  if (!button || button.hidden || button.disabled || !button.isConnected || isOnProgressPage()) {
    return false;
  }
  button.click();
  return true;
}

const isOnProgressPage = () => !document.getElementById("progress-page").hidden;

// ↻ Replay for a clip line, 🔊 for a text line.
function hearLineButton() {
  const card = document.querySelector("#dialogue .current-card");
  return card && (card.querySelector(".clip-buttons button") || card.querySelector(".original .speak"));
}

function focusSceneSearch() {
  if (isOnProgressPage()) {
    showPage("practice");
  }
  const search = document.getElementById("scene-search");
  search.focus();
  search.select();
}

function togglePage() {
  showPage(isOnProgressPage() ? "practice" : "progress");
}

function openShortcuts() {
  const dialog = document.getElementById("settings-dialog");
  if (!dialog.open) {
    document.getElementById("settings-open").click();
  }
  document.getElementById("shortcuts-title").scrollIntoView({ block: "start" });
}

// Typing in a box, or with a dialog open, keys mean what they normally do.
function isTyping(target) {
  return Boolean(target.closest && target.closest("input, textarea, select, [contenteditable='true'], dialog[open]"));
}

function handleShortcut(event) {
  const touring = typeof isTourOpen === "function" && isTourOpen();
  if (event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target) || touring) {
    return;
  }
  const shortcut = KEYBOARD_SHORTCUTS.find((option) => option.key === event.key.toLowerCase() || option.key === event.key);
  if (shortcut) {
    event.preventDefault();
    shortcut.run();
  }
}

function renderShortcutList() {
  const list = document.getElementById("shortcut-list");
  list.replaceChildren(
    ...KEYBOARD_SHORTCUTS.map(({ label, does }) => {
      const row = document.createElement("li");
      const key = document.createElement("kbd");
      key.textContent = label;
      const text = document.createElement("span");
      text.textContent = does;
      row.append(key, text);
      return row;
    }),
  );
}

// --- Jump to the scene ----------------------------------------------------

// Scrolls to the line being translated (or the results) and puts the cursor
// in its answer box.
function jumpToScene() {
  if (isOnProgressPage()) {
    showPage("practice");
  }
  const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  const card = document.querySelector("#dialogue .current-card");
  const results = document.getElementById("results");
  const video = document.getElementById("clip-video");
  const target = !video.hidden ? video : card || (!results.hidden ? results : document.querySelector(".practice"));
  target.scrollIntoView({ behavior, block: "start" });
  const answer = card && card.querySelector("textarea");
  if (answer) {
    answer.focus({ preventScroll: true });
  }
}

// Where the button was dragged to, separately for phone-width and wider
// windows: { fromRight, top } in pixels from the window's right edge and the
// top bar's top. It's only kept while the page is open, so a reload puts the
// button back where style.css puts it.
const jumpPositions = {};
// A press that moves less than this is a tap (jump), more is a drag (move).
const JUMP_DRAG_PIXELS = 6;
const phoneWidth = window.matchMedia("(max-width: 520px)");

const jumpLayout = () => (phoneWidth.matches ? "phone" : "wide");

// Keeps the button on screen and below the top bar, however the window changes.
function clampJumpPosition(button, left, top) {
  const bar = button.offsetParent || document.querySelector(".top-bar");
  const margin = 8;
  return {
    left: Math.min(Math.max(margin, left), bar.clientWidth - button.offsetWidth - margin),
    top: Math.min(Math.max(bar.offsetHeight + margin, top), window.innerHeight - button.offsetHeight - margin),
  };
}

function placeJumpButton(button) {
  const saved = jumpPositions[jumpLayout()];
  if (!saved || !Number.isFinite(saved.fromRight) || !Number.isFinite(saved.top) || button.hidden) {
    button.style.left = button.style.top = button.style.right = "";
    return;
  }
  const bar = button.offsetParent || document.querySelector(".top-bar");
  const { left, top } = clampJumpPosition(button, bar.clientWidth - saved.fromRight - button.offsetWidth, saved.top);
  Object.assign(button.style, { left: `${left}px`, top: `${top}px`, right: "auto" });
}

// Dragging moves the button and remembers where; a tap jumps to the scene.
function makeJumpButtonDraggable(button) {
  let drag = null;
  let justDragged = false;
  button.addEventListener("pointerdown", (event) => {
    drag = { pointer: event.pointerId, x: event.clientX, y: event.clientY, left: button.offsetLeft, top: button.offsetTop, moved: false };
    try {
      // Keeps the drag going when the pointer moves faster than the button.
      button.setPointerCapture(event.pointerId);
    } catch {
      // A pointer that's already gone can't be captured; the drag still works.
    }
  });
  button.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.pointer) {
      return;
    }
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < JUMP_DRAG_PIXELS) {
      return;
    }
    drag.moved = true;
    button.classList.add("dragging");
    const { left, top } = clampJumpPosition(button, drag.left + dx, drag.top + dy);
    Object.assign(button.style, { left: `${left}px`, top: `${top}px`, right: "auto" });
  });
  const endDrag = (event) => {
    if (!drag || event.pointerId !== drag.pointer) {
      return;
    }
    if (drag.moved) {
      const bar = button.offsetParent || document.querySelector(".top-bar");
      jumpPositions[jumpLayout()] = { fromRight: bar.clientWidth - button.offsetLeft - button.offsetWidth, top: button.offsetTop };
      justDragged = true;
    }
    button.classList.remove("dragging");
    drag = null;
  };
  button.addEventListener("pointerup", endDrag);
  button.addEventListener("pointercancel", endDrag);
  button.addEventListener("click", (event) => {
    if (justDragged) {
      justDragged = false;
      event.preventDefault();
      return;
    }
    jumpToScene();
  });
}

// Shown while the scene is still further down the page; gone once it's on
// screen or scrolled past, and on the Progress page.
function setUpJumpButton() {
  const button = document.getElementById("jump-to-scene");
  const practice = document.querySelector(".practice");
  makeJumpButtonDraggable(button);
  window.addEventListener("resize", () => placeJumpButton(button));
  let sceneBelow = false;
  const update = () => {
    button.hidden = !sceneBelow || isOnProgressPage();
    placeJumpButton(button);
  };
  new IntersectionObserver(([entry]) => {
    sceneBelow = !entry.isIntersecting && entry.boundingClientRect.top > 0;
    update();
  }).observe(practice);
  for (const pageButton of document.querySelectorAll("button[data-page]")) {
    pageButton.addEventListener("click", update);
  }
}

function setUpShortcuts() {
  renderShortcutList();
  document.addEventListener("keydown", handleShortcut);
  setUpJumpButton();
}
