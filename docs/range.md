# The practice range

How the two range tests work, what each model is given, how to run them, and what is known to be wrong with them.
December 2026. **Version 3** (`fpsbench aim`, the tab Moving on the site) is the main test, and version 2 was the step before it. **Version 1** (`fpsbench
range`, the tab Easy) came first and is described after it. Their scores must not be compared.

# Version 3: everything after exactly one second

A model can't aim ahead if it doesn't know how long its own answer will take. In version 2
it was told its typical time, but the shot went off after the real one, and with pictures only 7 to 81% of the answers
came within 0.1 seconds of the typical time. So now:

- Every turn and every shot happens **exactly 1.00 second** after the look. An earlier answer waits. A later one is a miss.
- The model is told this at the start and again in each question.
- Each picture has its time on it: 0.50 s AGO, 0.25 s AGO, NOW.
- The correction reaches as far as the first turn: steps of 0.2 degrees near the crosshair, then 0.5, then 1 (to 35 degrees).

Movement, shots, pictures and the bullet are as in version 2 below. The run is `fpsbench aim`; the rounds are in `runs/aim`.

| Player | Input | Hits | Walking | Running | Surging | Curving | Sniper | First turn off | Shot off | Time to think |
|---|---|---|---|---|---|---|---|---|---|---|
| robot: knows the path | | 100% | 100% | 100% | 100% | 100% | 100% | 0.5 | 0.2 | |
| robot: works out the speed from the last two positions | | 62% | 100% | 80% | 20% | 10% | 100% | 0.7 | 0.4 | |
| robot: aims where the target is | | 0% | 0% | 0% | 0% | 0% | 0% | 9.7 | 11.6 | |
| Gemini Decision 2 | text | 20% | 70% | 10% | 0% | 20% | 0% | 2.4 | 4.8 | 0.32 s |
| Jev 1.16 | text | 4% | 20% | 0% | 0% | 0% | 0% | 7.4 | 13.3 | 0.26 s |
| Jev 1.16 | picture | 4% | 10% | 0% | 0% | 10% | 0% | 10.1 | 9.5 | 0.58 s, 3 late |
| D1.3 | text | 2% | 10% | 0% | 0% | 0% | 0% | 12.0 | see site | 2 late |
| Guardian 1 | text | 2% | 10% | 0% | 0% | 0% | 0% | 16.2 | 15.3 | 0.29 s |
| Guardian 1 | picture | 0% | 0% | 0% | 0% | 0% | 0% | 15.5 | 15.4 | 0.79 s, 17 late |

What the answers show:

- **Gemini aims ahead on the first turn:** 2.4 degrees off, against 9.7 for aiming at where the target is. It hits most
  walking targets, but no surging and no sniper ones. This is one round of 50 shots.
- **There is a small sign that Jev aims ahead on the first turn:** 7.4 degrees off, against 9.7 for aiming at where the
  target is. It was closer on only 30 of the 50 shots, so this is not firm.
- **Its correction does not:** the shot is 13.3 degrees off, worse than not aiming ahead (11.6).
- **Guardian is confused by the wording with `text`:** it often answers a turn of 1.0 and a height of 0, as if it copied
  "1.00 second". In version 2 it got the heights right.
- One second is long: targets move about 10 degrees in it. So these scores can't be compared with version 2.

## Still targets

`fpsbench aim --still`: the same two looks and two turns, but nothing moves, so there is no delay and no answer is too
late. 25 shots at 10 to 20 m (near) and 25 at 34 to 58 m through the scope (far). With pictures the model gets one picture
for each look. `--coords` puts a grid of 96 columns and 54 rows on it, and the model names a column and a row in place of angles.
The game then turns the crosshair to the middle of that cell.

26 December 2026, seed 1, 50 shots, hits (near / far):

| Model | Numbers, angles | Pictures, angles | Pictures, coordinates |
|---|---|---|---|
| Jev 1.16 | 100% (100 / 100) | 38% (60 / 16) | 90% (100 / 80) |
| Gemini Decision 2 | 96% (100 / 92) | 82% (96 / 68) | 88% (88 / 88) |
| D1.3 | 52% (52 / 52) | 32% (48 / 16) | 94% (96 / 92) |
| Guardian 1 | 46% (56 / 36) | 28% (56 / 0) | 52% (64 / 40) |

