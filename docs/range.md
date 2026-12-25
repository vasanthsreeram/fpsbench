# The practice range

How the two range tests work, what each model is given, how to run them, and what is known to be wrong with them.
December 2026. **Version 3** (`fpsbench aim`, the tab Moving on the site) is the main test, and version 2 was the step before it. **Version 1** (`fpsbench
range`, the tab Easy) came first and is described after it. Their scores must not be compared.
**The sniper test** (`fpsbench sniper`) is a test of its own, with its own section below. It replaces the sniper drill of version 3.

# Version 3: everything after exactly one second

A model can't aim ahead if it doesn't know how long its own answer will take. In version 2
it was told its typical time, but the shot went off after the real one, and with pictures only 7 to 81% of the answers
came within 0.1 seconds of the typical time. So now:

- Every turn and every shot happens **exactly 1.00 second** after the look. An earlier answer waits. A later one is a miss.
- The model is told this at the start and again in each question.
- Each picture has its time on it: 0.50 s AGO, 0.25 s AGO, NOW.
- The correction reaches as far as the first turn: steps of 0.2 degrees near the crosshair, then 0.5, then 1 (to 35 degrees).

**These scores changed on 26 December 2026.** Until then the round had 50 shots, and the last 10 were a sniper drill. That drill did
not show if a model can work out where somebody will be: the first look had no scope, and the target turned around on a short
lane. The sniper test below took its place. The 10 shots were taken out of all saved rounds, and everything was worked out again from
the saved answers to the other 40 (`aim_result` in `src/aim.blood`). No model was asked again. A round now has 40 shots, so one shot is 2.5 points.
The files in `runs/aim` still have the old numbers. Moving and shooting are as in version 2 below. The run is `fpsbench aim`; the rounds are in `runs/aim`.

One second for each answer:

| Player | Input | Hits | Walking | Running | Surging | Curving | First turn off | Shot off | Time to think |
|---|---|---|---|---|---|---|---|---|---|
| robot: knows the path | | 100% | 100% | 100% | 100% | 100% | 0.5 | 0.2 | |
| robot: works out the speed from the last two positions | | 52.5% | 100% | 80% | 20% | 10% | 2.1 | 1.2 | |
| robot: aims where the target is | | 0% | 0% | 0% | 0% | 0% | 12.0 | 13.7 | |
| Gemini Decision 2 | text | 25% | 70% | 10% | 0% | 20% | 2.6 | 4.8 | 0.32 s |
| Jev 1.16 | picture | 5% | 10% | 0% | 0% | 10% | 11.8 | 12.5 | 0.58 s, 3 late |
| Jev 1.16 | text | 5% | 20% | 0% | 0% | 0% | 10.9 | 14.3 | 0.26 s |
| D1.3 | text | 2.5% | 10% | 0% | 0% | 0% | 15.1 | 14.5 | 0.40 s, 1 late |
| Guardian 1 | text | 2.5% | 10% | 0% | 0% | 0% | 18.0 | 15.1 | 0.29 s |
| Guardian 1 | picture | 0% | 0% | 0% | 0% | 0% | 15.5 | 15.4 | 0.79 s, 16 late |

Half a second (`--react 500`):

| Player | Input | Hits | Walking | Running | Surging | Curving | First turn off | Shot off | Time to think |
|---|---|---|---|---|---|---|---|---|---|
| robot: knows the path | | 100% | 100% | 100% | 100% | 100% | 0.4 | 0.1 | |
| robot: works out the speed from the last two positions | | 55% | 80% | 80% | 30% | 30% | 1.1 | 0.9 | |
| robot: aims where the target is | | 0% | 0% | 0% | 0% | 0% | 6.4 | 6.9 | |
| Gemini Decision 2 | text | 37.5% | 50% | 30% | 20% | 50% | 1.8 | 2.1 | 0.34 s, 7 late |
| Jev 1.16 | text | 17.5% | 50% | 0% | 10% | 10% | 2.6 | 6.1 | 0.26 s |
| D1.3 | text | 2.5% | 0% | 10% | 0% | 0% | 5.8 | 6.5 | 0.42 s, 9 late |
| Guardian 1 | text | 2.5% | 0% | 0% | 0% | 10% | 15.1 | 13.2 | 0.29 s, 1 late |

