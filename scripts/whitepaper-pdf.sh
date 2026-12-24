#!/bin/sh
# Print the whitepaper page to public/robomesh-whitepaper.pdf. Run it after changing the paper.
# Needs Google Chrome or Chromium 131 or newer, and the site running (npm run dev).
set -eu
cd "$(dirname "$0")/.."
chrome=${CHROME:-$(command -v google-chrome || command -v chromium || command -v chromium-browser)}
url=${1:-http://localhost:3000/whitepaper/}
curl -sf -o /dev/null "$url" || { echo "Nothing answers at $url. Start the site with: npm run dev" >&2; exit 1; }
"$chrome" --headless --disable-gpu --no-pdf-header-footer --virtual-time-budget=8000 \
  --print-to-pdf="$PWD/public/robomesh-whitepaper.pdf" "$url"
