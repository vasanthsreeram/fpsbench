#!/usr/bin/env python3
"""Writes results/leaderboard.md and .json from runs/exam and runs/live: tools/leaderboard.py [QUIZ_DIR]

Models that answered only part of the quiz are scored on that part, next to what simple play gets there.
"""
import json, random, sys
from pathlib import Path

root = Path(__file__).resolve().parent.parent
quiz = json.load(open(Path(sys.argv[1] if len(sys.argv) > 1 else root / "bench/quiz-1") / "quiz.json"))
sits, names = quiz["situations"], quiz["options"]
mean = lambda xs: sum(xs) / max(len(xs), 1)

def score(picks, ids):
    """0 is picking at random, 100 is always picking the best option."""
    got = sum(sits[i]["values"][picks[i]] - mean(sits[i]["values"]) for i in ids if picks.get(i) is not None)
    best = sum(sits[i]["values"][sits[i]["best"]] - mean(sits[i]["values"]) for i in ids)
    return 100 * got / best if best > 0 else 0.0

def spread(picks, ids):
    rng = random.Random(7)
    s = sorted(score(picks, rng.choices(ids, k=len(ids))) for _ in range(1000))
    return s[25], s[974]

def forecast(said, key, ids):
    """0 is always saying the average, 100 is always right."""
    truth = [sits[i][key] for i in ids]; base = mean(truth)
    off = sum((said.get(i, base) - t) ** 2 for i, t in zip(ids, truth)); flat = sum((base - t) ** 2 for t in truth)
    return 100 * (1 - off / flat) if flat else 0.0

def habit(ids):
    """The best that always doing one thing with an enemy in view, and one without, can get."""
    best = None
    for a in (0, 1, 2, 4):
        for b in (4, 5, 6, 8):
            picks = {i: sits[i]["open"].index(a if sits[i]["open"][0] == 0 else b) for i in ids}
            s = score(picks, ids)
            if best is None or s > best[0]: best = (s, picks, f"always {names[a]} / {names[b]}")
    return best

