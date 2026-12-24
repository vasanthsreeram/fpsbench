import argparse
import base64
import io
import json
import re
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import requests
from PIL import Image

QUESTIONS = {
    "track": {
        "type": "choice",
        "instructions": "Where should the player look and go next?",
        "criteria": {
            "enemy": "Aim at and fight the enemy that is visible right now.",
            "last_seen": "Go to where an enemy was seen a few seconds ago.",
            "route": "No enemy is visible or recently seen: patrol the map to find one.",
            "scan_left": "Taking damage from an unseen enemy: turn left to find the shooter.",
            "scan_right": "Taking damage from an unseen enemy: turn right to find the shooter.",
        },
    },
    "move": {
        "type": "choice",
        "instructions": "How should the player move right now?",
        "criteria": {
            "advance": "Keep moving: walk toward the enemy or along the patrol route.",
            "strafe_left": "Strafe sideways to dodge fire while fighting a visible enemy.",
            "back": "Retreat from a visible enemy because my health is low.",
            "hold": "Stop and stand still to shoot a visible enemy that is far away.",
        },
    },
    "engage": {"type": "noul", "instructions": "Should the player shoot now at a visible enemy?"},
    "reload": {"type": "noul", "instructions": "Is my ammo almost empty?"},
}


def side(deg):
    deg = float(deg)
    if abs(deg) < 8:
        return "straight ahead"
    return f"{abs(deg):.0f} degrees to the {'right' if deg > 0 else 'left'}"


def describe(state):
    h = state.get("hud", {})
    m = state.get("memory", {})
    out = ["I am a player in a deathmatch FPS. My goal is to get kills."]
    if h.get("enemy_visible") is True:
        out.append(f"An enemy is visible on screen right now, {h.get('dist', 0):.0f} m away, {side(h.get('bearing_deg', 0))}.")
    else:
        out.append("No enemy is visible right now.")
        if "last_seen_bearing_deg" in m:
            out.append(f"I saw an enemy {m.get('last_seen_ago', 0):.1f} seconds ago, {m.get('last_seen_dist', 0):.0f} m away, {side(m['last_seen_bearing_deg'])}.")
        else:
            out.append("I have not seen an enemy recently.")
        if "minimap_bearing_deg" in h:
            out.append(f"The minimap shows an enemy {h.get('dist', 0):.0f} m away, {side(h['minimap_bearing_deg'])}.")
    if m.get("hit_by_unseen") is True:
        out.append("I am taking damage from an enemy I cannot see.")
    out.append(f"Health {h.get('hp', 100):.0f} of 100. Ammo {h.get('ammo', 0):.0f} of 25{', reloading' if h.get('reloading') is True else ''}.")
    if h.get("stuck") is True or h.get("wall_ahead") is True:
        out.append("A wall is blocking my way.")
    out.append(f"Kills {m.get('kills', 0):.0f}, deaths {m.get('deaths', 0):.0f}.")
    if state.get("history"):
        out.append("My recent decisions: " + ", ".join(state["history"][-3:]) + ".")
    return " ".join(out)


KV = re.compile(r"([a-z_]+)=([^\s]+)")


def coerce(v):
    if v in ("true", "false"):
        return v == "true"
    m = re.fullmatch(r"([+-]?\d+(?:\.\d+)?)(m|s)?", v)
    if m:
        return float(m.group(1))
    return v


def parse_state(text):
    state = {}
    for line in text.splitlines():
        line = line.strip()
        for tag in ("HUD", "MEMORY", "HISTORY"):
            if line.startswith(tag + ":"):
                body = line[len(tag) + 1 :].strip()
                if tag == "HISTORY":
                    state["history"] = [] if body == "none" else body.split(",")
                else:
                    state[tag.lower()] = {k: coerce(v) for k, v in KV.findall(body)}
    return state


def images_from_chat(body):
    urls = []
    text = []
    for msg in body.get("messages", []):
        content = msg.get("content")
        if isinstance(content, str):
            text.append(content)
            continue
        for part in content or []:
            if part.get("type") == "image_url":
                img = part.get("image_url")
                urls.append(img["url"] if isinstance(img, dict) else img)
            elif part.get("type") == "text":
                text.append(part.get("text", ""))
    return urls, "\n".join(text)


