import argparse
import json
import subprocess
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


AIM_X_LEVELS = [
    {"label": "far_left", "description": "Turn sharply left (-35 deg) toward an enemy or open lane on the far left."},
    {"label": "mid_left", "description": "Turn moderately left (-20 deg) toward an enemy or open lane on the left."},
    {"label": "slight_left", "description": "Turn slightly left (-8 deg) to fine-aim at an enemy just left of crosshair."},
    {"label": "center", "description": "Keep horizontal aim centered (0 deg) on an enemy or straight down an open lane."},
    {"label": "slight_right", "description": "Turn slightly right (+8 deg) to fine-aim at an enemy just right of crosshair."},
    {"label": "mid_right", "description": "Turn moderately right (+20 deg) toward an enemy or open lane on the right."},
    {"label": "far_right", "description": "Turn sharply right (+35 deg) toward an enemy or open lane on the far right."},
]
AIM_X_DEGS = [-35.0, -20.0, -8.0, 0.0, 8.0, 20.0, 35.0]

AIM_Y_LEVELS = [
    {"label": "down", "description": "Aim down (-12 deg) toward an enemy below or to level crosshair from looking at sky."},
    {"label": "slight_down", "description": "Aim slightly down (-5 deg) to adjust onto enemy head level."},
    {"label": "level", "description": "Keep vertical aim level (0 deg) at head height."},
    {"label": "slight_up", "description": "Aim slightly up (+5 deg) onto an enemy head or elevated angle."},
    {"label": "up", "description": "Aim up (+12 deg) toward an enemy above or to lift crosshair off the floor."},
]
AIM_Y_DEGS = [-12.0, -5.0, 0.0, 5.0, 12.0]

MOVE_CHOICES = [
    {"value": "forward", "description": "Move forward to push open lanes, hunt red minimap dots, and engage enemies."},
    {"value": "strafe_left", "description": "Strafe left to peek an angle, dodge fire, or navigate around a wall on the right."},
    {"value": "strafe_right", "description": "Strafe right to peek an angle, dodge fire, or navigate around a wall on the left."},
    {"value": "back", "description": "Back up briefly if directly blocked by a wall or taking heavy close-range fire."},
]

QUESTIONS = [
    {
        "type": "score",
        "name": "aim_x",
        "instructions": "You are playing a 5-player Valorant-style FPS. Enemies have red outlines and bright visor heads; top-left minimap shows red dots for enemies and a yellow cone for your view. Choose horizontal aim adjustment to put crosshair on an enemy head or turn away from walls toward open lanes/red dots.",
        "levels": AIM_X_LEVELS,
    },
    {
        "type": "score",
        "name": "aim_y",
        "instructions": "Choose vertical aim adjustment to keep crosshair at enemy head height (center of screen) rather than floor or ceiling.",
        "levels": AIM_Y_LEVELS,
    },
    {
        "type": "choice",
        "name": "move",
        "instructions": "Choose movement direction to actively roam the map, avoid getting stuck on walls, and hunt enemies for kills.",
        "choices": MOVE_CHOICES,
    },
    {
        "type": "predicate",
        "name": "fire",
        "instructions": "Is a red-outlined enemy player clearly visible right near the center crosshair so shooting now can score a hit or kill? Answer false if only walls, boxes, or empty corridor are in front of the crosshair.",
    },
]


def extract_images_from_chat(body):
    urls = []
    for msg in body.get("messages", []):
        content = msg.get("content")
        if isinstance(content, list):
            for part in content:
                if isinstance(part, dict) and part.get("type") == "image_url":
                    img = part.get("image_url")
                    if isinstance(img, dict) and img.get("url"):
                        urls.append(img["url"])
                    elif isinstance(img, str):
                        urls.append(img)
    return urls


def call_openai_decisions(kh_item, model, image_urls):
    content_parts = [
        {
            "type": "input_text",
            "text": "First-person POV frame(s) from a 5-player Valorant-style Deathmatch FPS. Goal: roam the map, spot red-outlined enemies, aim at their heads, and get kills.",
        }
    ]
    for url in image_urls[-1:]:
        content_parts.append({"type": "input_image", "image_url": url})

    payload = {
        "model": model,
        "input": [{"role": "user", "content": content_parts}],
        "questions": QUESTIONS,
    }

    proc = subprocess.run(
        [
            "/usr/local/bin/kh",
            "http",
            kh_item,
            "https://api.openai.com/v1/decisions",
            "--purpose",
            "val-arena gpt-6-luna decisions controller",
            "-X",
            "POST",
            "-H",
            "Content-Type: application/json",
            "-d",
            json.dumps(payload),
        ],
        text=True,
        capture_output=True,
        timeout=25,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"kh http failed ({proc.returncode}): {proc.stderr.strip()} {proc.stdout.strip()}")
    wrapper = json.loads(proc.stdout)
    if not wrapper.get("ok") or wrapper.get("status", 200) >= 400:
        raise RuntimeError(f"openai decisions error ({wrapper.get('status')}): {wrapper.get('body', wrapper)}")
    return json.loads(wrapper["body"])


