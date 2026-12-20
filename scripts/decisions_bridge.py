import argparse
import base64
import io
import json
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from PIL import Image
import requests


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

OPENAI_QUESTIONS = [
    {
        "type": "score",
        "name": "aim_x",
        "instructions": "You are playing a 1v1 Valorant-style FPS with a Vandal. Frames are ordered oldest to newest; top-left minimap shows red dot for enemy and yellow cone for your view; bottom-right shows ammo. Choose horizontal aim adjustment to put crosshair on the enemy head or turn away from walls toward open lanes/red dot.",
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
        "instructions": "Choose movement direction to actively roam the map, avoid getting stuck on walls, and hunt the enemy for kills.",
        "choices": MOVE_CHOICES,
    },
    {
        "type": "predicate",
        "name": "fire",
        "instructions": "Is a red-outlined enemy player clearly visible right near the center crosshair in the latest frame so shooting now can score a hit or kill? Answer false if only walls, boxes, or empty corridor are in front of the crosshair.",
    },
    {
        "type": "predicate",
        "name": "reload",
        "instructions": "Look at the bottom-right ammo counter in the latest frame. Is ammo critically low (5 or fewer bullets) while no enemy is immediately in front of the crosshair, so reloading now is smart?",
    },
]

GEMINI_QUESTIONS = {
    "aim_x": {
        "type": "score",
        "instructions": "You are playing a 1v1 Valorant-style FPS with a Vandal. Frames are ordered oldest to newest; top-left minimap shows red dot for enemy and yellow cone for your view; bottom-right shows ammo. Choose horizontal aim adjustment to put crosshair on the enemy head or turn away from walls toward open lanes/red dot.",
        "criteria": [f"{x['label']}: {x['description']}" for x in AIM_X_LEVELS],
    },
    "aim_y": {
        "type": "score",
        "instructions": "Choose vertical aim adjustment to keep crosshair at enemy head height (center of screen) rather than floor or ceiling.",
        "criteria": [f"{x['label']}: {x['description']}" for x in AIM_Y_LEVELS],
    },
    "move": {
        "type": "choice",
        "instructions": "Choose movement direction to actively roam the map, avoid getting stuck on walls, and hunt the enemy for kills.",
        "criteria": {x["value"]: x["description"] for x in MOVE_CHOICES},
    },
    "fire": {
        "type": "noul",
        "instructions": "Is a red-outlined enemy player clearly visible right near the center crosshair in the latest frame so shooting now can score a hit or kill? Answer no if only walls, boxes, or empty corridor are in front of the crosshair.",
    },
    "reload": {
        "type": "noul",
        "instructions": "Look at the bottom-right ammo counter in the latest frame. Is ammo critically low (5 or fewer bullets) while no enemy is immediately in front of the crosshair, so reloading now is smart?",
    },
}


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


def extract_text_from_chat(body):
    texts = []
    for msg in body.get("messages", []):
        content = msg.get("content")
        if isinstance(content, str):
            texts.append(content)
        elif isinstance(content, list):
            for part in content:
                if isinstance(part, dict) and part.get("type") == "text" and part.get("text"):
                    texts.append(part["text"])
    return "\n".join(texts)


def split_data_url(url):
    if url.startswith("data:") and ";base64," in url:
        header, b64 = url.split(";base64,", 1)
        mime = header[5:] or "image/jpeg"
        return mime, b64
    return "image/jpeg", url


def compress_data_url(url, max_w=320, quality=65):
    mime, b64 = split_data_url(url)
    try:
        raw = base64.b64decode(b64)
        im = Image.open(io.BytesIO(raw)).convert("RGB")
        if im.width > max_w:
            new_h = max(1, int(im.height * (max_w / im.width)))
            im = im.resize((max_w, new_h), Image.Resampling.BILINEAR)
        out = io.BytesIO()
        im.save(out, format="JPEG", quality=quality, optimize=True)
        new_b64 = base64.b64encode(out.getvalue()).decode("ascii")
        return "image/jpeg", new_b64, f"data:image/jpeg;base64,{new_b64}"
    except Exception:
        return mime, b64, url


SESSION = requests.Session()
ADAPTER = requests.adapters.HTTPAdapter(pool_connections=16, pool_maxsize=16)
SESSION.mount("https://", ADAPTER)


