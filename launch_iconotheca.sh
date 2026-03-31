#!/bin/bash
# Iconotheca launcher — starts server.js (public site + APIs) and opens the browser
set -e

# Check node is available
if ! command -v node &>/dev/null; then
  echo "ERROR: Node.js is not installed."
  echo "Install from https://nodejs.org/ and try again."
  exit 1
fi

PORT=${PORT:-8000}
echo ""
echo "  Starting Iconotheca on http://localhost:$PORT"
echo "  Press Ctrl+C to stop."
echo ""

# Open browser after short delay (background)
(sleep 1.5 && open "http://localhost:$PORT") &

node "$(dirname "$0")/server.js"
