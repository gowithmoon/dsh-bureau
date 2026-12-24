#!/usr/bin/env bash
set -euo pipefail
here=$1 run=$2 bundle=$3
ip link set lo up
test "$(ip -o link show | wc -l)" -eq 1; test -z "$(ip route)"
cd "$run"
mkdir -p home tmp workspace direct
export ACCEPTANCE_ROOT="$run"
export HOME="$run/home" DSH_HOME="$run/dsh" DSH_AGENTS_HOME="$run/agents" TMPDIR="$run/tmp"
export XDG_CONFIG_HOME="$run/config" XDG_CACHE_HOME="$run/cache" XDG_DATA_HOME="$run/data" XDG_STATE_HOME="$run/state"
unset DSH_PROFILE DSH_PROFILE_DIR DSH_WEB_URL DSH_INSTALL_DIR HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy
export NO_PROXY=127.0.0.1 no_proxy=127.0.0.1
umask 077
cp -- "$here/fixture.mjs" "$run/fixture.mjs"
if [[ ${CHECK_I51:-} == 1 ]]; then cp -- "$here/fake-mcp.mjs" "$run/fake-mcp.mjs"; fi
node -e 'process.stdout.write(JSON.stringify([{insert:[{id:"bureau",name:process.argv[1]+"/dist/host.js",config:{}},{id:"i29-fixture",name:process.argv[2]+"/fixture.mjs",config:{}}]}]))' "$bundle" "$run" > patch.yml
pid=
cleanup() { if [[ -n $pid ]]; then kill "$pid" 2>/dev/null || :; wait "$pid" 2>/dev/null || :; fi; }
trap cleanup EXIT
trap 'exit 143' TERM INT
phases=(pending recovered confirm)
if [[ ${CHECK_I51:-} == 1 ]]; then phases=(boundaries); fi
for phase in "${phases[@]}"; do
  export HOST_LOG="$run/host-$phase.log" PHASE="$phase"
  dsh --profile bureau-i29-test --from-default-profile web --patch "$run/patch.yml" --no-open --host 127.0.0.1 --port 0 > "$HOST_LOG" 2>&1 &
  pid=$!
  node "$here/check.mjs" 2>&1 | tee "$run/$phase.log"
  if [[ $phase == pending ]]; then kill -KILL "$pid"; wait "$pid" 2>/dev/null || :; else cleanup; fi
  pid=
done