def expected_score(answer_obj, values):
    probs = answer_obj.get("probabilities") or answer_obj.get("scores")
    if isinstance(probs, dict):
        total_w = 0.0
        total_v = 0.0
        for lvl, deg in zip(
            AIM_X_LEVELS if len(values) == len(AIM_X_LEVELS) else AIM_Y_LEVELS,
            values,
        ):
            w = float(probs.get(lvl["label"], 0.0))
            total_w += w
            total_v += w * deg
        if total_w > 0:
            return total_v / total_w
    if isinstance(probs, list) and len(probs) == len(values):
        weights = [float(x["probability"]) if isinstance(x, dict) else float(x) for x in probs]
        total_w = sum(weights)
        if total_w > 0:
            return sum(w * d for w, d in zip(weights, values)) / total_w
    chosen = answer_obj.get("choice") or answer_obj.get("level") or answer_obj.get("value")
    names = [x["label"] for x in (AIM_X_LEVELS if len(values) == len(AIM_X_LEVELS) else AIM_Y_LEVELS)]
    if isinstance(chosen, str) and chosen in names:
        return values[names.index(chosen)]
    return 0.0


def parse_decisions(resp):
    answers = {}
    items = resp.get("answers") or resp.get("results") or resp.get("decisions") or []
    if isinstance(items, dict):
        answers = items
    elif isinstance(items, list):
        for item in items:
            if isinstance(item, dict) and item.get("name"):
                answers[item["name"]] = item

    yaw_delta = expected_score(answers.get("aim_x", {}), AIM_X_DEGS)
    pitch_delta = expected_score(answers.get("aim_y", {}), AIM_Y_DEGS)

    move_obj = answers.get("move", {})
    move_choice = move_obj.get("choice") or move_obj.get("value") or "forward"
    if isinstance(move_obj.get("probabilities"), dict) and move_obj["probabilities"]:
        move_choice = max(move_obj["probabilities"].items(), key=lambda kv: float(kv[1]))[0]

    move_forward = 1.0
    move_right = 0.0
    if move_choice == "back":
        move_forward = -1.0
    elif move_choice == "strafe_left":
        move_forward = 0.3
        move_right = -1.0
    elif move_choice == "strafe_right":
        move_forward = 0.3
        move_right = 1.0

    fire_obj = answers.get("fire", {})
    fire_prob = fire_obj.get("probability")
    if fire_prob is None:
        fire_prob = fire_obj.get("true_probability")
    if fire_prob is None and isinstance(fire_obj.get("probabilities"), dict):
        fire_prob = fire_obj["probabilities"].get("true", 0.0)
    if fire_prob is not None:
        shoot = float(fire_prob) >= 0.35
    else:
        shoot = bool(fire_obj.get("value", False))
    sys.stderr.write(
        f"[decisions-bridge] yaw={yaw_delta:.1f} pitch={pitch_delta:.1f} move={move_choice} fire_p={fire_prob} shoot={shoot}\n"
    )

    return {
        "move_forward": round(move_forward, 3),
        "move_right": round(move_right, 3),
        "yaw_delta": round(yaw_delta, 2),
        "pitch_delta": round(pitch_delta, 2),
        "shoot": shoot,
        "reload": False,
        "switch_weapon": None,
        "cast_ability": None,
        "crouch": False,
    }


def make_handler(kh_item, model):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):
            sys.stderr.write(f"[decisions-bridge] {format % args}\n")

        def do_GET(self):
            if self.path == "/health":
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(json.dumps({"ok": True, "model": model, "kh_item": kh_item}).encode())
                return
            self.send_response(404)
            self.end_headers()

        def do_POST(self):
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length)
            try:
                body = json.loads(raw.decode("utf-8"))
                image_urls = extract_images_from_chat(body)
                dec_resp = call_openai_decisions(kh_item, model, image_urls)
                action = parse_decisions(dec_resp)
                out = {
                    "id": "dec-bridge",
                    "object": "chat.completion",
                    "model": model,
                    "choices": [
                        {
                            "index": 0,
                            "message": {
                                "role": "assistant",
                                "content": json.dumps(action),
                            },
                            "finish_reason": "stop",
                        }
                    ],
                }
                data = json.dumps(out).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
            except Exception as exc:
                sys.stderr.write(f"[decisions-bridge] ERROR: {exc}\n")
                err = json.dumps({"error": str(exc)}).encode("utf-8")
                self.send_response(500)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(err)))
                self.end_headers()
                self.wfile.write(err)

    return Handler


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8791)
    parser.add_argument("--kh-item", required=True)
    parser.add_argument("--model", default="gpt-6-luna")
    args = parser.parse_args()

    server = ThreadingHTTPServer(("127.0.0.1", args.port), make_handler(args.kh_item, args.model))
    print(f"OpenAI Decisions bridge listening on http://127.0.0.1:{args.port} (model={args.model})", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
