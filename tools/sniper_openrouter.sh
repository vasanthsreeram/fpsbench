#!/bin/bash
# The sniper test for the paid decision models on OpenRouter, several at once, behind the spending limit.
# ITEM=KEYHOLDER_ID [A_MINUTE=55] [ROUNDS=4] tools/sniper_openrouter.sh angles:MODEL coords:MODEL text:MODEL ...
#   angles  three pictures, and the model says how far to turn
#   coords  three pictures with a grid, and the model names a column and a row
#   text    the person's angles as numbers, and the model says how far to turn
# These are separate tests, so each round has a folder of its own: runs/sniper/MODEL-angles and so on. A round is 52 calls or a few more.
# Pictures need `fpsbench site` from the same build, and frontend/scripts/view_server.mjs on it, at VIEW (default port 18793).
# BIN is the program, PORT the port of the relay, and OUT the folder for the rounds.
cd "$(dirname "$0")/.."; export VIEW=${VIEW:-http://127.0.0.1:18793/} PORT=${PORT:-18792} OUT=${OUT:-runs/sniper}
case "$*" in *angles:*|*coords:*)
  # The first picture opens the range, which can take a minute.
  curl -s --max-time 180 "$VIEW" -d '{"range":"sniper","yaw":0,"pitch":0,"zoom":8,"grid":true,"ago":[0],"frames":[[[36,0,84,1.57,36.1,0,84]]]}' | grep -q '"images":\["/9j' || { echo "not started: the view server gives no pictures of the sniper range"; exit 1; };;
esac
tools/budget_relay.py & R=$!; trap 'kill $R' EXIT; sleep 1
round() {
  i=${1%%:*} m=${1#*:}; o=$OUT/$(basename "$m" | tr : -)-$i$TAG
  case $i in angles) a="--input picture --pictures $VIEW";; coords) a="--input picture --coords --pictures $VIEW";; text) a="--input text";; *) echo "$1: say angles, coords or text"; return;; esac
  [ -e "$o/result.json" ] && { echo "$m ($i): already done"; return; }; mkdir -p "$o"
  ${BIN:-./build/fpsbench} sniper $a $ARGS --calls 50 --seed 1 --parallel 8 --slots "http://127.0.0.1:$PORT/slot" --provider systemone --endpoint "http://127.0.0.1:$PORT/" --model "$m" --out-dir "$o" > "$o/log.txt" 2>&1
  if grep -qE "stopped: |refused: |busy: |no picture|50 failed" "$o/log.txt" || [ ! -e "$o/result.json" ]; then
    # A round that was cut off says nothing about the model.
    mkdir -p "$OUT/../_failed"; f=$OUT/../_failed/sniper-$(basename "$o")-$(date +%s).txt; mv "$o/log.txt" "$f"; rm -f "$o/clicks.jsonl" "$o/result.json"; rmdir "$o"
    echo "$m ($i): no result kept: $(grep -A6 "First failure" "$f" | tr -d "\n" | cut -c1-260)"; return
  fi
  echo "answer time includes the way there and back over the network" > "$o/note.txt"
  sed -n 9p "$o/log.txt" | cut -c1-200
}
export -f round; printf "%s\n" "$@" | xargs -P "${ROUNDS:-4}" -I{} bash -c "round '{}'"
tools/budget_relay.py spent
