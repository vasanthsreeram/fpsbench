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

This is a rewrite of the Rust version, which is on the `rust` branch.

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

How the range works, what models see and its known weak points: [docs/range.md](docs/range.md).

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

## See the results

    (cd frontend && npm ci && npm run build)
    ./build/fpsbench site                                  then open http://127.0.0.1:8790

A local website, served by Blood: pick a model and it plays in the 3D arena right away, on the range or in a
match. Each shot can be clicked. Range runs are played again from the saved clicks, so they need no replay file
(add `--replay` if you want one for `film`). Matches need `--replay`. New runs show up by themselves. For other
devices, use `--host ADDRESS --allow IP,IP`. While a match runs, `--stream-port 8080` shows it in the browser.

## Make a video

    ./build/fpsbench film runs/live/d1-omni-2b/seed2/replay.json --out-file match.mp4

This draws any replay as a 1080p video at 60 pictures a second, in Blood, and hands the pictures to
`ffmpeg`. In a match it follows the player that a model controls, and on the range it looks through
its eyes. It draws about 75 pictures a second on a MacBook (M5) with all cores. To keep a laptop
cool, start it with `taskpolicy -b`, which takes about six times as long. Run it from this folder, so
that it finds the portraits.

## Speed

Against the Rust version, on the same MacBook (M5), the middle of five runs:

| Job | Rust | Blood | |
|---|--:|--:|---|
| 300 s match, results only | 8.57 s | 0.08 s | 111 times faster, because Blood skips pictures nobody looks at |
| 300 s match with a replay | 4.42 s | 1.07 s | 4.1 times faster |
| 20 s match with recording | 0.61 s | 0.37 s | 1.7 times faster |
| 3 s broadcast in 1080p | 4.61 s | 3.95 s | 1.2 times faster |
| Drawing alone, pictures a second | 850 | 733 | 14% slower |

## Checks

    blood test                                             20 tests
    tools/compare.py RUST_BINARY BLOOD_BINARY              112 matches against the original in Rust
    tools/compare_models.py RUST_BINARY BLOOD_BINARY       what models are asked, against the original

The matches come out identical to the last digit, except for measured times. Pictures are
only drawn when somebody looks at them, and `exam` and `range` are new.
