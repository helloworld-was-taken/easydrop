#!/usr/bin/env bash
# A quick check that the built server answers.
#
#   npm run build && ./scripts/smoke-test.sh

set -euo pipefail

PORT="${PORT:-3000}"
BASE="http://127.0.0.1:${PORT}"

echo "checking ${BASE}/healthz"
if ! curl --fail --silent "${BASE}/healthz"; then
  echo "the server is not answering on ${BASE}" >&2
  exit 1
fi

echo
echo "ok"
