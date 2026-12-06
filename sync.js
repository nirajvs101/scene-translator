// Syncing devices: after 🔗 Sync gives one device a code and another device
// enters it, both keep the same progress history, best stars, custom scenes
// and clips, and streak. Each change is sent to the grader server shortly
// after it's saved, and the server answers with everything under the code,
// merged (sync-merge.js). Devices also catch up when the page opens, when
// the tab comes back into view, and when Progress is opened.

const SYNC_CODE_KEY = "scene-translator-sync-code";
const DELETED_SCENES_KEY = "scene-translator-deleted-scenes";
const SYNC_CODE_PATTERN = /^[a-z]+-[a-z]+-[a-z]+-\d{3}$/;

const syncSettings = {
  url: "https://scene-grader.niraj-vs.workers.dev",
  // Waits this long after a change, so finishing a few lines quickly sends once.
  delayMs: 1500,
};

const syncState = { timer: null, inFlight: null, again: false, applying: false };

function loadSyncCode() {
  try {
    const code = localStorage.getItem(SYNC_CODE_KEY);
    return code && SYNC_CODE_PATTERN.test(code) ? code : null;
  } catch {
    return null;
  }
}

function saveSyncCode(code) {
  try {
    if (code) {
      localStorage.setItem(SYNC_CODE_KEY, code);
    } else {
      localStorage.removeItem(SYNC_CODE_KEY);
    }
  } catch {
    // Without storage this device just syncs until the page closes.
  }
}

function loadDeletedScenes() {
  try {
    const saved = JSON.parse(localStorage.getItem(DELETED_SCENES_KEY));
    return Array.isArray(saved) ? saved.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}

// Remembered so a scene deleted here is deleted on synced devices too.
function recordDeletedScene(id) {
  try {
    localStorage.setItem(DELETED_SCENES_KEY, JSON.stringify([...loadDeletedScenes(), id].slice(-MAX_DELETED_SCENES)));
  } catch {
    // The scene is still deleted here; other devices may keep their copy.
  }
  scheduleSync();
}

// "River Tiger Lamp 427", "river_tiger_lamp_427 " → "river-tiger-lamp-427".
function normalizeSyncCode(text) {
  return text.trim().toLowerCase().replace(/[\s_]+/g, "-").replace(/-+/g, "-");
}

function localSyncData() {
  return {
    history: loadHistory(),
    bestStars: loadBestStars(),
    scenes: loadCustomScenes(),
    deletedScenes: loadDeletedScenes(),
    streak: loadStreak(),
  };
}

// Puts the merged data into this browser and redraws what shows it. Merged
// again with what's here now, in case a line was finished while it was sent.
function applySyncData(fromServer) {
  const merged = mergeSyncData(fromServer, localSyncData());
  syncState.applying = true;
  try {
    saveHistory(merged.history.filter(isUsableHistoryRun));
    localStorage.setItem(BEST_STARS_KEY, JSON.stringify(merged.bestStars));
    localStorage.setItem(DELETED_SCENES_KEY, JSON.stringify(merged.deletedScenes));
    const scenes = merged.scenes.filter(isUsableScene);
    saveCustomScenes(scenes);
    if (merged.streak) {
      saveStreak(merged.streak);
    }
    showSyncedScenes(scenes);
  } catch {
    // Storage refused; what's on screen stays as it was.
  } finally {
    syncState.applying = false;
  }
  renderStreak();
  if (!document.getElementById("progress-page").hidden) {
    renderProgressPage();
  }
}

// Adds scenes made on another device to the list and drops deleted ones.
function showSyncedScenes(customScenes) {
  const keptIds = new Set(customScenes.map((option) => option.id));
  const shownIds = new Set(SCENES.map((option) => option.id));
  let openSceneWasDeleted = false;
  for (let index = SCENES.length - 1; index >= 0; index--) {
    const option = SCENES[index];
    if (option.languages && !keptIds.has(option.id)) {
      openSceneWasDeleted = openSceneWasDeleted || option === scene || (scene.practiceOf && scene.practiceOf === option);
      SCENES.splice(index, 1);
    }
  }
  SCENES.push(...customScenes.filter((option) => !shownIds.has(option.id)));
  renderScenePicker();
  if (openSceneWasDeleted) {
    scene = SCENES[0];
    showScene("That scene was deleted on another synced device.");
  } else {
    updateSceneStars();
  }
}

function setSyncStatus(text, { problem = false } = {}) {
  const status = document.getElementById("sync-status");
  status.textContent = text;
  status.classList.toggle("sync-problem", problem);
}

const syncTime = () => new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

// Sends this device's data under `code` (or asks for a new code when it's
// null) and applies the merged answer. Returns { code } or { error, unknownCode }.
async function sendSync(code) {
  let response;
  try {
    response = await fetch(syncSettings.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ task: "sync", code, data: localSyncData() }),
    });
  } catch {
    return { error: "Couldn't reach the sync server. Check your connection; it will sync when you're back online." };
  }
  const answer = await response.json().catch(() => ({}));
  if (response.status === 429) {
    return { error: "Syncing paused for a minute (lots of changes at once). It will catch up." };
  }
  if (response.status === 404 && answer.unknownCode) {
    return { error: "No sync with that code. Check the code on your other device and try again.", unknownCode: true };
  }
  if (!response.ok || typeof answer.code !== "string" || !answer.data) {
    return { error: "Syncing didn't work just now. It will try again with your next change." };
  }
  applySyncData(answer.data);
  return { code: answer.code };
}

