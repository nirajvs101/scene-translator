// Display settings (⚙️ in the top bar): light or dark, text size, high
// contrast, and the "hello" background. They're kept on this device only,
// since a phone and a laptop may want different ones. This file loads in the
// page's <head>, so the colors are right before anything is drawn.

const DISPLAY_SETTINGS_KEY = "scene-translator-display";
const TEXT_SCALES = { small: 0.9, normal: 1, large: 1.15, larger: 1.3 };
const DISPLAY_CHOICES = {
  theme: ["auto", "light", "dark"],
  textSize: Object.keys(TEXT_SCALES),
  contrast: ["auto", "off", "on"],
  background: ["on", "off"],
};
const DEFAULT_DISPLAY_SETTINGS = { theme: "auto", textSize: "normal", contrast: "auto", background: "on" };
// The top bar's color in each theme, for the phone's status bar.
const THEME_COLORS = { light: "#185fa5", dark: "#0b1724" };

const prefersDark = window.matchMedia("(prefers-color-scheme: dark)");
const prefersMoreContrast = window.matchMedia("(prefers-contrast: more)");

// Unknown or damaged saved values fall back to the defaults, one by one.
function loadDisplaySettings() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(DISPLAY_SETTINGS_KEY)) || {};
  } catch {
    saved = {};
  }
  return Object.fromEntries(
    Object.entries(DEFAULT_DISPLAY_SETTINGS).map(([name, fallback]) => [
      name,
      DISPLAY_CHOICES[name].includes(saved[name]) ? saved[name] : fallback,
    ]),
  );
}

function saveDisplaySettings(settings) {
  try {
    localStorage.setItem(DISPLAY_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // The settings still apply until the page closes.
  }
}

// What the settings mean right now, with "auto" following the device.
function resolvedDisplay(settings, { deviceDark, deviceMoreContrast }) {
  return {
    theme: settings.theme === "dark" || (settings.theme === "auto" && deviceDark) ? "dark" : "light",
    contrast: settings.contrast === "on" || (settings.contrast === "auto" && deviceMoreContrast) ? "more" : "normal",
    textScale: TEXT_SCALES[settings.textSize],
    background: settings.background,
  };
}

function applyDisplaySettings(settings = loadDisplaySettings()) {
  const display = resolvedDisplay(settings, { deviceDark: prefersDark.matches, deviceMoreContrast: prefersMoreContrast.matches });
  const root = document.documentElement;
  root.dataset.theme = display.theme;
  root.dataset.contrast = display.contrast;
  root.dataset.background = display.background;
  root.style.setProperty("--text-scale", String(display.textScale));
  const themeColor = document.querySelector('meta[name="theme-color"]');
  if (themeColor) {
    themeColor.content = THEME_COLORS[display.theme];
  }
}

applyDisplaySettings();
prefersDark.addEventListener("change", () => applyDisplaySettings());
prefersMoreContrast.addEventListener("change", () => applyDisplaySettings());

// --- The ⚙️ Settings dialog ----------------------------------------------

function setUpDisplaySettings() {
  const dialog = document.getElementById("settings-dialog");
  const form = document.getElementById("display-settings");
  const showChoices = () => {
    const settings = loadDisplaySettings();
    for (const name of ["theme", "textSize", "contrast"]) {
      form.elements[name].value = settings[name];
    }
    form.elements.background.checked = settings.background === "on";
  };
  form.addEventListener("change", () => {
    const settings = {
      theme: form.elements.theme.value,
      textSize: form.elements.textSize.value,
      contrast: form.elements.contrast.value,
      background: form.elements.background.checked ? "on" : "off",
    };
    saveDisplaySettings(settings);
    applyDisplaySettings(settings);
  });
  document.getElementById("settings-open").addEventListener("click", () => {
    showChoices();
    dialog.showModal();
  });
  document.getElementById("settings-close").addEventListener("click", () => dialog.close());
  showChoices();
}
