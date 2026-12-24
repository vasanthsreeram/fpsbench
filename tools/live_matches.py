#!/usr/bin/env python3
"""Lets one player's model play real-time matches against four bots, over several seeds.

    tools/live_matches.py NAME BRIDGE_PORT MODEL [SEEDS] [SECONDS]

NAME "bot" plays the built-in bot instead, for comparison. Give every model the same seeds.
"""
import json, statistics, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

name, port, model = sys.argv[1:4]
seeds, secs = int(sys.argv[4]) if len(sys.argv) > 4 else 5, sys.argv[5] if len(sys.argv) > 5 else "60"
root = Path(__file__).resolve().parent.parent
binary = sys.argv[6] if len(sys.argv) > 6 else str(root / "build/fpsbench")
parallel = 5 if name in ("bot", "oracle") else 1  # A local model answers one match at a time.

def play(seed):
    out = root / f"runs/live/{name}/seed{seed}"
    out.mkdir(parents=True, exist_ok=True)
    how = ["--controller", "bot"] if name == "bot" else ["--controller", "mixed-vision-http", "--endpoint", f"http://127.0.0.1:{port}/v1", "--model", model, "--async-vision", "--pace", "1", "--vision-interval", "6"]
    subprocess.run([binary, "match", *how, "--preset", "accessible", "--weapon", "vandal", "--duration", secs, "--seed", str(seed), "--replay", "--out-dir", str(out)], check=True, capture_output=True, cwd=root)
    return json.load(open(out / "match_summary.json"))

with ThreadPoolExecutor(parallel) as pool: games = list(pool.map(play, range(1, seeds + 1)))
me = [next(r for r in g["scoreboard"] if r["id"] == 0) for g in games]
bots = [r for g in games for r in g["scoreboard"] if r["id"] != 0]
total = lambda rows, k: sum(r[k] for r in rows)
row = {"name": name, "matches": seeds, "seconds": float(secs), "kills": [r["kills"] for r in me], "deaths": [r["deaths"] for r in me],
       "kills_per_match": total(me, "kills") / seeds, "deaths_per_match": total(me, "deaths") / seeds,
       "hit_rate": total(me, "hits") / max(total(me, "shots_fired"), 1), "latency_ms": statistics.mean(r.get("avg_latency_ms") or 0 for r in me),
       "bot_kills_per_match": total(bots, "kills") / len(bots), "bot_deaths_per_match": total(bots, "deaths") / len(bots)}
json.dump(row, open(root / f"runs/live/{name}/result.json", "w"), indent=1)
print(f"{name:14} kills {row['kills']} deaths {row['deaths']}  a match: {row['kills_per_match']:.1f} / {row['deaths_per_match']:.1f}  hits {row['hit_rate']:.0%}  {row['latency_ms']:.0f} ms  (the bots around it: {row['bot_kills_per_match']:.1f} / {row['bot_deaths_per_match']:.1f})")