def call_openai_decisions(model, image_urls, max_frames, hud_text=""):
    api_key = os.environ.get("OPENAI_API_KEY", "")
    if not api_key:
        raise RuntimeError("OPENAI_API_KEY not set in environment (run via kh run val-arena -- ...)")
    frames = image_urls[-max_frames:] if max_frames > 0 else image_urls
    header = f"Sequence of {len(frames)} consecutive first-person POV frames (oldest to newest) from a 1v1 Valorant-style Deathmatch FPS (equal Vandal). HUD includes top-left minimap, center crosshair, bottom HP/armor and weapon ammo."
    if hud_text:
        header = f"{header}\n{hud_text}"
    content_parts = [
        {
            "type": "input_text",
            "text": header,
        }
    ]
    for url in frames:
        _, _, small_url = compress_data_url(url)
        content_parts.append({"type": "input_image", "image_url": small_url})

    payload = {
        "model": model,
        "input": [{"role": "user", "content": content_parts}],
        "questions": OPENAI_QUESTIONS,
    }

    resp = SESSION.post(
        "https://api.openai.com/v1/decisions",
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
        json=payload,
        timeout=25,
    )
    if resp.status_code >= 400:
        raise RuntimeError(f"openai decisions error ({resp.status_code}): {resp.text[:300]}")
    return resp.json()


def call_gemini_decisions(model, image_urls, max_frames, hud_text=""):
    api_key = os.environ.get("GEMINI_API_KEY", "")
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY not set in environment (run via kh run val-arena -- ...)")
    frames = image_urls[-max_frames:] if max_frames > 0 else image_urls
    header = f"Sequence of {len(frames)} consecutive first-person POV frames (oldest to newest) from a 1v1 Valorant-style Deathmatch FPS (equal Vandal). HUD includes top-left minimap, center crosshair, bottom HP/armor and weapon ammo."
    if hud_text:
        header = f"{header}\n{hud_text}"
    input_items = [
        {
            "type": "text",
            "text": header,
        }
    ]
    for url in frames:
        mime, b64, _ = compress_data_url(url)
        input_items.append({"type": "image", "data": b64, "mime_type": mime})

    payload = {
        "model": model,
        "input": input_items,
        "questions": GEMINI_QUESTIONS,
    }

    resp = SESSION.post(
        "https://generativelanguage.googleapis.com/v1beta/decisions",
        headers={
            "x-goog-api-key": api_key,
            "Content-Type": "application/json",
        },
        json=payload,
        timeout=25,
    )
    if resp.status_code >= 400:
        raise RuntimeError(f"gemini decisions error ({resp.status_code}): {resp.text[:300]}")
    return resp.json()


def expected_score(answer_obj, values):
    probs = answer_obj.get("probabilities") or answer_obj.get("scores")
    if isinstance(probs, dict):
        total_w = 0.0
        total_v = 0.0
        levels = AIM_X_LEVELS if len(values) == len(AIM_X_LEVELS) else AIM_Y_LEVELS
        for idx, (lvl, deg) in enumerate(zip(levels, values)):
            w = probs.get(lvl["label"])
            if w is None:
                w = probs.get(str(idx), 0.0)
            w = float(w)
            total_w += w
            total_v += w * deg
        if total_w > 0:
            return total_v / total_w
    if isinstance(probs, list) and len(probs) == len(values):
        weights = [float(x["probability"]) if isinstance(x, dict) else float(x) for x in probs]
        total_w = sum(weights)
        if total_w > 0:
            return sum(w * d for w, d in zip(weights, values)) / total_w
    raw_score = answer_obj.get("expected_score")
    if raw_score is None:
        raw_score = answer_obj.get("score")
    if isinstance(raw_score, (int, float)):
        idx = max(0.0, min(float(len(values) - 1), float(raw_score)))
        lo = int(idx)
        hi = min(len(values) - 1, lo + 1)
        frac = idx - lo
        return values[lo] * (1.0 - frac) + values[hi] * frac
    chosen = answer_obj.get("choice") or answer_obj.get("level") or answer_obj.get("value")
    names = [x["label"] for x in (AIM_X_LEVELS if len(values) == len(AIM_X_LEVELS) else AIM_Y_LEVELS)]
    if isinstance(chosen, str) and chosen in names:
        return values[names.index(chosen)]
    return 0.0


