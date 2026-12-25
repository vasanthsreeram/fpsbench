#!/bin/bash
# The practice range for the paid decision models on OpenRouter, one after another, behind the spending limit.
# ITEM=KEYHOLDER_ID [INPUT=text|picture|both] [PICTURES=FOLDER] tools/range_openrouter.sh MODEL...
cd "$(dirname "$0")/.."; tools/budget_relay.py & R=$!; trap "kill $R" EXIT; sleep 1
# One small call first. If Keyholder asks for approval, this waits for it, up to ten minutes, before any run starts.
first=$(curl -s --max-time 620 http://127.0.0.1:18792/ -d "{\"model\":\"$1\",\"state\":\"The light is green.\",\"questions\":{\"go\":{\"type\":\"choice\",\"instructions\":\"May I go?\",\"criteria\":{\"yes\":\"Go\",\"no\":\"Stay\"}}}}")
case "$first" in *usage*cost*) ;; *) echo "not started: ${first:0:300}"; exit 1;; esac
for m in "$@"; do
  o=runs/range/$(basename "$m")-${INPUT:-text}; [ -e "$o/result.json" ] && { echo "$m: already done"; continue; }; mkdir -p "$o"
  ./build/fpsbench range --calls 48 --seed 1 --parallel 1 --pause-ms 1100 --provider systemone --endpoint http://127.0.0.1:18792/ --model "$m" --input ${INPUT:-text} ${PICTURES:+--pictures $PICTURES} --out-dir "$o" > "$o/log.txt" 2>&1
  # A run that was cut off says nothing about the model: drop its result, keep the log aside, and stop the queue.
  if grep -qE "stopped: |refused: |48 failed" "$o/log.txt"; then
    mkdir -p runs/_failed; mv "$o/log.txt" "runs/_failed/$(basename "$m")-$(date +%s).txt"; rm -f "$o/clicks.jsonl" "$o/result.json"; rmdir "$o"
    echo "$m: no result kept"; tail -n 1 "$(ls -t runs/_failed/* | head -1)" | cut -c1-300
    grep -qE "stopped: |refused: " "$(ls -t runs/_failed/* | head -1)" && exit 1; continue
  fi
  echo "time includes the way through Keyholder and OpenRouter" > "$o/note.txt"
  tail -n +7 "$o/log.txt" | cut -c1-300; tools/budget_relay.py spent
done
