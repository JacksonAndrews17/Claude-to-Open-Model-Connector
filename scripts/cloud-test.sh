#!/usr/bin/env bash
# Tries larger models on a rented GPU machine, then deletes the machine. Made for a RunPod Pod.
#
# It tries the 40 contracts, and then the jobs in fixtures/work: all five kinds of work, missed private details, files that
# try to trick the model, speed and memory. Every file is invented. The model app listens inside the machine and never on the internet.
# On your own computer, --local skips the setup and the deletion:  bash scripts/cloud-test.sh --local qwen3.5:4b
# A local run keeps its answers in build/work-tests. Run the same command again to go on after a stop.
set -u
LIMIT_MINUTES=130    # The machine is deleted after this, finished or not. What there is by then is shown first.
READ_MINUTES=15      # Time to copy the results once finished.
OLLAMA_VERSION=0.40.26
NODE_VERSION=24.22.1
NODE_SHA=6c172a9ab6718f7b801fb5a7bd486af2ee5e32758086a04b84fcce2aa77095e6
REPO=https://github.com/JacksonAndrews17/Halfdoor.git

LOCAL=0; [ "${1:-}" = "--local" ] && { LOCAL=1; shift; }
STAGE=main; [ "${1:-}" = "--detached" ] && { STAGE=run; shift; }
MODELS="${*:-qwen3.5:27b qwen3.5:35b qwen3.5:122b}"
say() { printf '%s  %s\n' "$(date +%H:%M:%S)" "$*"; }

delete_machine() {
  say "Deleting this machine."
  runpodctl pod delete "$RUNPOD_POD_ID" || runpodctl remove pod "$RUNPOD_POD_ID" || runpodctl pod stop "$RUNPOD_POD_ID"
  sleep 60
  say "IT IS STILL RUNNING. Delete it yourself on the RunPod website, under Pods, or it keeps charging."
}

score() { # model, folder with the scripts
  say "Testing $1"
  curl -sf -m 600 http://127.0.0.1:11434/api/generate -d "{\"model\":\"$1\",\"keep_alive\":\"30m\"}" >/dev/null || { say "$1 did not load"; return; }
  ollama ps
  node "$2/scripts/bench.ts" --model "$1" --parallel 4 --files 40 --context 8192 --quote --misses 2>&1 | tee -a "$OUT/$(echo "$1" | tr ':/' '__').txt"
  (cd "$2" && node scripts/work-test.ts --model "$1" --parallel "$PARALLEL" --context 8192 --misses --keep "$KEEP/$(echo "$1" | tr ':/' '__')") 2>&1 | tee -a "$OUT/$(echo "$1" | tr ':/' '__').txt"
  curl -s http://127.0.0.1:11434/api/generate -d "{\"model\":\"$1\",\"keep_alive\":0}" >/dev/null
}

show() {
  echo; echo "===== COPY FROM HERE ====="
  for f in "$OUT"/*.txt; do [ -f "$f" ] && { echo "--- $(basename "$f" .txt)"; cat "$f"; }; done
  echo "===== TO HERE ====="
}

if [ $LOCAL = 1 ]; then
  HERE=$(cd "$(dirname "$0")/.." && pwd); OUT=$(mktemp -d); KEEP=$HERE/build/work-tests; PARALLEL=1; export NODE_NO_WARNINGS=1
  for m in $MODELS; do score "$m" "$HERE"; done
  show; exit
fi

OUT=/root/results; KEEP=/root/answers; PARALLEL=4; LOG=/root/cloud-test.log
if [ $STAGE = main ]; then
  # Checks first, while it costs almost nothing.
  command -v runpodctl >/dev/null && [ -n "${RUNPOD_POD_ID:-}" ] || { say "This machine cannot delete itself, so nothing was started. Delete it on the RunPod website."; exit 1; }
  gpu=$(nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits | head -1)
  [ "${gpu:-0}" -ge 90000 ] || { say "This needs a GPU with 96 GB. This one has ${gpu:-0} MB. Nothing was started. Delete the machine and pick RTX PRO 6000."; exit 1; }
  free=$(df -Pk /root | awk 'NR==2{print int($4/1000000)}')
  [ "$free" -ge 150 ] || { say "This needs 150 GB free on the container disk and has $free GB. Nothing was started. Delete the machine and set the container disk to 200 GB."; exit 1; }
  mkdir -p "$OUT"
  # Detached, so closing the browser tab stops neither the test nor the deletion.
  nohup bash -c "OUT=$OUT; $(declare -f say show delete_machine); sleep $(((LIMIT_MINUTES - READ_MINUTES) * 60)); say 'Time is nearly up. These are the results so far.'; show; sleep $((READ_MINUTES * 60)); delete_machine" >>"$LOG" 2>&1 &
  nohup bash "$0" --detached $MODELS >>"$LOG" 2>&1 &
  say "Started. This machine deletes itself after $LIMIT_MINUTES minutes at the latest. You can close this tab and come back."
  say "To look again later, run:  tail -n 200 -f $LOG"
  exec tail -n 200 -f "$LOG"
fi

set -eE
trap 'say "Setup failed at line $LINENO. This machine deletes itself in 5 minutes."; sleep 300; delete_machine' ERR
say "Installing"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq && apt-get install -y -qq zstd lshw git curl xz-utils ca-certificates >/dev/null
curl -fsSL -o /tmp/node.tar.xz "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-linux-x64.tar.xz"
echo "$NODE_SHA  /tmp/node.tar.xz" | sha256sum -c -
mkdir -p /opt/node && tar -xJf /tmp/node.tar.xz -C /opt/node --strip-components=1; export PATH=/opt/node/bin:$PATH NODE_NO_WARNINGS=1
curl -fsSL https://ollama.com/install.sh | OLLAMA_VERSION=$OLLAMA_VERSION sh
git clone -q --depth 1 "$REPO" /root/halfdoor; (cd /root/halfdoor && npm ci --silent)
# The small model for private details. Without it the test still runs, and says that it was not there.
(cd /root/halfdoor && pip install -q onnx==1.24.0 numpy && python scripts/specialist-model.py) >/root/specialist.log 2>&1 || say "The small model for private details could not be made."
pkill -x ollama || true
OLLAMA_HOST=127.0.0.1:11434 OLLAMA_NO_CLOUD=1 OLLAMA_NUM_PARALLEL=4 OLLAMA_CONTEXT_LENGTH=8192 OLLAMA_MODELS=/root/models nohup ollama serve >/root/ollama.log 2>&1 &
export OLLAMA_HOST=127.0.0.1:11434
for _ in $(seq 60); do curl -sf http://127.0.0.1:11434/api/version && break; sleep 1; done; echo
trap - ERR; set +eE

# Downloads carry on while an earlier model is being tested.
for m in $MODELS; do ollama pull "$m" >/dev/null 2>&1 && touch "/tmp/ready-$m" || touch "/tmp/failed-$m"; done &
for m in $MODELS; do
  say "Waiting for $m to download"
  until [ -e "/tmp/ready-$m" ] || [ -e "/tmp/failed-$m" ]; do sleep 5; done
  if [ -e "/tmp/ready-$m" ]; then score "$m" /root/halfdoor; else say "$m could not be downloaded"; fi
done
show
say "Finished. Copy the results now. This machine deletes itself in $READ_MINUTES minutes."
sleep $((READ_MINUTES * 60)); delete_machine
