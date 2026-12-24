#!/usr/bin/env bash
# Gives several models the same quiz: tools/exam_all.sh NAME=PROVIDER,ENDPOINT,MODEL,INPUT,PARALLEL ...
# The answers go to runs/exam/NAME. Models run at the same time, except those behind one local address.
set -euo pipefail
cd "$(dirname "$0")/.."
QUIZ="${QUIZ:-bench/quiz-1}" SEED="${SEED:-1}" QUESTIONS="${QUESTIONS:-200}"
one() {
  local name="${1%%=*}" provider endpoint model input parallel
  IFS=, read -r provider endpoint model input parallel <<<"${1#*=}"
  mkdir -p "runs/exam/$name"
  if ./build/fpsbench exam --questions "$QUESTIONS" --seed "$SEED" --quiz "$QUIZ" --provider "$provider" --endpoint "$endpoint" \
      --model "$model" --input "$input" --parallel "$parallel" --out-dir "runs/exam/$name" >"runs/exam/$name/log.txt" 2>&1
  then grep -F "$model" "runs/exam/$name/log.txt" || true; grep "First failure" "runs/exam/$name/log.txt" || true
  else echo "FAILED TO RUN $name: $(tail -n 2 "runs/exam/$name/log.txt")"; fi
}
for m in "$@"; do one "$m" & done
wait
