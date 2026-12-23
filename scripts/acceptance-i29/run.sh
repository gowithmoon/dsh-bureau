#!/usr/bin/env bash
set -euo pipefail
here=$(cd -- "$(dirname -- "$0")" && pwd)
bundle=$(realpath -- "${1:-$here/../..}")
test -f "$bundle/dist/host.js"
run=$(mktemp -d /tmp/bureau-i29.XXXXXXXX)
printf "Evidence: %s
" "$run"
exec timeout --kill-after=5 90 unshare -Urn -- bash "$here/isolated.sh" "$here" "$run" "$bundle"