What the answers show:

- **Gemini aims ahead on the first turn:** 2.6 degrees off, against 12.0 for aiming at where the target is. It hits most
  walking targets, but no surging ones. This is one round of 40 shots.
- **There is no sign any more that Jev aims ahead:** its first turn is 10.9 degrees off, against 12.0 for aiming at where the
  target is, and it was closer on 20 of the 40 shots. That is what luck gives. The sign seen earlier came from the sniper drill.
- **Its correction does not:** the shot is 14.3 degrees off, worse than not aiming ahead (13.7).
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

# The sniper test: work out where the person will be

`fpsbench sniper`. One person, one look, one answer, one shot. It replaces the sniper drill of `fpsbench aim`. That drill
did not test what it should: the first look was not through the scope, there were two turns and three people, and the
target ran back and forth on a short lane, so a shot could fail because of the turning point. The old drill is gone from the code and from all scores of version 3.

**This is three tests, not one.** Each has its own table and its own ranking. Never put their scores side by side:

| Test | The model gets | It answers | What it shows |
|---|---|---|---|
| Angles | three pictures | how far to turn | does it know how far to turn, a sense of the real space |
| Coordinates | three pictures with a grid | a column and a row | can it point at the right place in the picture |
| Numbers | the person's angles in words | how far to turn | can it do the sum, without seeing |

## The rules

- The view is through the scope from the start, 8 times closer. A picture is 768 x 432 and 15.8 degrees wide.
- One person runs straight across at one speed, 2 to 5 m/s, to the left or to the right, 80, 100 or 120 m away. The person never turns
  or stops until after the bullet lands, and nothing on the range is in front of them. They are 43 to 64 pixels
  tall and cross 6 to 22% of the picture in a second.
- The shot goes off **exactly 1 second** after the look (`--react`, in milliseconds). An earlier answer waits, a later one is a miss.
- Then the bullet flies straight at 120 m/s, so it lands 0.67 to 1 second later. No drop, no spread, no aim help.
- The scope points at a random place, so that the person is in every picture and still in it when the bullet lands. In 18
  of the 50 shots the person has already run past the crosshair at the look, and in 8 the bullet lands before they reach it.
- 50 shots, seed 1: a third at each distance, half to each side, all speeds equally often.

## What the model gets

Always: that the person never turns or changes speed, the distance in meters, the 1 second, and the speed of the bullet. It is never told how
fast the person runs.

- `--input picture`: the view 1 second ago, 0.5 seconds ago and now, with the time on each. The scope does not move in between. Along the edges are
  degrees from the crosshair, or with `--coords` the numbers of 96 columns and 54 rows. Nothing is drawn over the person.
- `--input text`: the person's angles from the crosshair 1, 0.75, 0.5 and 0.25 seconds ago and now, to 0.01 degrees.

## What it answers

- **Angles:** 7.2 degrees to each side in steps of 0.2 (73 choices), and 2.6 up or down in steps of 0.2 (27 choices). At 120 m a step
  is 0.42 m, so the best choice is never more than 0.21 m off. The body is 0.34 m wide to each side of its middle.
- **Coordinates:** 96 columns and 54 rows. The shot goes to the middle of the cell. At 120 m a cell is 0.35 m, so the best one is
  never more than 0.17 m off.

Both lists reach every place that is needed in any shot, and they are the same for every shot, so they give nothing away.

## The robots

They show that each test measures what it should. 50 shots, seed 1:

**Angles**