rows, everyone = [], list(range(len(sits)))
s, picks, what = habit(everyone)
rows.append({"player": f"Habit: {what}", "sees": "-", "answered": len(sits), "decision": s, "range": spread(picks, everyone)})
rules = {i: sits[i]["rules"] for i in everyone}
rows.append({"player": "Simple rules (30 lines)", "sees": "-", "answered": len(sits), "decision": score(rules, everyone), "range": spread(rules, everyone)})
for d in sorted((root / "runs/exam").iterdir()):
    if not (d / "answers.jsonl").exists() or d.name.startswith("try"): continue
    answers = [json.loads(l) for l in open(d / "answers.jsonl")]
    good = [a for a in answers if not a["error"]]
    # Questions the service never answered are left out; a wrong or unknown option counts as random.
    ids = [a["id"] for a in answers if not a["error"].startswith(("stopped", "not allowed", "api error")) or not a["error"]]
    ids = [i for i in ids if i in {a["id"] for a in good}] if len(good) < len(answers) else ids
    if len(ids) < 30: continue
    picks = {a["id"]: a["pick"] for a in good}
    times = sorted(a["model_ms"] for a in good)
    result = json.load(open(d / "result.json"))["players"][-1]
    rows.append({"player": result["name"].split("/")[-1], "sees": result["input"], "answered": len(ids), "decision": score(picks, ids), "range": spread(picks, ids), "habit_there": habit(ids)[0],
                 "survive": forecast({a["id"]: a["survive"] for a in good if a["survive"] is not None}, "survive", ids), "kill": forecast({a["id"]: a["kill"] for a in good if a["kill"] is not None}, "kill", ids),
                 "p50_ms": times[len(times) // 2], "p95_ms": times[int(len(times) * 0.95)], "tokens": sum(a["tokens"] for a in good) / len(good), "picks": picks, "ids": ids})
rows.sort(key=lambda r: -r["decision"])
# A run that broke off had other questions than the rest, so it can't be ranked with them.
part = [r for r in rows if r["answered"] < 0.9 * len(sits)]
rows = [r for r in rows if r not in part]
live = [json.load(open(p)) for p in sorted((root / "runs/live").glob("*/result.json")) if "try" not in p.parent.name]
live.sort(key=lambda r: r["deaths_per_match"] - r["kills_per_match"])

out = [f"# Results\n\nQuiz: {len(sits)} situations, seed {quiz['seed']}. Decision: 0 is random, 100 is always the best option. Forecasts: 0 is always saying the average, 100 is always right, below 0 is worse than the average. D1 models ran on a MacBook (M5) that was doing other work too, so their times are upper limits.\n",
       "| Player | Sees | Decision | 95% range | Survival forecast | Kill forecast | Time p50 / p95 | Tokens | Answered |", "|---|---|--:|---|--:|--:|---|--:|--:|"]
for r in rows:
    f = lambda k: f"{r[k]:.0f}" if k in r else ""
    out.append(f"| {r['player']} | {r['sees']} | **{r['decision']:.0f}** | {r['range'][0]:.0f} to {r['range'][1]:.0f} | {f('survive')} | {f('kill')} | {f('p50_ms') + ' / ' + f('p95_ms') + ' ms' if 'p50_ms' in r else ''} | {f('tokens')} | {r['answered']} |")
for p in part:
    out += [f"\n### {p['player']}: broke off after {p['answered']} questions\n\nEveryone on just those questions:\n", "| Player | Sees | Decision |", "|---|---|--:|"]
    same = [(p["decision"], p["player"], p["sees"]), (habit(p["ids"])[0], "Best habit", "-"), (score(rules, p["ids"]), "Simple rules", "-")]
    same += [(score(r["picks"], p["ids"]), r["player"], r["sees"]) for r in rows if "picks" in r]
    out += [f"| {n} | {w} | {s:.0f} |" for s, n, w in sorted(same, reverse=True)]
if live:
    out += ["\n## Live matches\n\nOne player's decisions come from the model, the other four are bots. Real time, same seeds, same gun. The oracle is a few simple rules behind the same interface as the models; bot is the built-in bot.\n", "| Player | Kills a match | Deaths a match | Hit rate | Decision time | Matches |", "|---|--:|--:|--:|--:|--:|"]
    out += [f"| {r['name']} | **{r['kills_per_match']:.1f}** | {r['deaths_per_match']:.1f} | {r['hit_rate']:.0%} | {r['latency_ms']:.0f} ms | {r['matches']} x {r['seconds']:.0f} s |" for r in live]
shots = [json.load(open(p)) for p in sorted((root / "runs/range").glob("*/result.json"))]
if shots:
    # The players without a model are the same in every file.
    rows_r = {(r["name"], r["input"]): r for f in shots for r in f["players"]}
    # With many answers missing, the hits say nothing about the aim.
    unscored = [rows_r.pop(k) for k in list(rows_r) if rows_r[k].get("failed", 0) > shots[0]["calls"] / 10]
    out += [f"\n## Practice range\n\nThe model aims by itself: {shots[0]['calls']} single shots at moving targets, the same ones for everybody. The targets move on while it thinks. For cloud models this counts the service's own time, without the network. \"If instant\" is where the same aim would have hit without any delay: a low number next to many hits means that it aimed ahead.\n",
            "| Player | Sees | Hits | Standing | Walking | Running | Zigzag | If instant | Off by | Time p50 |", "|---|---|--:|--:|--:|--:|--:|--:|--:|--:|"]
    out += [f"| {r['name'].split('/')[-1]} | {r['input'] or '-'} | **{r['hits']:.0f}%** | {r['standing']:.0f}% | {r['walking']:.0f}% | {r['running']:.0f}% | {r['zigzag']:.0f}% | {r['aim_only']:.0f}% | {r['off_deg']:.1f}° | {r['p50_ms']:.0f} ms |" for r in sorted(rows_r.values(), key=lambda r: -r["hits"])]
    out += [f"\nNot scored: {r['name']} ({r['input']}) gave no usable answer to {r['failed']} of {shots[0]['calls']} calls." for r in unscored]
(root / "results").mkdir(exist_ok=True)
(root / "results/leaderboard.md").write_text("\n".join(out) + "\n")
for r in rows + part: r.pop("picks", None); r.pop("ids", None)
json.dump({"quiz": rows, "part": part, "live": live, "range": [r for f in shots for r in f["players"]]}, open(root / "results/leaderboard.json", "w"), indent=1)
print("\n".join(out))
