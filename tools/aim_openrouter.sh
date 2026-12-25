#!/bin/bash
# Version 2 of the range for the paid decision models on OpenRouter, several at once, behind the spending limit.
# ITEM=KEYHOLDER_ID [A_MINUTE=55] [ROUNDS=4] tools/aim_openrouter.sh text:MODEL picture:MODEL ...
# DIR=still ARGS=--still is the round where nothing moves, and TAG=-half ARGS="--react 500" gives half a second to answer.
# Pictures need frontend/scripts/view_server.mjs on port 18793. All rounds share one relay, which spreads the calls over the minute.
cd "$(dirname "$0")/.."; tools/budget_relay.py & R=$!; trap "kill $R" EXIT; sleep 1
case "$*" in *picture:*|*both:*)
  curl -s --max-time 60 http://127.0.0.1:18793/ -d "{\"yaw\":0,\"pitch\":0,\"zoom\":1,\"sniper\":false,\"frames\":[[[14,0,14,1.57,14.2,0,14],[8,2,19,1.57,8.2,2,19],[12,4.7,24,1.57,12.2,4.7,24]]]}" | grep -q "\"images\":\[\"/9j" || { echo "not started: the view server gives no pictures"; exit 1; };;
esac
round() {
  i=${1%%:*} m=${1#*:}; o=runs/${DIR:-aim}/$(basename "$m" | tr : -)-$i$TAG
  [ -e "$o/result.json" ] && { echo "$m ($i): already done"; return; }; mkdir -p "$o"
  ${BIN:-./build/fpsbench} aim $ARGS --calls $(case $ARGS in *--still*) echo 50;; *) echo 40;; esac) --seed 1 --parallel 8 --slots http://127.0.0.1:18792/slot --provider systemone --endpoint http://127.0.0.1:18792/ --model "$m" --input "$i" --pictures http://127.0.0.1:18793/ --out-dir "$o" > "$o/log.txt" 2>&1
  if grep -qE "stopped: |refused: |busy: |no picture|[45]0 failed" "$o/log.txt" || [ ! -e "$o/result.json" ]; then
    # A round that was cut off says nothing about the model.
    mkdir -p runs/_failed; f=runs/_failed/aim-$(basename "$o")-$(date +%s).txt; mv "$o/log.txt" "$f"; rm -f "$o/clicks.jsonl" "$o/result.json"; rmdir "$o"
    echo "$m ($i): no result kept: $(grep -A6 "First failure" "$f" | tr -d "\n" | cut -c1-260)"; return
  fi
  echo "answer time includes the way there and back over the network" > "$o/note.txt"
  sed -n 7p "$o/log.txt" | cut -c1-200
}
export -f round; printf "%s\n" "$@" | xargs -P "${ROUNDS:-4}" -I{} bash -c "round '{}'"
tools/budget_relay.py spent
