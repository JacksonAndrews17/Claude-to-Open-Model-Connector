#!/usr/bin/env bash
# Tries larger models on a borrowed or rented GPU machine. Steps for people are in docs/larger-models.md.
#   RunPod        run it as it is. The machine deletes itself at the end
#   Google Cloud  --google, started by scripts/google-test.sh, which also deletes the machine
#   Kaggle        --kaggle, started by scripts/kaggle-test.ipynb. Free, and nothing to delete
#
# It tries the 40 contracts, and then the jobs in fixtures/work-2, which no larger model has seen: all five kinds of work through steps,
# files that try to trick the model, speed and memory. SET=1 in front of the command uses the first set,
# which also has private details. Every file is invented. The model app listens inside the machine and never on the internet.
# On your own computer, --local skips the setup and the deletion:  bash scripts/cloud-test.sh --local qwen3.5:4b
# A local run keeps its answers in build/work-tests. Run the same command again to go on after a stop.
# TRY=1 in front of the command uses one file of each kind, to see that everything works. Those figures are not results.
# VERSION is the version of Halfdoor that is tested, as a full commit number or a tag. MARKING takes only the marking scripts from another one.
# All three places test the same one, so that models can be compared. --local tests the files that are there.
set -u
VERSION=${VERSION:-45f9874f5a8e7fc72c20cf51f67b7f65c1de2a11} MARKING=${MARKING:-} SET=${SET:-2}   # Becomes v1.0.0 once that is released. Models are asked in the same way in both.
export HOME="${HOME:-/root}"   # Not set when Google starts this at boot, and Ollama needs it.
TRY=${TRY:+--files 1}
LIMIT_MINUTES=130    # The machine is deleted after this, finished or not. What there is by then is shown first.
READ_MINUTES=15      # Time to copy the results once finished.
OLLAMA_VERSION=0.40.26
NODE_VERSION=24.22.1
NODE_SHA=6c172a9ab6718f7b801fb5a7bd486af2ee5e32758086a04b84fcce2aa77095e6
REPO=https://github.com/JacksonAndrews17/Halfdoor.git

LOCAL=0; [ "${1:-}" = "--local" ] && { LOCAL=1; shift; }
PLACE=runpod STAGE=main DEFAULT="qwen3.5:27b qwen3.5:35b qwen3.5:122b"
case "${1:-}" in
  --detached) STAGE=run; shift ;;
  --google) PLACE=google STAGE=run DEFAULT=qwen3.5:122b; shift ;;
  --kaggle) PLACE=kaggle STAGE=run DEFAULT="qwen3.5:35b qwen3.5:27b"; shift ;;
esac
MODELS="${*:-$DEFAULT}"
say() { printf '%s  %s\n' "$(date +%H:%M:%S)" "$*"; }

delete_machine() {
  say "Deleting this machine."
  runpodctl pod delete "$RUNPOD_POD_ID" || runpodctl remove pod "$RUNPOD_POD_ID" || runpodctl pod stop "$RUNPOD_POD_ID"
  sleep 60
  say "IT IS STILL RUNNING. Delete it yourself on the RunPod website, under Pods, or it keeps charging."
}

score() { # model, folder with the scripts
  say "Testing $1"
  local how="--set $SET" keep
  grep -q -- '--route' "$2/scripts/work-test.ts" && how="$how --route steps"
  # Answers to other files, or from another version, must never be mixed in.
  keep="$KEEP/$(echo "$1" | tr ':/' '__')-set$SET-$(git -C "$2" log -1 --format=%h)${TRY:+-try}"
  curl -sf -m 1200 http://127.0.0.1:11434/api/generate -d "{\"model\":\"$1\",\"keep_alive\":\"30m\"}" >/dev/null || { say "$1 did not load"; return; }
  [ -n "${TESTED:-}" ] && echo "$TESTED" | tee -a "$OUT/$(echo "$1" | tr ':/' '__').txt"
  ollama ps | tee -a "$OUT/$(echo "$1" | tr ':/' '__').txt"   # Says so if part of it had to run without the graphics card.
  [ "$PLACE" = kaggle ] && echo "The speed below is that of two T4 cards on Kaggle. It says nothing about a home computer." | tee -a "$OUT/$(echo "$1" | tr ':/' '__').txt"
  node "$2/scripts/bench.ts" --model "$1" --parallel "${BENCH_PARALLEL:-$PARALLEL}" ${TRY:---files 40} --context 8192 --quote --misses 2>&1 | tee -a "$OUT/$(echo "$1" | tr ':/' '__').txt"
  (cd "$2" && node scripts/work-test.ts --model "$1" --parallel "$PARALLEL" --context 8192 --misses $TRY $how --keep "$keep") 2>&1 | tee -a "$OUT/$(echo "$1" | tr ':/' '__').txt"
  curl -s http://127.0.0.1:11434/api/generate -d "{\"model\":\"$1\",\"keep_alive\":0}" >/dev/null
}

