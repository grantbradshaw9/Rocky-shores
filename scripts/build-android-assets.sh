#!/bin/bash
# Game sources -> android/app/src/main/assets/index.html
set -e
cd "$(dirname "$0")/.."
bash game/build.sh
node scripts/android-page.js
