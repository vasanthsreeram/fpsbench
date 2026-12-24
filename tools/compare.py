#!/usr/bin/env python3
"""Runs the Rust and the Blood fpsbench with the same options and compares what they write.

    tools/compare.py RUST_BINARY BLOOD_BINARY

Text is compared character by character. Only measured times are blanked: they differ between
two runs of the same program too.
"""
import itertools, re, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

RUST, BLOOD = (str(Path(p).resolve()) for p in sys.argv[1:3])
TIMES = re.compile(r'("(?:latency_us|mean_latency_ms|p50_latency_ms|p95_latency_ms|wall_secs|sim_ticks_per_sec|effective_pov_fps|effective_5pov_fps|rendered_pov_frames)": ?)[-\d.e+]+')

def cases():
    for seed, weapon in itertools.product((1, 7, 42, 101, 2**63 + 5, 0), (None, "vandal", "phantom", "operator", "sheriff", "spectre", "knife")):
        yield ["--seed", str(seed), "--duration", "30"] + (["--weapon", weapon] if weapon else [])
    for seed in range(200, 230):
        yield ["--seed", str(seed), "--duration", "40", "--abilities"]
        yield ["--seed", str(seed), "--duration", "30", "--preset", "accessible", "--abilities"]
    for n, seed in itertools.product((2, 3, 4), (9, 10, 11)):
        yield ["--seed", str(seed), "--agents", str(n), "--duration", "40", "--weapon", "sheriff"]
    yield ["--seed", "3", "--duration", "150", "--weapon", "phantom", "--abilities"]

def run(binary, args, out):
    r = subprocess.run([binary, "match", *args, "--replay", "--no-record", "--out-dir", str(out)], capture_output=True, text=True, timeout=100)
    if r.returncode: return {"exit": f"{r.returncode} {r.stderr[-300:]}"}
    return {f: TIMES.sub(r"\g<1>0", (out / f).read_text()) for f in ("replay.json", "match_summary.json")}

def check(args):
    with tempfile.TemporaryDirectory() as d:
        a, b = run(RUST, args, Path(d, "r")), run(BLOOD, args, Path(d, "b"))
    for name in a.keys() | b.keys():
        x, y = a.get(name, ""), b.get(name, "")
        if x != y:
            at = next((i for i, (p, q) in enumerate(zip(x, y)) if p != q), min(len(x), len(y)))
            return args, f"{name} differs at {at}:\n    rust  {x[max(0, at-90):at+60]!r}\n    blood {y[max(0, at-90):at+60]!r}"
    kills = int(re.search(r'"total_kills": (\d+)', a["match_summary.json"])[1])
    return args, (len(a["replay.json"]), kills)

with ThreadPoolExecutor(6) as pool: results = list(pool.map(check, cases()))
bad = [(a, r) for a, r in results if isinstance(r, str)]
for a, r in bad[:5]: print("DIFFERENT", " ".join(a), "\n   ", r)
good = [r for _, r in results if not isinstance(r, str)]
print(f"{len(good)} of {len(results)} matches identical ({sum(g[0] for g in good)/1e6:.0f} MB of replay text, {sum(g[1] for g in good)} kills)")
sys.exit(bool(bad))
