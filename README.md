# fpsbench

A benchmark for decision models, written in [Blood](https://github.com/anomalyco/blood). Five players
fight in a small 3D arena where every match can be repeated exactly. Models are tested in three ways:

- **The quiz** (`fpsbench exam`) freezes moments from bot matches and asks a model what to do next.
  The engine plays every option out 64 times, so it knows how good each one is. Nobody labels
  anything, and a new seed makes questions that no model has seen.
- **Live matches** (`fpsbench match`) let a model play in real time, where being slow costs lives.
- **The practice range** (`fpsbench range`) makes the model aim by itself. Three targets pop up, one
  color is called, and the model picks how far to turn and how high to aim. The targets move on for
  as long as it thinks, so a hit takes good aim, a fast answer and a guess at where the target will be.

This is a rewrite of the Rust version, which is on the `main` branch.

Latest results: [results/leaderboard.md](results/leaderboard.md).

## Start

    blood build -o build/fpsbench
    ./build/fpsbench match --duration 60 --seed 7 --replay --out-dir runs/demo
    ./build/fpsbench exam --questions 200 --seed 1 --quiz bench/quiz-1

Without `--model`, `exam` only makes the quiz and shows what simple players score.

## Test a model

    ./build/fpsbench exam --questions 200 --seed 1 --quiz bench/quiz-1 \
        --provider openai --endpoint URL --model gpt-6-luna --input text --out-dir runs/exam/luna-text

`--provider` is the shape of the request: `openai` (Decisions API), `gemini` (Gemini Decisions) or
`systemone` (D1 and others behind MLX-VLM or SGLang). `--input` is `text`, `picture` or `both`.
Add `--resume` to ask only the questions that failed last time.
`--kh-item ID` sends the request through Keyholder, so no key is ever in a file or on a command line.
`tools/kh_relay.py` does that for a computer without Keyholder.

The range takes the same options:

    ./build/fpsbench range --calls 48 --seed 1 --provider openai --endpoint URL --model gpt-6-luna --out-dir runs/range/luna-text

    tools/exam_all.sh NAME=PROVIDER,ENDPOINT,MODEL,INPUT,PARALLEL ...     several models at once
    tools/live_matches.py NAME BRIDGE_PORT MODEL                          five real-time matches
    tools/leaderboard.py                                                  the table in results/

For live matches, `scripts/intent_bridge.py` turns a model's answers into plans such as "fight" or
"go to where I last saw an enemy". The game does the aiming, so this measures decisions, not reflexes.

## Read the scores

- **Decision**: 0 is what picking at random gets, 100 is always picking the best option.
- **Survival and kill forecast**: how well the model's percentages match what happened in 64 plays.
  0 is always saying the average, 100 is perfect, and below 0 is worse than saying the average.
- **Habit**: the best score of a player that ignores the details and always does the same thing. A
  model has to beat this to show that it reads the situation. It is picked after seeing the answers,
  so it flatters itself a little.
- What "best" means depends on how the bots and the reference player behave. It is the right answer
  for this arena, not for every shooter.

## Watch a match

    (cd frontend && npm ci && npm run build)
    python3 web/server.py                                  then open http://127.0.0.1:8765

It lists every match under `runs/` that was played with `--replay`. `--stream-port 8080` shows a running match in
the browser, and `--broadcast` records 1080p.

## Checks

    blood test                                             14 tests
    tools/compare.py RUST_BINARY BLOOD_BINARY              112 matches against the original in Rust
    tools/compare_models.py RUST_BINARY BLOOD_BINARY       what models are asked, against the original

The matches come out identical to the last digit, except for measured times. Pictures are
only drawn when somebody looks at them, and `exam` and `range` are new.
