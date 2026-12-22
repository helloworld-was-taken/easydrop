#!/usr/bin/env bash
# Run the signaling server and the web app together for development.
#
#   ./scripts/dev.sh
#
# The web app runs on http://localhost:5173 and proxies /ws and /healthz to
# the server on http://localhost:3000, so the browser stays on one origin.

set -euo pipefail

cd "$(dirname "$0")/.."

npm run dev:server &
server_pid=$!

cleanup() {
  kill "$server_pid" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

npm run dev:web
