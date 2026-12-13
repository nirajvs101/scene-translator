#!/usr/bin/env bash
# Publishes the app files (and nothing else) to the gh-pages branch, which
# GitHub Pages serves. The project itself lives on main in the same repo.
set -euo pipefail

SITE_REPO="https://github.com/nirajvs101/scene-translator.git"
SITE_URL="https://nirajvs101.github.io/scene-translator/"
APP_FILES=(index.html style.css app.js scene.js doctor-scene.js directions-scene.js train-scene.js character-names.js scoring.js punctuation.js language-picker.js scene-search.js custom-scene.js clip-scene.js ai-voices.js voice-worker.js speak.js ai-grader.js greeting-wall.js word-of-the-day.js streak.js celebrate.js practice.js progress.js review.js missed-words.js sync-merge.js sync.js settings.js shortcuts.js tour.js manifest.webmanifest icon.svg icon-192.png icon-512.png apple-touch-icon.png preview.png)

cd "$(dirname "$0")"
source_commit=$(git rev-parse --short HEAD)
work_dir=$(mktemp -d)
trap 'rm -rf "$work_dir"' EXIT

git clone --quiet --branch gh-pages --single-branch "$SITE_REPO" "$work_dir" 2>/dev/null
cp "${APP_FILES[@]}" "$work_dir"/
cd "$work_dir"

# Browsers may keep old copies of files for a while, and a new page running an
# old script breaks (a button with nothing behind it). So the published page
# asks for each file with a fingerprint of its contents (practice.js?v=1a2b3c4d):
# a changed file gets a new address and is always fetched fresh.
fingerprint() { shasum "$1" | cut -c1-8; }
sed -i '' "s|new Worker(\"voice-worker.js\"|new Worker(\"voice-worker.js?v=$(fingerprint voice-worker.js)\"|" ai-voices.js
for file in "${APP_FILES[@]}"; do
  if [[ "$file" != index.html ]]; then
    sed -i '' -E "s#(src|href)=\"$file\"#\1=\"$file?v=$(fingerprint "$file")\"#" index.html
  fi
done
git add "${APP_FILES[@]}"
if git diff --cached --quiet; then
  echo "Site is already up to date: $SITE_URL"
  exit 0
fi
git commit --quiet -m "Deploy app from commit $source_commit"
git push --quiet origin HEAD:gh-pages
echo "Deployed. Live in about a minute at: $SITE_URL"
