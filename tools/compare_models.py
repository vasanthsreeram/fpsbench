#!/usr/bin/env python3
"""Checks that the Rust and the Blood fpsbench ask models the same things and act on the answers alike.

    tools/compare_models.py RUST_BINARY BLOOD_BINARY

A fake model on this computer gives both the same scripted answers. Pictures are left out of the
comparison: the two programs draw the same pixels but use different JPEG encoders.
"""
import json, re, subprocess, sys, tempfile, threading
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

RUST, BLOOD = (str(Path(p).resolve()) for p in sys.argv[1:3])
ACTIONS = ['{"move_forward":1,"yaw_delta":-30,"pitch_delta":4,"shoot":true}', '```json\n{"move":"left","aim":"slight_right","shoot":"yes"}\n```', "I can't tell.",
           '{"move":"wd","aim":"33.5","pitch":"slight_down","reload":1,"switch_weapon":2}', '{"action":"turn_right","crouch":true,"fire":0}']
PLANS = ['{"track":"enemy","move":"advance","engage":true}', '{"track":"route","move":"advance","engage":0.9,"reload":false}', '{"track":"scan_left","move":"hold","engage":true}',
         '{"track":"last_seen","move":"strafe_left","engage":"yes"}', '{"track":"enemy","move":"back","engage":true,"reload":true}']
PATCHES = ['{"aggression":0.9,"peek_style":"wide","zone_preference":"Mid","focus_enemy":"echo","rationale":"push"}', 'no json here', '{"config":{"retreat_hp":"45","weapon_choice":"phantom"},"context":{"active_directive":"HOLD_B","avoid_zone":"c long"}}']
CASES = {
    "actions": (["--controller", "vision-http", "--vision-interval", "6"], ACTIONS),
    "actions, one agent": (["--controller", "mixed-vision-http", "--memory-frames", "2"], ACTIONS),
    "accessible": (["--controller", "vision-http", "--preset", "accessible"], ACTIONS),
    "plans": (["--controller", "vision-http", "--preset", "accessible", "--vision-interval", "9"], PLANS),
    "two brains": (["--controller", "two-brain-http", "--pace", "3", "--s2-interval", "5"], PATCHES),
}

def serve(script):
    seen, lock = [], threading.Lock()
    class Fake(BaseHTTPRequestHandler):
        def log_message(self, *a): pass
        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            with lock:
                text = script[len(seen) % len(script)]
                seen.append(body)
            data = json.dumps({"choices": [{"message": {"content": text}}], "usage": {"prompt_tokens": 7, "completion_tokens": 3, "cost": 0.25}}).encode()
            self.send_response(200); self.send_header("Content-Length", str(len(data))); self.end_headers(); self.wfile.write(data)
    s = ThreadingHTTPServer(("127.0.0.1", 0), Fake)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s, seen

def clean(x):
    """Pictures become their number, and numbers what 32-bit floats can tell apart."""
    if isinstance(x, dict): return {k: clean(v) for k, v in x.items()}
    if isinstance(x, list): return [clean(v) for v in x]
    if isinstance(x, float): return float(f"{x:.6g}")
    if isinstance(x, str):
        if x.startswith("data:image"): return "picture"
        m = re.fullmatch(r"(Live match telemetry:\n)(\{.*\})(\n.*)", x, re.S)
        if m: return [m[1], clean(json.loads(m[2])), m[3]]
    return x

def run(binary, args, script):
    server, seen = serve(script)
    with tempfile.TemporaryDirectory() as d:
        r = subprocess.run([binary, "match", "--duration", "12", "--seed", "5", "--weapon", "vandal", "--no-record", "--endpoint", f"http://127.0.0.1:{server.server_port}/v1", *args, "--out-dir", d], capture_output=True, text=True, timeout=100)
        server.shutdown()
        if r.returncode: return [], {"exit": r.stderr[-300:]}
        s = json.load(open(d + "/match_summary.json"))
    board = [{k: v for k, v in row.items() if k != "avg_latency_ms"} for row in s["scoreboard"]]
    brains = [{"config": b["config"], "context": b["context"], "version": b["version"], "tokens": b["stats"]["total_tokens"], "changes": [e["diff"] for e in b["recent_decisions"]]} for b in s.get("two_brain", [])]
    return clean(seen), clean({"board": board, "brains": brains})

def check(name):
    args, script = CASES[name]
    with ThreadPoolExecutor(2) as pool: (asked_r, end_r), (asked_b, end_b) = pool.map(lambda b: run(b, args, script), (RUST, BLOOD))
    if "exit" in end_r or "exit" in end_b: return f"{name}: did not run: rust {end_r.get('exit')} blood {end_b.get('exit')}"
    if len(asked_r) != len(asked_b): return f"{name}: rust asked {len(asked_r)} times, blood {len(asked_b)}"
    for i, (a, b) in enumerate(zip(asked_r, asked_b)):
        if a != b:
            x, y = json.dumps(a, sort_keys=True), json.dumps(b, sort_keys=True)
            at = next((j for j, (p, q) in enumerate(zip(x, y)) if p != q), 0)
            return f"{name}: question {i} differs:\n   rust  {x[max(0, at-150):at+120]}\n   blood {y[max(0, at-150):at+120]}"
    if end_r != end_b:
        x, y = json.dumps(end_r, sort_keys=True), json.dumps(end_b, sort_keys=True)
        at = next((j for j, (p, q) in enumerate(zip(x, y)) if p != q), 0)
        return f"{name}: same {len(asked_r)} questions, but the end differs:\n   rust  {x[max(0, at-150):at+120]}\n   blood {y[max(0, at-150):at+120]}"
    return (name, len(asked_r))

with ThreadPoolExecutor(5) as pool: results = list(pool.map(check, CASES))
for r in results: print(f"same      {r[0]}: {r[1]} questions" if isinstance(r, tuple) else "DIFFERENT " + r)
sys.exit(any(isinstance(r, str) for r in results))
