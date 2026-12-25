#!/usr/bin/env python3
"""Lets decision requests through to OpenRouter by way of Keyholder, and never spends more than a limit.

    ITEM=KEYHOLDER_ID tools/budget_relay.py        then use --endpoint http://127.0.0.1:18792

Before a request goes out, the most it can cost is booked in the ledger; the real cost replaces it when the
reply names one. If the booking could pass the limit, the request is refused. The ledger stays on disk, so the
limit counts for all runs together. No key ever gets here. It listens on this computer only.
"""
import fcntl, json, os, subprocess, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

LIMIT = 5.00  # dollars, for everything together, all days.
CALLS = int(os.environ.get("CALLS", "199"))  # Keyholder lets a key be used 200 times a day.
URL = "https://openrouter.ai/api/v1/decisions"
KH = os.environ.get("KH", "/usr/local/bin/kh")
LEDGER = os.environ.get("LEDGER", "runs/openrouter-spend.jsonl")
# Dollars per token and per request, from OpenRouter on 25 Dec 2026. A model that is not here is refused.
PRICES = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "openrouter_prices.json")))
MARGIN = 3  # Booked at three times the listed price, in case the list is out of date.
GAP = 60 / float(os.environ.get("A_MINUTE", "55"))
lock, turn, free, closed = threading.Lock(), threading.Lock(), 0.0, []

def rows():
    try: return [json.loads(l) for l in open(LEDGER)]
    except FileNotFoundError: return []

def spent(rs):
    last = {}
    for r in rs: last[r["id"]] = r["cost"]
    return sum(last.values())

def book(row):
    with open(LEDGER, "a") as f:
        f.write(json.dumps(row) + "\n"); f.flush(); os.fsync(f.fileno())

def reply_of(text):
    """The service's own reply, and whether Keyholder let the request through."""
    v = json.loads(text)
    body = v.get("body", v) if isinstance(v, dict) else v
    return json.loads(body) if isinstance(body, str) else body

class Relay(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_POST(self):
        if self.path == "/slot":  # Spreads the calls of all rounds over the minute. Keyholder allows 60 a minute.
            global free
            with turn:
                now = time.monotonic(); mine = max(now, free); free = mine + GAP
            time.sleep(mine - now); return self.answer("{}")
        body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        self.answer(self.pass_on(body))
    def pass_on(self, body):
        ask = json.loads(body)
        model = ask.get("model")
        if ask.get("images"):  # OpenRouter takes pictures as parts of the state.
            ask["state"] = [{"type": "text", "text": ask["state"]}] + [{"type": "image_url", "image_url": {"url": x}} for x in ask.pop("images")]
            body = json.dumps(ask, separators=(",", ":")).encode()
        if len(body) > 131000: return json.dumps({"error": f"refused: {len(body)} bytes do not fit in one argument"})
        if model not in PRICES: return json.dumps({"error": f"refused: no price known for {model}"})
        # A token is at least one byte, so this is more than any request can cost.
        most = ((len(body) + 2000) * PRICES[model]["token"] + PRICES[model]["request"]) * MARGIN
        with lock:
            if closed: return json.dumps({"error": closed[0]})
            rs = rows()
            if spent(rs) + most > LIMIT: return json.dumps({"error": f"refused: the limit of ${LIMIT:.2f} would be passed"})
            today = time.strftime("%Y-%m-%d")
            if sum((r["state"] == "booked") - (r["state"] == "not sent") for r in rs if r["day"] == today) >= CALLS: return json.dumps({"error": "refused: enough calls for today"})
            key = f"{time.time_ns()}"
            book({"id": key, "day": today, "model": model, "state": "booked", "cost": most})
        try: r = subprocess.run([KH, "http", os.environ["ITEM"], URL, "-X", "POST", "-H", "Content-Type: application/json", "--for", "3d", "--purpose", "fpsbench: decision models on the practice range, about 50 small calls each, $5 limit in total", "-d", body.decode()], capture_output=True, text=True, timeout=610)
        except subprocess.TimeoutExpired:
            closed.append("stopped: Keyholder is waiting for approval")
            return json.dumps({"error": closed[0]})
        try: cost = reply_of(r.stdout)["usage"]["cost"]
        except Exception: cost = None
        if isinstance(cost, (int, float)):
            with lock: book({"id": key, "day": today, "model": model, "state": "paid", "cost": cost})
            # The booking was meant to be more than any call can cost. If it was not, the list is wrong: stop.
            if cost > most: closed.append(f"stopped: a call to {model} cost ${cost}, more than expected")
        elif "too many requests" in r.stdout[:200]:  # Nothing was sent. Everybody waits a little, and the shot is asked again.
            global free
            with turn: free = max(free, time.monotonic() + 20)
            with lock: book({"id": key, "day": today, "model": model, "state": "not sent", "cost": 0})
            return json.dumps({"error": "busy: Keyholder has had enough calls for this minute"})
        elif '"ok": false' in r.stdout[:40] and '"status"' not in r.stdout[:80]: closed.append("stopped: Keyholder said no: " + r.stdout[:200])
        return r.stdout or json.dumps({"error": r.stderr[-300:]})
    def answer(self, text):
        data = text.encode()
        self.send_response(200); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(data))); self.end_headers(); self.wfile.write(data)

if __name__ == "__main__":
    if sys.argv[1:] == ["spent"]: print(f"${spent(rows()):.4f} of ${LIMIT:.2f}"); sys.exit()
    hold = open(LEDGER + ".lock", "w"); fcntl.flock(hold, fcntl.LOCK_EX | fcntl.LOCK_NB)  # One relay at a time.
    server = ThreadingHTTPServer(("127.0.0.1", int(os.environ.get("PORT", "18792"))), Relay)
    print("relay ready", flush=True); server.serve_forever()
