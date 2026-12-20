# fpsbench

Deterministic headless Rust 5-POV tactical FPS arena for benchmarking AI agents, with a static Three.js WebGL replay viewer.

## Quickstart

### 1. Run a headless match and export a replay trace

```bash
cargo build --release

./target/release/fpsbench match \
  --duration 45 \
  --agents 5 \
  --controller bot \
  --weapon vandal \
  --replay \
  --no-record \
  --seed 101 \
  --out-dir runs/vandal_5v
```

This writes `runs/vandal_5v/replay.json` (compact tick-by-tick positions, yaw/pitch, HP, ammo, weapon, live intent, decision latency, shots, kills, and per-agent analytics).

### 2. Launch the interactive 3D replay viewer

```bash
cd frontend
npm install
npm run build
```

Serve `web-dist/` with any static file server (for example `python3 -m http.server 8765 -d web-dist`) or deploy `web-dist/` directly to static hosting such as Cloudflare Pages.

The viewer loads `/replays/index.json` by default and includes three pre-recorded match traces out of the box:
- GPT-6-Luna vs 4 Bots (30s, 11 eliminations)
- Equal Vandal 5-Agent Deathmatch (45s, 27 eliminations)
- System-1 Heuristic 5-Agent Match (45s, 22 eliminations)

## Viewer Controls

| Input | Action |
|---|---|
| `Space` | Play / pause |
| `1` to `5` | Focus agent and switch to POV camera |
| `O` | Orbit 3D camera |
| `T` | Top-down tactical camera |
| `F` | Director auto-follow camera |
| `P` | First-person POV camera |

## Engine CLI Options

| Flag | Default | Description |
|---|---|---|
| `--duration <secs>` | `300` | Match duration in simulated seconds |
| `--agents <2..5>` | `5` | Number of agents in the arena |
| `--tick-rate <hz>` | `20` | Simulation tick rate (`--replay` runs at 30Hz) |
| `--controller <kind>` | `bot` | `bot`, `static-s1`, `two-brain`, `two-brain-http`, `vision-http`, `mixed-vision-http` |
| `--weapon <name>` | per-role | Force equal weapon for all agents (e.g. `vandal`) |
| `--seed <u64>` | `42` | Deterministic RNG seed |
| `--replay` | off | Export `replay.json` to `--out-dir` |
| `--no-record` | off | Skip MJPEG/video disk frame capture |
| `--out-dir <dir>` | `runs/latest` | Output directory for replay and summary JSON |

## Architecture

| Path | Responsibility |
|---|---|
| `src/sim.rs`, `src/map.rs`, `src/weapon.rs` | Deterministic 3D physics, line-of-sight, hitscan combat, and arena geometry |
| `src/controller.rs`, `src/two_brain.rs`, `src/intent.rs` | Heuristic, System-1/System-2, and HTTP vision/LLM agent controllers |
| `src/replay.rs` | Compact tick-by-tick `replay.json` serializer and match analytics |
| `frontend/src/arena3d.js` | Three.js 3D arena renderer, tracers, POV/orbit/director/top-down cameras |
| `frontend/src/App.jsx`, `frontend/src/styles.css` | SolidJS HUD, match selector, scoreboard, live intent overlays, and timeline scrubber |

## License

MIT
