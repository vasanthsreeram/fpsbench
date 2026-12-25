#!/usr/bin/env python3
"""Saves the results website as plain files, for a public copy.

    tools/export_site.py OUT [http://ADDRESS:PORT]              with `fpsbench site` running
    tools/export_site.py --results FOLDER [http://ADDRESS:PORT]  only the range results, for the `results` branch
"""
import concurrent.futures, json, os, shutil, sys, urllib.request

only = sys.argv[1] == "--results"
if only: del sys.argv[1]
out, base = sys.argv[1], (sys.argv[2:] or ["http://127.0.0.1:8790"])[0]
if not only and os.path.exists(out): sys.exit(f"{out} is already there")
if not only: shutil.copytree("web-dist", out, ignore=shutil.ignore_patterns("replays"))

def get(path): return urllib.request.urlopen(base + path, timeout=60).read()
def put(path, data):
    to = out + path
    os.makedirs(os.path.dirname(to), exist_ok=True)
    open(to, "wb").write(data)

board = json.loads(get("/api/board"))
# A round with another question can not be ranked beside the rest.
board["range"] = [r for r in board["range"] if "older wording" not in r["note"] and r["run"] != "luna-text"]
for r in board["aim"] + board["still"] + board["range"]:
    if "Keyholder" in r["note"]: r["note"] = "answer time includes the way there and back over the network"
if only:
    # The names are paths in the repository, and a colon does not work on every computer.
    put("/board.json", json.dumps(board, indent=1).encode())
    todo = [f"{k}/robot-{i}" for k in ("aim", "still", "range") for i in range(3)] + [f"aim/robot-{i}-half" for i in range(3)] + [f"{k}/{r['run']}" for k in ("aim", "still", "range") for r in board[k]]
    def one(path):
        data = get("/api/" + path); json.loads(data); put("/" + path.replace(":", "-") + ".json", data)
    with concurrent.futures.ThreadPoolExecutor(4) as pool: list(pool.map(one, todo))
    print(f"{len(board['aim'])} new range runs, {len(board['range'])} range runs"); sys.exit()
put("/api/board", json.dumps(board, separators=(",", ":")).encode())
games = [f"/api/{k}/robot-{i}" for k in ("aim", "still", "range") for i in range(3)] + [f"/api/aim/robot-{i}-half" for i in range(3)] + [f"/api/{k}/{r["run"]}" for k in ("aim", "still") for r in board[k]] + [f"/api/range/{r['run']}" for r in board["range"]] + [f"/runs/{r}/replay.json" for r in board["replays"]]
def game(path):
    data = get(path); json.loads(data); put(path, data)
with concurrent.futures.ThreadPoolExecutor(4) as pool: list(pool.map(game, games))
put("/_headers", b"/api/*\n  Content-Type: application/json\n  X-Content-Type-Options: nosniff\n")
print(f"{len(board["aim"])} new range runs, {len(board['range'])} range runs, {len(board['replays'])} matches")