def parse_decisions(resp, provider, preset="standard"):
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
    fire_prob = fire_obj.get("noul")
    if fire_prob is None:
        fire_prob = fire_obj.get("probability")
    if fire_prob is None:
        fire_prob = fire_obj.get("true_probability")
    if fire_prob is None and isinstance(fire_obj.get("probabilities"), dict):
        fire_prob = fire_obj["probabilities"].get("true", fire_obj["probabilities"].get("yes", 0.0))
    fire_threshold = 0.25 if preset == "accessible" else 0.35
    if fire_prob is not None:
        shoot = float(fire_prob) >= fire_threshold
    else:
        shoot = bool(fire_obj.get("value", False))

    reload_obj = answers.get("reload", {})
    reload_prob = reload_obj.get("noul")
    if reload_prob is None:
        reload_prob = reload_obj.get("probability")
    if reload_prob is None:
        reload_prob = reload_obj.get("true_probability")
    if reload_prob is None and isinstance(reload_obj.get("probabilities"), dict):
        reload_prob = reload_obj["probabilities"].get("true", reload_obj["probabilities"].get("yes", 0.0))
    if reload_prob is not None:
        do_reload = (not shoot) and float(reload_prob) >= 0.65
    else:
        do_reload = (not shoot) and bool(reload_obj.get("value", False))

    sys.stderr.write(
        f"[decisions-bridge:{provider}] yaw={yaw_delta:.1f} pitch={pitch_delta:.1f} move={move_choice} fire_p={fire_prob} shoot={shoot} reload={do_reload}\n"
    )

    return {
        "move_forward": round(move_forward, 3),
        "move_right": round(move_right, 3),
        "yaw_delta": round(yaw_delta, 2),
        "pitch_delta": round(pitch_delta, 2),
        "shoot": shoot,
        "reload": do_reload,
        "switch_weapon": None,
        "cast_ability": None,
        "crouch": False,
    }


def make_handler(provider, model, max_frames, preset="standard"):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):
            sys.stderr.write(f"[decisions-bridge:{provider}] {format % args}\n")

        def do_GET(self):
            if self.path == "/health":
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(
                    json.dumps(
                        {
                            "ok": True,
                            "provider": provider,
                            "model": model,
                            "max_frames": max_frames,
                            "preset": preset,
                        }
                    ).encode()
                )
                return
            self.send_response(404)
            self.end_headers()

        def do_POST(self):
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length)
            try:
                body = json.loads(raw.decode("utf-8"))
                image_urls = extract_images_from_chat(body)
                chat_text = extract_text_from_chat(body)
                hud_lines = [ln for ln in chat_text.splitlines() if ln.strip().startswith("HUD:")]
                hud_text = "\n".join(hud_lines)
                req_provider = "gemini" if "/gemini" in self.path else ("openai" if "/openai" in self.path else provider)
                req_model = body.get("model") or ("gemini-decision-2" if req_provider == "gemini" else model)
                if req_provider == "gemini":
                    dec_resp = call_gemini_decisions(req_model, image_urls, max_frames, hud_text)
                else:
                    dec_resp = call_openai_decisions(req_model, image_urls, max_frames, hud_text)
                action = parse_decisions(dec_resp, req_provider, preset)
                out = {
                    "id": f"dec-bridge-{req_provider}",
                    "object": "chat.completion",
                    "model": req_model,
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
                sys.stderr.write(f"[decisions-bridge:{provider}] ERROR: {exc}\n")
                err = json.dumps({"error": str(exc)}).encode("utf-8")
                self.send_response(500)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(err)))
                self.end_headers()
                self.wfile.write(err)

    return Handler


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--provider", choices=["openai", "gemini"], default=os.environ.get("BRIDGE_PROVIDER", "openai"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("BRIDGE_PORT", "8791")))
    parser.add_argument("--kh-item", default="")
    parser.add_argument("--model", default=os.environ.get("BRIDGE_MODEL", "gpt-6-luna"))
    parser.add_argument("--max-frames", type=int, default=int(os.environ.get("BRIDGE_MAX_FRAMES", "6")))
    parser.add_argument("--preset", choices=["standard", "accessible"], default=os.environ.get("BRIDGE_PRESET", "standard"))
    args = parser.parse_args()

    server = ThreadingHTTPServer(
        ("127.0.0.1", args.port),
        make_handler(args.provider, args.model, args.max_frames, args.preset),
    )
    print(
        f"Decisions bridge ({args.provider}) listening on http://127.0.0.1:{args.port} (model={args.model}, max_frames={args.max_frames}, preset={args.preset})",
        flush=True,
    )
    server.serve_forever()


if __name__ == "__main__":
    main()
