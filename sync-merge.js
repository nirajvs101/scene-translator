// How two devices' saved data combine when syncing. The app (sync.js) and
// the grader server (grader-worker/worker.js) both use this, so they always
// agree. Synced data is { history, bestStars, scenes, deletedScenes, streak }:
// - history: saved runs (progress.js); the same run keeps its newest version.
// - bestStars: { "sceneId:from-to": stars }; the higher count wins.
// - scenes: custom scenes and clips; a scene deleted on any device
//   (deletedScenes lists their ids) stays deleted everywhere.
// - streak: { lastDay, count }; the most recent practice wins.

const MAX_SYNCED_RUNS = 300;
const MAX_DELETED_SCENES = 500;

const asList = (value) => (Array.isArray(value) ? value : []);
const asObject = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});

function mergeHistory(first, second) {
  const byId = new Map();
  for (const run of [...asList(first), ...asList(second)]) {
    if (!run || typeof run.id !== "string" || !Number.isFinite(run.updated)) {
      continue;
    }
    const kept = byId.get(run.id);
    if (!kept || run.updated > kept.updated) {
      byId.set(run.id, run);
    }
  }
  return [...byId.values()].sort((one, other) => one.updated - other.updated).slice(-MAX_SYNCED_RUNS);
}

function mergeBestStars(first, second) {
  const merged = { ...asObject(first) };
  for (const [key, stars] of Object.entries(asObject(second))) {
    if (Number.isInteger(stars) && !(merged[key] >= stars)) {
      merged[key] = stars;
    }
  }
  return merged;
}

function mergeScenes(first, second, deleted) {
  const gone = new Set(deleted);
  const byId = new Map();
  for (const scene of [...asList(first), ...asList(second)]) {
    if (scene && typeof scene.id === "string" && !gone.has(scene.id) && !byId.has(scene.id)) {
      byId.set(scene.id, scene);
    }
  }
  return [...byId.values()];
}

function mergeStreak(first, second) {
  const usable = [first, second].filter((streak) => streak && Number.isInteger(streak.lastDay) && Number.isInteger(streak.count));
  if (usable.length === 0) {
    return null;
  }
  return usable.reduce((best, streak) =>
    streak.lastDay > best.lastDay || (streak.lastDay === best.lastDay && streak.count > best.count) ? streak : best,
  );
}

function mergeSyncData(first, second) {
  const one = asObject(first);
  const other = asObject(second);
  const deletedScenes = [...new Set([...asList(one.deletedScenes), ...asList(other.deletedScenes)])]
    .filter((id) => typeof id === "string")
    .slice(-MAX_DELETED_SCENES);
  return {
    history: mergeHistory(one.history, other.history),
    bestStars: mergeBestStars(one.bestStars, other.bestStars),
    scenes: mergeScenes(one.scenes, other.scenes, deletedScenes),
    deletedScenes,
    streak: mergeStreak(one.streak, other.streak),
  };
}

if (typeof module !== "undefined") {
  module.exports = { mergeSyncData };
}