- **Coordinates are far easier than angles from a picture for D1.3 and Jev:** they hit every shot that they hit with angles, and
  31 and 26 more. Guardian gained 18 and lost 6. For Gemini (7 gained, 4 lost) the gap may be luck.
- No picture round hit a wrong target. The models find the target, but most can't turn its place into an angle.
- With numbers, D1.3 and Guardian are close after the first turn (0.5 and 0.7 degrees off), and the correction makes it worse
  (0.8 and 2.5).

# Version 2: after the model's own answer time

## One shot, two moves

1. Three targets move: orange, green and purple. One color is called. They have been up for 1.1 seconds.
2. **The flick:** the model picks a turn in whole degrees (35 left to 35 right, 10 down to 20 up).
3. The game runs on for as long as the answer took. Then the turn is done, and the model gets a fresh look from there.
4. **The correction:** a second, small turn in steps of 0.2 degrees (6 to each side, 4 down or up).
5. The game runs on for as long as that answer took, and the shot goes off.

Both answers together may take 4 seconds. There is no aim help and no spread. A round has 50 shots, the same for every
model with the same seed, 10 of each kind:

| Kind | Movement | Distance |
|---|---|---|
| walking | there and back at 2 to 3 m/s | 10 to 20 m |
| running | there and back at 5.5 to 7 m/s | 10 to 20 m |
| surging | speeds up and slows down smoothly, up to 6 to 8 m/s | 10 to 20 m |
| curving | circles, so the distance changes too, 4 to 6 m/s | 10 to 20 m |
| sniper | there and back at 4 to 6.5 m/s, and the bullet flies at 120 m/s | 34 to 58 m |

Every path repeats and nothing is random after the start, so it can be predicted.

## What the model gets

The speed is never given. All angles and pictures are as seen from where the model aims at that moment.

- `--input text`: for each target its distance, its angles 1, 0.75, 0.5 and 0.25 seconds ago and now, and where it turns around.
- `--input picture`: three pictures, 0.5 and 0.25 seconds ago and now, 768 x 432, with a scale in degrees through the
  crosshair. The second look is 2 times closer, or 4 times through the sniper scope. Three pictures and not five, because
  a request must stay below 131,071 bytes.
- Always: which color, how long until the turn or shot counts (the middle value of its own earlier answers), and for the
  sniper the speed of the bullet.

`frontend/scripts/view_server.mjs` draws the pictures with the website engine, live, because the second look depends on
the first turn. The clock of the game stands still while it draws.

## How to run it

    fpsbench site --port 8790
    CHROME=/path/to/chrome node frontend/scripts/view_server.mjs http://127.0.0.1:8790 18793
    ITEM=KEY tools/aim_openrouter.sh text:MODEL picture:MODEL ...

## Results of version 2

25 December 2026, seed 1, 50 shots.

| Player | Input | Hits | Walking | Running | Surging | Curving | Sniper | Flick off | Shot off | One answer |
|---|---|---|---|---|---|---|---|---|---|---|
| robot: no delay, aims ahead | | 100% | 100% | 100% | 100% | 100% | 100% | 0.4 | 0.1 | 0 |
| robot: 0.25 s, aims ahead | | 96% | 100% | 80% | 100% | 100% | 100% | 0.4 | 0.1 | 0.25 s |
| robot: 0.25 s, aims where the target was | | 16% | 20% | 10% | 20% | 30% | 0% | 2.6 | 3.6 | 0.25 s |
| Jev 1.16 | text | 28% | 60% | 20% | 20% | 40% | 0% | 1.8 | 3.4 | 0.25 s |
| Guardian 1 | text | 18% | 40% | 10% | 30% | 10% | 0% | 1.8 | 4.6 | 0.28 s |

The picture rounds of version 2 are **not valid**: the second look was not zoomed in, but its scale said so.

**They do not aim ahead.** Of the distance a target still moved after the second look, the final aim of Jev covered 9%
and that of Guardian 1% (middle value over the shots where it moved more than 1.5 degrees). The robot shows that it can
be done with the same information.

# Version 1

## One shot

1. Three targets are up: orange, green and purple, 10, 15 and 20 m away. One color is called.
2. The model gets the scene (see below) and makes one decision.
3. The game runs on for exactly as long as the model took to answer.
4. The view turns by the answer and one shot goes off. The bullet arrives at once, and there is no aim help.