| Robot | Hits | Off by | Ahead |
|---|---|---|---|
| knows the path | 100% | 0.08 deg | 0.0 m |
| works out the speed | 100% | 0.08 deg | 0.0 m |
| guesses the speed | 16% | 0.74 deg | +0.1 m |
| leads for 1 second, forgets the bullet | 0% | 1.66 deg | -2.8 m |
| aims where the person is | 0% | 3.77 deg | -6.3 m |
| always aims at the middle | 0% | 3.37 deg | -5.4 m |

**Coordinates**

| Robot | Hits | Off by | Ahead |
|---|---|---|---|
| knows the path | 100% | 0.07 deg | 0.0 m |
| works out the speed | 100% | 0.07 deg | 0.0 m |
| guesses the speed | 10% | 0.77 deg | +0.3 m |
| leads for 1 second, forgets the bullet | 0% | 1.65 deg | -2.8 m |
| aims where the person is | 0% | 3.88 deg | -6.3 m |
| always aims at the middle | 0% | 3.37 deg | -5.4 m |

**Numbers**

| Robot | Hits | Off by | Ahead |
|---|---|---|---|
| knows the path | 100% | 0.08 deg | 0.0 m |
| works out the speed | 100% | 0.08 deg | 0.0 m |
| guesses the speed | 16% | 0.74 deg | +0.1 m |
| leads for 1 second, forgets the bullet | 0% | 1.66 deg | -2.8 m |
| aims where the person is | 0% | 3.74 deg | -6.3 m |
| always aims at the middle | 0% | 3.37 deg | -5.4 m |

"Works out the speed" gets only what a model gets: places to a whole pixel, or angles to 0.01 degrees. It hits every
shot, so rounding is not what makes a model miss. A small program that looks only at the three JPEGs of each request hit 50
of 50 with coordinates and 49 with angles.

How to read a score of a model:

- **"Guesses the speed"** shows what a guess is worth: it always takes the middle speed, 3.5 m/s, and does the rest right. That hits 8 of 50
  with angles and 5 with coordinates. The best guess, picked afterwards, hits 9. Only a score well above that shows that a model sees how fast the person runs.
- With coordinates, a model that reads places only to a whole column still hits about 35 of the 50 shots (a calculation). It takes a finer eye to get all.
- One answer for all shots, the best one picked afterwards, hits 5 of 50 at most.

## The numbers in a result

- **Off by:** how far the aim was from the chest at the landing, in degrees, the middle value.
- **Ahead:** the same along the way the person runs, in degrees and in meters on the lane. Less than 0 is **behind** the person: the model leads too little.
- **Lead:** 0% aims where the person is at the look, 100% where they are at the landing. A model that forgets the bullet gets about 55%.

## How to run it

    fpsbench site --port 8790
    CHROME=/path/to/chrome node frontend/scripts/view_server.mjs http://127.0.0.1:8790 18793
    ITEM=KEY tools/sniper_openrouter.sh angles:MODEL coords:MODEL text:MODEL ...

Both the site and the view server have to be from this version. The rounds go to `runs/sniper/MODEL-angles`, `MODEL-coords` and `MODEL-text`.
Without a model, `fpsbench sniper --input picture [--coords] --out-dir FOLDER` shows the robots.

## On the website

The tab Sniper shows the robots under each setting even before a model has a round. A new round in `runs/sniper` shows up by itself.
The public copy (`tools/export_site.py`) has the rounds and the robots too.

## Limits

- One shot is 2 points, so differences of a few points mean little.
- A request must stay below 131,071 bytes. The view server takes the best JPEG quality with which the three pictures fit: 55 to 70 with
  the grid and 70 to 82 without it. The largest request with seed 1 has 130,489 bytes.
- All shots look alike: the same range, light and person. Only the distance, the direction, the place and the speed change.
- The range has no haze and its sun is behind the player, so people far away are as clear as near ones. That is on purpose: the test is about time, not about bad sight.
- The person runs to the right and to the left equally often, but the landing place is more often on the far side of the crosshair, because
  the whole way has to fit into the picture.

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