show() {
  echo; echo "===== COPY FROM HERE ====="
  for f in "$OUT"/*.txt; do [ -f "$f" ] && { echo "--- $(basename "$f" .txt)"; cat "$f"; }; done
  echo "===== TO HERE ====="
}

if [ $LOCAL = 1 ]; then
  HERE=$(cd "$(dirname "$0")/.." && pwd); OUT=$(mktemp -d); KEEP=$HERE/build/work-tests; PARALLEL=1 BENCH_PARALLEL=4; export NODE_NO_WARNINGS=1
  for m in $MODELS; do score "$m" "$HERE"; done
  show; exit
fi

OUT=/root/results; KEEP=/root/answers; PARALLEL=4; LOG=/root/cloud-test.log; WORK=/root
if [ $PLACE = kaggle ]; then
  # Only /kaggle/working is kept, and it is too small for the models.
  WORK=/tmp/halfdoor-test; OUT=/kaggle/working/results; KEEP=/kaggle/working/answers; PARALLEL=2
  [ "$(nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits 2>/dev/null | awk '$1>=14000' | wc -l)" -ge 2 ] || { say "This needs both T4 cards. In the notebook, open Settings, Accelerator, and pick GPU T4 x2. Then start again."; exit 1; }
  curl -sf -m 20 -o /dev/null https://github.com || { say "There is no internet. In the notebook, open Settings and turn Internet on. Then start again."; exit 1; }
fi
mkdir -p "$WORK" "$OUT"
if [ $PLACE != runpod ]; then
  free=$(df -Pk "$WORK" | awk 'NR==2{print int($4/1000000)}'); need=$([ $PLACE = google ] && echo 110 || echo 35)
  [ "$free" -ge "$need" ] || { say "This needs $need GB of free disk space and has $free GB. Nothing was started."; exit 1; }
fi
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
failed() { say "Setup failed at line $1."; [ $PLACE = runpod ] || exit 1; say "This machine deletes itself in 5 minutes."; sleep 300; delete_machine; }
trap 'failed $LINENO' ERR
say "Installing"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq || true   # A list that is not needed here may fail.
apt-get -o DPkg::Lock::Timeout=300 install -y -qq zstd lshw git curl xz-utils ca-certificates >/dev/null
curl -fsSL -o /tmp/node.tar.xz "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-linux-x64.tar.xz"
echo "$NODE_SHA  /tmp/node.tar.xz" | sha256sum -c -
mkdir -p /opt/node && tar -xJf /tmp/node.tar.xz -C /opt/node --strip-components=1; export PATH=/opt/node/bin:$PATH NODE_NO_WARNINGS=1
curl -fsSL https://ollama.com/install.sh | OLLAMA_VERSION=$OLLAMA_VERSION sh
git clone -q --depth 1 "$REPO" $WORK/halfdoor
if [ -n "$VERSION" ]; then git -C $WORK/halfdoor fetch -q --depth 1 origin "$VERSION"; git -C $WORK/halfdoor checkout -q --detach FETCH_HEAD; fi
TESTED="Halfdoor version tested: $(git -C $WORK/halfdoor log -1 --format='%h, %cs')"
if [ -n "$MARKING" ]; then
  git -C $WORK/halfdoor fetch -q --depth 1 origin "$MARKING"; git -C $WORK/halfdoor checkout -q "$MARKING" -- scripts/work-test.ts scripts/work-score.ts
  TESTED="$TESTED. Marked by the scripts of $(git -C $WORK/halfdoor log -1 --format=%h "$MARKING")"
fi
TESTED="$TESTED. Files: set $SET of fixtures/work"
# Older marking scripts know only one way of asking, and don't name it.
grep -q -- '--route' "$WORK/halfdoor/scripts/work-test.ts" 2>/dev/null || TESTED="$TESTED. Work asked for as plain jobs, not through steps"
say "$TESTED"
(cd $WORK/halfdoor && npm ci --silent)
# The small model for private details, which only the first set has. Without it the test still runs, and says that it was not there.
[ "$SET" != 1 ] || (cd $WORK/halfdoor && PIP_BREAK_SYSTEM_PACKAGES=1 python3 -m pip install -q onnx==1.24.0 numpy && python3 scripts/specialist-model.py) >$WORK/specialist.log 2>&1 || say "The small model for private details could not be made."
# The installer may have started one of its own, with other settings.
if command -v systemctl >/dev/null; then systemctl disable --now ollama >/dev/null 2>&1 || true; fi
pkill -x ollama || true
OLLAMA_HOST=127.0.0.1:11434 OLLAMA_NO_CLOUD=1 OLLAMA_NUM_PARALLEL=$PARALLEL OLLAMA_CONTEXT_LENGTH=8192 OLLAMA_MODELS=$WORK/models OLLAMA_LOAD_TIMEOUT=20m nohup ollama serve >$WORK/ollama.log 2>&1 &
export OLLAMA_HOST=127.0.0.1:11434
for _ in $(seq 60); do curl -sf http://127.0.0.1:11434/api/version && break; sleep 1; done; echo
trap - ERR; set +eE

fetch() { ollama pull "$1" >/dev/null 2>&1 && touch "/tmp/ready-$1" || touch "/tmp/failed-$1"; }
rm -f /tmp/ready-* /tmp/failed-*
# Downloads carry on while an earlier model is being tested. Kaggle has less disk space, so there it is one model at a time.
[ $PLACE = kaggle ] || { for m in $MODELS; do fetch "$m"; done & }
for m in $MODELS; do
  say "Waiting for $m to download"
  [ $PLACE = kaggle ] && fetch "$m"
  until [ -e "/tmp/ready-$m" ] || [ -e "/tmp/failed-$m" ]; do sleep 5; done
  if [ -e "/tmp/ready-$m" ]; then score "$m" $WORK/halfdoor; else say "$m could not be downloaded"; fi
  [ $PLACE = kaggle ] && ollama rm "$m" >/dev/null 2>&1
done
show
if [ $PLACE != runpod ]; then pkill -x ollama; say "Finished."; exit 0; fi
say "Finished. Copy the results now. This machine deletes itself in $READ_MINUTES minutes."
sleep $((READ_MINUTES * 60)); delete_machine
