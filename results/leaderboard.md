# Results

Quiz: 200 situations, seed 1. Decision: 0 is random, 100 is always the best option. Forecasts: 0 is always saying the average, 100 is always right, below 0 is worse than the average. D1 models ran on a MacBook (M5) that was doing other work too, so their times are upper limits.

| Player | Sees | Decision | 95% range | Survival forecast | Kill forecast | Time p50 / p95 | Tokens | Answered |
|---|---|--:|---|--:|--:|---|--:|--:|
| Habit: always fight_still / wait | - | **65** | 53 to 76 |  |  |  |  | 200 |
| gemini-decision-2 | text | **50** | 37 to 64 | 12 | -58 | 101 / 143 ms | 430 | 200 |
| Simple rules (30 lines) | - | **44** | 30 to 58 |  |  |  |  | 200 |
| d1-Omni-2B-MLX-8bit | both | **21** | 7 to 34 | -28 | -26 | 298 / 398 ms | 0 | 200 |
| d1-3B-MLX-8bit | text | **10** | -2 to 23 | -16 | -55 | 479 / 629 ms | 0 | 200 |
| d1-Omni-2B-MLX-8bit | text | **10** | -3 to 22 | -36 | -29 | 281 / 416 ms | 0 | 200 |
| gpt-6-luna | text | **8** | -5 to 21 | -25 | -70 | 177 / 312 ms | 663 | 198 |
| d1-Omni-2B-MLX-8bit | picture | **-8** | -22 to 4 | -36 | -14 | 270 / 340 ms | 0 | 200 |
| d1-omni-600M-MLX-fp16 | text | **-37** | -50 to -23 | -16 | -137 | 128 / 1242 ms | 0 | 200 |

### gemini-decision-1: broke off after 70 questions

Everyone on just those questions:

| Player | Sees | Decision |
|---|---|--:|
| Best habit | - | 82 |
| gemini-decision-1 | text | 76 |
| gemini-decision-2 | text | 69 |
| Simple rules | - | 48 |
| d1-Omni-2B-MLX-8bit | both | 19 |
| gpt-6-luna | text | 10 |
| d1-3B-MLX-8bit | text | 7 |
| d1-Omni-2B-MLX-8bit | text | 4 |
| d1-Omni-2B-MLX-8bit | picture | -34 |
| d1-omni-600M-MLX-fp16 | text | -44 |

## Live matches

One player's decisions come from the model, the other four are bots. Real time, same seeds, same gun. The oracle is a few simple rules behind the same interface as the models; bot is the built-in bot.

| Player | Kills a match | Deaths a match | Hit rate | Decision time | Matches |
|---|--:|--:|--:|--:|--:|
| oracle | **8.6** | 4.4 | 81% | 8 ms | 5 x 60 s |
| bot | **6.6** | 5.0 | 86% | 0 ms | 5 x 60 s |
| d1-600m | **3.6** | 3.6 | 90% | 146 ms | 5 x 60 s |
| d1-omni-2b | **5.6** | 6.0 | 88% | 170 ms | 5 x 60 s |
| d1-3b | **4.0** | 6.4 | 96% | 393 ms | 5 x 60 s |

## Practice range

The model aims by itself: 48 single shots at moving targets, the same ones for everybody. The targets move on while it thinks. For cloud models this counts the service's own time, without the network. "If instant" is where the same aim would have hit without any delay: a low number next to many hits means that it aimed ahead.

| Player | Sees | Hits | Standing | Walking | Running | Zigzag | If instant | Off by | Time p50 |
|---|---|--:|--:|--:|--:|--:|--:|--:|--:|
| perfect aim, no delay | - | **100%** | 100% | 100% | 100% | 100% | 100% | 0.5° | 0 ms |
| gemini-decision-2 | text | **90%** | 100% | 100% | 75% | 83% | 56% | 0.7° | 132 ms |
| 250 ms, aims ahead | - | **85%** | 100% | 100% | 83% | 58% | 27% | 0.5° | 250 ms |
| 250 ms, aims at where it was | - | **35%** | 100% | 8% | 0% | 33% | 100% | 2.5° | 250 ms |
| d1-Omni-2B-MLX-8bit | both | **10%** | 33% | 0% | 8% | 0% | 23% | 9.6° | 1127 ms |
| d1-3B-MLX-8bit | text | **6%** | 17% | 8% | 0% | 0% | 6% | 13.5° | 447 ms |
| d1-Omni-2B-MLX-8bit | text | **6%** | 17% | 8% | 0% | 0% | 6% | 13.4° | 303 ms |
| d1-omni-600M-MLX-fp16 | text | **4%** | 8% | 0% | 8% | 0% | 4% | 13.9° | 158 ms |
| d1-Omni-2B-MLX-8bit | picture | **4%** | 8% | 0% | 8% | 0% | 4% | 12.1° | 901 ms |

Not scored: gpt-6-luna (text) gave no usable answer to 35 of 48 calls.