After 3 seconds the targets are gone, so a slower answer is a miss. A round has 48 shots, always the same ones for a
seed: 12 standing, 12 walking (1.5 to 2.5 m/s), 12 running (4 to 5.4 m/s) and 12 zigzag (3.5 to 5 m/s, turning
around at random every 0.4 to 0.9 seconds).

## What the model gets

| `--input` | Positions, speed and direction in words | Pictures |
|---|---|---|
| `text` | yes | none |
| `picture` | no | 2: the view 0.2 seconds ago, and now |
| `both` | yes | 2 |

Every kind also says which color to shoot and how long the model's answers take, so it can aim ahead.

## What the model answers

Two choices from a list, as a mouse movement from where it looks now:

- `turn`: `left_35` to `right_35`, in whole degrees (71 choices)
- `height`: `down_8` to `up_18`, in whole degrees (27 choices)

## The numbers in a result

- **Hits:** the called target was hit. This is the score.
- **Aim only:** the answer would have hit if the game had stood still. A model that aims ahead well scores low here.
- **Off by:** the middle value of the distance to the target's chest when the shot went off, in degrees.
- **Answer time:** the middle value. For cloud models it includes the way there and back over the network.

With 48 shots, one shot is 2 points. Differences of a few points between models mean little.

## The pictures

`frontend/scripts/range_pictures.mjs` draws them with the website's own 3D engine, 1024 x 576, 96 degrees wide, with only the
crosshair on top. They are made once, and every model gets the same files.

    fpsbench site --port 8790
    CHROME=/path/to/chrome node frontend/scripts/range_pictures.mjs http://127.0.0.1:8790 runs/pictures/seed1
    fpsbench range --input picture --pictures runs/pictures/seed1 --model MODEL ...

Without `--pictures` the test uses the older, simple drawing from the match code. It has a map, health bars and an
orange gun on it, and its targets are plain boxes. **Scores with the two kinds of pictures must not be compared.**

The website's 3D view swaps left and right against the game. It does not matter for watching, but a picture for a
model has to be the right way around, so the script mirrors the scene before it draws. Checked for seed 1: all 122
targets that are far enough from the middle to tell are on the side where the game has them.

## Cloud models

    ITEM=KEY tools/range_openrouter.sh MODEL...
    ITEM=KEY INPUT=picture PICTURES=runs/pictures/seed1 tools/range_openrouter.sh MODEL...

`tools/budget_relay.py` stands in between and refuses anything that could pass the spending limit. The runner waits
1.1 seconds before each call to stay under 60 calls a minute; that wait is outside the measured time. A round that is
cut off leaves no score. A request with pictures has to stay below 131,071 bytes, the longest argument Linux allows.

## Results with pictures

25 December 2026, seed 1, 48 shots, pictures only, drawn by the website engine.

| Model | Hits | Standing | Walking | Running | Zigzag | Off by | Answer time | Closest to the called color | Same model with `text` |
|---|---|---|---|---|---|---|---|---|---|
| Gemini Decision 2 | 21% | 33% | 17% | 8% | 25% | 5.0 deg | 1.19 s | 44 of 48 | 56%, 0.34 s |
| D1.3 | 17% | 50% | 0% | 0% | 17% | 5.4 deg | 0.66 s | 48 of 48 | 65%, 0.37 s |
| Guardian 1 | 12% | 33% | 17% | 0% | 0% | 6.6 deg | 0.79 s | 45 of 48 | 77%, 0.27 s |
| Jev 1.16 | 10% | 17% | 17% | 8% | 0% | 4.7 deg | 0.56 s | 44 of 48 | 81%, 0.26 s |
| Clef 2 | 10% | 25% | 0% | 8% | 8% | 5.7 deg | 0.54 s | 38 of 48 | 50%, 0.27 s |

All five see the pictures: their turns follow the real positions (correlation 0.85 to 0.98). What fails is fine aim, 1.9
to 4.3 degrees off on standing targets in the middle, and time: answers take 2 to 3.5 times as long as with text. The
order of the models is not firm, because one shot is 2 points.

With the older, simple drawing: D1 Omni 2B (local) hit 2%, 12.6 deg off, 0.55 s. Not comparable with the table.

## Known weak points

- In `text`, the model is told each target's speed, so predicting is mostly a small sum.
- Zigzag turns are random, so part of that score is luck.
- Walking and running targets turn around at the end of their lane, and the text does not say where that is.
- Whole degrees are coarse for the target 20 m away.
- From far away the targets are dark, and their colors are hard to tell apart in the pictures.