def shrink(url, max_w):
    b64 = url.split(";base64,", 1)[-1]
    im = Image.open(io.BytesIO(base64.b64decode(b64))).convert("RGB")
    if im.width > max_w:
        im = im.resize((max_w, max(1, im.height * max_w // im.width)), Image.Resampling.BILINEAR)
    out = io.BytesIO()
    im.save(out, format="JPEG", quality=70)
    return "data:image/jpeg;base64," + base64.b64encode(out.getvalue()).decode()


def oracle(state):
    hud = state.get("hud", {})
    mem = state.get("memory", {})
    visible = hud.get("enemy_visible") is True
    if visible:
        track = "enemy"
    elif mem.get("hit_by_unseen") is True:
        track = "scan_right"
    elif "last_seen_bearing_deg" in mem and mem.get("last_seen_ago", 99) < 6:
        track = "last_seen"
    else:
        track = "route"
    move = "advance"
    if visible:
        move = "back" if hud.get("hp", 100) < 35 else ("hold" if hud.get("dist", 0) > 14 else "strafe_left")
    ammo = hud.get("ammo", 25)
    return {
        "track": track,
        "move": move,
        "engage": visible and ammo > 0,
        "reload": (not visible) and ammo <= 8,
    }, {}


SESSION = requests.Session()
SESSION.mount("https://", requests.adapters.HTTPAdapter(pool_connections=16, pool_maxsize=16))


def systemone(url, model, state, images, timeout):
    payload = {"model": model, "state": describe(state), "questions": QUESTIONS, "images": images}
    r = SESSION.post(url, json=payload, timeout=timeout)
    if r.status_code >= 400:
        raise RuntimeError(f"systemone {r.status_code}: {r.text[:300]}")
    ans = r.json()["answers"]
    # Some servers (MLX-VLM) call the answer "value" and the share "probability".
    for a in ans.values():
        if a.get("type") == "choice":
            a.setdefault("choice", a.get("value"))
        elif "noul" not in a:
            a["noul"] = a["probability"]
    track = ans["track"]["choice"]
    move = ans["move"]["choice"]
    if track in ("route", "last_seen"):
        move = "advance"
    elif track.startswith("scan"):
        move = "hold"
    action = {
        "track": track,
        "move": move,
        "engage": float(ans["engage"]["noul"]) >= 0.5,
        "reload": float(ans["reload"]["noul"]) >= 0.5,
    }
    probs = {
        "track": ans["track"].get("probabilities"),
        "move": ans["move"].get("probabilities"),
        "engage": ans["engage"]["noul"],
        "reload": ans["reload"]["noul"],
    }
    return action, probs


def make_handler(args, log_lock):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def reply(self, code, obj):
            data = json.dumps(obj).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            self.reply(200, {"ok": True, "provider": args.provider, "model": args.model})

        def do_POST(self):
            t0 = time.perf_counter()
            try:
                body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", "0"))))
                urls, text = images_from_chat(body)
                state = parse_state(text)
                if args.provider == "oracle":
                    action, probs = oracle(state)
                else:
                    frames = [shrink(u, args.max_w) for u in urls[-args.max_frames :]] if args.max_frames else []
                    action, probs = systemone(args.url, args.model, state, frames, args.timeout)
                ms = (time.perf_counter() - t0) * 1000
                if args.log:
                    with log_lock, open(args.log, "a") as f:
                        f.write(json.dumps({"t": time.time(), "ms": round(ms, 1), "text": describe(state), "state": state, "action": action, "probs": probs}) + "\n")
                self.reply(200, {
                    "id": "intent-bridge",
                    "object": "chat.completion",
                    "model": args.model,
                    "choices": [{"index": 0, "message": {"role": "assistant", "content": json.dumps(action)}, "finish_reason": "stop"}],
                    "usage": {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0},
                })
            except Exception as exc:
                sys.stderr.write(f"[intent-bridge] {exc}\n")
                self.reply(500, {"error": str(exc)})

    return Handler


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--provider", choices=["systemone", "oracle"], default="systemone")
    p.add_argument("--url", default="http://127.0.0.1:8890/v1/systemone")
    p.add_argument("--model", default="LiquidAI/d1-omni-600M")
    p.add_argument("--port", type=int, default=8795)
    p.add_argument("--max-frames", type=int, default=1)
    p.add_argument("--max-w", type=int, default=384)
    p.add_argument("--timeout", type=float, default=10.0)
    p.add_argument("--log", default="")
    args = p.parse_args()
    server = ThreadingHTTPServer(("127.0.0.1", args.port), make_handler(args, threading.Lock()))
    print(f"intent bridge {args.provider} {args.model} on :{args.port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