// Syncs now with the saved code. A sync asked for while one is running
// runs again right after it, so no change is left behind.
async function syncNow() {
  const code = loadSyncCode();
  if (!syncSettings.url || !code) {
    return;
  }
  if (syncState.inFlight) {
    syncState.again = true;
    return syncState.inFlight;
  }
  syncState.inFlight = (async () => {
    const result = await sendSync(code);
    setSyncStatus(result.error || `Synced ✓ at ${syncTime()}`, { problem: Boolean(result.error) });
  })();
  await syncState.inFlight;
  syncState.inFlight = null;
  if (syncState.again) {
    syncState.again = false;
    await syncNow();
  }
}

// Called after anything synced is saved here.
function scheduleSync() {
  if (syncState.applying || !loadSyncCode()) {
    return;
  }
  clearTimeout(syncState.timer);
  syncState.timer = setTimeout(syncNow, syncSettings.delayMs);
}

// --- The 🔗 Sync dialog --------------------------------------------------

function renderSyncDialog() {
  const code = loadSyncCode();
  document.getElementById("sync-off").hidden = Boolean(code);
  document.getElementById("sync-on").hidden = !code;
  document.getElementById("sync-code-shown").textContent = code || "";
  const opener = document.getElementById("sync-open");
  opener.textContent = code ? "🔗 Synced" : "🔗 Sync";
  opener.classList.toggle("synced", Boolean(code));
}

async function startNewSync() {
  const button = document.getElementById("sync-start");
  button.disabled = true;
  setSyncStatus("Making your code…");
  const result = await sendSync(null);
  button.disabled = false;
  if (result.error) {
    setSyncStatus(result.error, { problem: true });
    return;
  }
  saveSyncCode(result.code);
  renderSyncDialog();
  setSyncStatus(`Synced ✓ at ${syncTime()}. Now enter this code on your other device.`);
}

async function joinSync(event) {
  event.preventDefault();
  const input = document.getElementById("sync-code-input");
  const code = normalizeSyncCode(input.value);
  if (!SYNC_CODE_PATTERN.test(code)) {
    setSyncStatus("A code looks like river-tiger-lamp-427: three words and three digits, from 🔗 Sync on your other device.", { problem: true });
    input.focus();
    return;
  }
  const button = document.getElementById("sync-join");
  button.disabled = true;
  setSyncStatus("Connecting…");
  const result = await sendSync(code);
  button.disabled = false;
  if (result.error) {
    setSyncStatus(result.error, { problem: true });
    if (result.unknownCode) {
      input.focus();
    }
    return;
  }
  saveSyncCode(code);
  input.value = "";
  renderSyncDialog();
  setSyncStatus(`Connected and synced ✓ at ${syncTime()}. Your progress, stars, and scenes from both devices are here now.`);
}

function stopSync() {
  saveSyncCode(null);
  renderSyncDialog();
  setSyncStatus("This device stopped syncing. Everything already here stays.");
}

function setUpSync() {
  const dialog = document.getElementById("sync-dialog");
  document.getElementById("sync-open").addEventListener("click", () => {
    renderSyncDialog();
    dialog.showModal();
  });
  document.getElementById("sync-close").addEventListener("click", () => dialog.close());
  document.getElementById("sync-start").addEventListener("click", startNewSync);
  document.getElementById("sync-join-form").addEventListener("submit", joinSync);
  document.getElementById("sync-stop").addEventListener("click", stopSync);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      syncNow();
    }
  });
  renderSyncDialog();
  syncNow();
}
