import http.server
import json
import os
import socketserver
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PORT = int(os.environ.get("PORT", "8765"))
HOST = os.environ.get("HOST", "127.0.0.1")


class ArenaHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".glb": "model/gltf-binary",
        ".gltf": "model/gltf+json",
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_GET(self):
        self.path = self.path.split("?")[0]
        if self.path == "/" or self.path == "/index.html":
            self.path = "/web-dist/index.html"
            return super().do_GET()
        if self.path.startswith(("/assets/index-", "/replays/")):
            self.path = "/web-dist" + self.path
            return super().do_GET()
        if self.path == "/api/replays":
            replays = []
            runs_dir = ROOT / "runs"
            if runs_dir.exists():
                for p in sorted(runs_dir.glob("**/replay.json"), key=lambda x: x.stat().st_mtime, reverse=True):
                    replays.append({
                        "name": str(p.parent.relative_to(runs_dir)),
                        "url": "/" + str(p.relative_to(ROOT)),
                        "size_kb": round(p.stat().st_size / 1024),
                    })
            payload = json.dumps(replays).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return
        # Nothing else of the project is for the browser.
        if ".." in self.path or self.path.endswith("/") or not self.path.startswith(("/assets/", "/runs/")):
            return self.send_error(404)
        return super().do_GET()

    def log_message(self, format, *args):
        pass


class ThreadedHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    allow_reuse_address = True
    daemon_threads = True


if __name__ == "__main__":
    with ThreadedHTTPServer((HOST, PORT), ArenaHandler) as httpd:
        print(f"FPS Bench 3D Shooter Replay Player listening on http://{HOST}:{PORT}", flush=True)
        httpd.serve_forever()
