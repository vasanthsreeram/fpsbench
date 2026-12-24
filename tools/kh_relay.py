#!/usr/bin/env python3
"""Passes exam questions to `kh http`, for a computer that has no Keyholder itself.

Run it where `kh` is, and reach it through SSH, which also ends it:

    ssh -L 18791:127.0.0.1:18791 USER@HOST OPENAI_ITEM=ID GEMINI_ITEM=ID python3 -u - < tools/kh_relay.py

POST /openai or /gemini with a decision request. The reply is what `kh http` prints. No key ever
gets here: Keyholder adds it to the request. It listens on this computer only and knows only the
two addresses below.
"""
import json, os, subprocess, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROUTES = {
    "/openai": (os.environ.get("OPENAI_ITEM", ""), "https://api.openai.com/v1/decisions"),
    "/gemini": (os.environ.get("GEMINI_ITEM", ""), "https://generativelanguage.googleapis.com/v1beta/decisions"),
}

class Relay(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("Content-Length", 0))).decode()
        if self.path not in ROUTES: return self.answer(404, "{}")
        item, url = ROUTES[self.path]
        if self.path in Relay.closed: return self.answer(200, Relay.closed[self.path])
        # Keyholder allows so many requests a minute. Everyone waits together, and tries again.
        for _ in range(60):
            time.sleep(max(0, Relay.pause_until - time.monotonic()))
            r = self.ask(item, url, body)
            if "too many requests" not in r.stdout[:200]: break
            Relay.pause_until = time.monotonic() + 10
        # Keyholder wants its owner to approve more. Never ask again: that would only pile up requests.
        if '"ok": false' in r.stdout[:40] and '"status"' not in r.stdout[:80] and "too many requests; wait" not in r.stdout:
            Relay.closed[self.path] = json.dumps({"ok": False, "error": "stopped: Keyholder wants approval for more"})
        self.answer(200, r.stdout or json.dumps({"ok": False, "error": r.stderr[-300:]}))
    pause_until = 0.0
    closed = {}
    def ask(self, item, url, body):
        return subprocess.run(["/usr/local/bin/kh", "http", item, url, "-X", "POST", "-H", "Content-Type: application/json", "--purpose", "fpsbench decision quiz", "-d", body], capture_output=True, text=True)
    def answer(self, code, text):
        data = text.encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

for path in os.environ.get("CLOSED", "").split():
    Relay.closed[path] = json.dumps({"ok": False, "error": "stopped: Keyholder wants approval for more"})
server = ThreadingHTTPServer(("127.0.0.1", 18791), Relay)
# Ends with the SSH connection that carries it.
def watch():
    parent = os.getppid()
    while os.getppid() == parent: threading.Event().wait(2)
    os._exit(0)
threading.Thread(target=watch, daemon=True).start()
print("relay ready", flush=True)
server.serve_forever()
