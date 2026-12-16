use crate::decision::DecisionTelemetry;
use crate::map::HavenMap;
use crate::render::FrameBuffer;
use crate::sim::{KillEvent, ScoreboardRow, Simulation, TickEventLog};
use crate::two_brain::TwoBrainView;
use serde::Serialize;
use std::fs::{self, File};
use std::io::{BufRead, BufReader, BufWriter, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

#[derive(Debug, Clone, Serialize)]
pub struct FrameIndexRow {
    pub tick: u64,
    pub time: f32,
    pub agent_id: usize,
    pub offset: u64,
    pub len: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct MatchSummary {
    pub duration_secs: f32,
    pub simulated_secs: f32,
    pub ticks: u64,
    pub wall_secs: f64,
    pub sim_ticks_per_sec: f64,
    pub rendered_pov_frames: u64,
    pub effective_pov_fps: f64,
    pub effective_5pov_fps: f64,
    pub resolution: [usize; 2],
    pub winner: Option<String>,
    pub total_kills: u32,
    pub total_headshots: u32,
    pub headshot_pct: f32,
    pub controllers: Vec<String>,
    pub scoreboard: Vec<ScoreboardRow>,
    pub sample_images: Vec<String>,
    pub pov_streams: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub two_brain: Vec<TwoBrainView>,
}

pub struct SpectatorState {
    pub latest_jpeg: Vec<Vec<u8>>,
    pub latest_state_json: String,
    pub map_json: String,
    pub finished: bool,
}

pub struct SpectatorHub {
    pub state: Arc<Mutex<SpectatorState>>,
}

impl SpectatorHub {
    pub fn new(num_agents: usize) -> Self {
        Self {
            state: Arc::new(Mutex::new(SpectatorState {
                latest_jpeg: vec![Vec::new(); num_agents],
                latest_state_json: "{}".to_string(),
                map_json: "{}".to_string(),
                finished: false,
            })),
        }
    }

    pub fn set_map(&self, map: &HavenMap) {
        let boxes: Vec<serde_json::Value> = map
            .boxes
            .iter()
            .map(|b| {
                serde_json::json!({
                    "min": [b.min.x, b.min.y, b.min.z],
                    "max": [b.max.x, b.max.y, b.max.z],
                    "color": b.color,
                    "solid": b.solid,
                })
            })
            .collect();
        let payload = serde_json::json!({
            "width": map.width,
            "depth": map.depth,
            "boxes": boxes,
        });
        if let Ok(mut guard) = self.state.lock() {
            guard.map_json = payload.to_string();
        }
    }

    pub fn publish_frame(&self, agent_id: usize, jpeg: &[u8]) {
        if let Ok(mut guard) = self.state.lock() {
            if agent_id < guard.latest_jpeg.len() {
                guard.latest_jpeg[agent_id].clear();
                guard.latest_jpeg[agent_id].extend_from_slice(jpeg);
            }
        }
    }

    pub fn publish_state(&self, sim: &Simulation, fps: f64, two_brain: &[TwoBrainView]) {
        let payload = serde_json::json!({
            "tick": sim.tick,
            "time": sim.time,
            "remaining": sim.remaining_time(),
            "fps": fps,
            "abilities_enabled": sim.abilities_enabled,
            "scoreboard": sim.scoreboard(),
            "killfeed": sim.killfeed.iter().rev().take(6).collect::<Vec<_>>(),
            "two_brain": two_brain,
        });
        if let Ok(mut guard) = self.state.lock() {
            guard.latest_state_json = payload.to_string();
        }
    }

    pub fn mark_finished(&self) {
        if let Ok(mut guard) = self.state.lock() {
            guard.finished = true;
        }
    }

    pub fn spawn_http_server(&self, port: u16) -> std::io::Result<u16> {
        let listener = TcpListener::bind(("127.0.0.1", port))?;
        let bound_port = listener.local_addr()?.port();
        let shared = Arc::clone(&self.state);
        thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let st = Arc::clone(&shared);
                thread::spawn(move || {
                    handle_http_client(stream, st);
                });
            }
        });
        Ok(bound_port)
    }
}

fn handle_http_client(mut stream: TcpStream, state: Arc<Mutex<SpectatorState>>) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    let mut reader = BufReader::new(match stream.try_clone() {
        Ok(s) => s,
        Err(_) => return,
    });
    let mut req_line = String::new();
    if reader.read_line(&mut req_line).is_err() {
        return;
    }
    let path_only = req_line
        .split_whitespace()
        .nth(1)
        .unwrap_or("/")
        .split('?')
        .next()
        .unwrap_or("/");
    let path = path_only;

    if path == "/" {
        let html = spectator_html();
        let resp = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            html.len(),
            html
        );
        let _ = stream.write_all(resp.as_bytes());
        return;
    }

    if path == "/api/state" {
        let body = state
            .lock()
            .map(|g| g.latest_state_json.clone())
            .unwrap_or_else(|_| "{}".to_string());
        let resp = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nCache-Control: no-store\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            body.len(),
            body
        );
        let _ = stream.write_all(resp.as_bytes());
        return;
    }

    if path == "/api/map" {
        let body = state
            .lock()
            .map(|g| g.map_json.clone())
            .unwrap_or_else(|_| "{}".to_string());
        let resp = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nCache-Control: no-store\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            body.len(),
            body
        );
        let _ = stream.write_all(resp.as_bytes());
        return;
    }

    if path == "/api/leaderboard" {
        let body = fs::read_to_string("runs/leaderboard.json").unwrap_or_else(|_| "{}".to_string());
        let resp = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nCache-Control: no-store\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            body.len(),
            body
        );
        let _ = stream.write_all(resp.as_bytes());
        return;
    }

    if let Some(rel) = path.strip_prefix("/assets/") {
        if !rel.contains("..") && !rel.starts_with('/') {
            let asset_path = Path::new("assets").join(rel);
            if let Ok(bytes) = fs::read(&asset_path) {
                let ctype = if rel.ends_with(".png") {
                    "image/png"
                } else {
                    "image/jpeg"
                };
                let hdr = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: {}\r\nCache-Control: max-age=300\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    ctype,
                    bytes.len()
                );
                let _ = stream.write_all(hdr.as_bytes());
                let _ = stream.write_all(&bytes);
                return;
            }
        }
        let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n");
        return;
    }

    if let Some(rest) = path.strip_prefix("/pov/") {
        let idx = rest
            .trim_end_matches(".jpg")
            .parse::<usize>()
            .unwrap_or(99);
        let bytes = state
            .lock()
            .ok()
            .and_then(|g| g.latest_jpeg.get(idx).cloned())
            .unwrap_or_default();
        if bytes.is_empty() {
            let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n");
            return;
        }
        let hdr = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: image/jpeg\r\nCache-Control: no-store\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
            bytes.len()
        );
        let _ = stream.write_all(hdr.as_bytes());
        let _ = stream.write_all(&bytes);
        return;
    }

    if let Some(rest) = path.strip_prefix("/stream/") {
        let idx = rest.parse::<usize>().unwrap_or(99);
        let hdr = "HTTP/1.1 200 OK\r\nContent-Type: multipart/x-mixed-replace; boundary=frame\r\nCache-Control: no-store\r\n\r\n";
        if stream.write_all(hdr.as_bytes()).is_err() {
            return;
        }
        loop {
            let (frame, done) = match state.lock() {
                Ok(g) => (
                    g.latest_jpeg.get(idx).cloned().unwrap_or_default(),
                    g.finished,
                ),
                Err(_) => break,
            };
            if !frame.is_empty() {
                let part_hdr = format!(
                    "--frame\r\nContent-Type: image/jpeg\r\nContent-Length: {}\r\n\r\n",
                    frame.len()
                );
                if stream.write_all(part_hdr.as_bytes()).is_err()
                    || stream.write_all(&frame).is_err()
                    || stream.write_all(b"\r\n").is_err()
                {
                    break;
                }
            }
            if done {
                break;
            }
            thread::sleep(Duration::from_millis(80));
        }
        return;
    }

    let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n");
}

fn spectator_html() -> &'static str {
    include_str!("../web/spectator.html")
}

pub struct MatchRecorder {
    pub out_dir: PathBuf,
    replay_writer: BufWriter<File>,
    index_writer: BufWriter<File>,
    pov_writers: Vec<BufWriter<File>>,
    pov_offsets: Vec<u64>,
    pub pov_paths: Vec<String>,
    pub sample_paths: Vec<String>,
    pub jpeg_quality: u8,
    max_samples: usize,
}

impl MatchRecorder {
    pub fn new(out_dir: &Path, agent_names: &[String], jpeg_quality: u8) -> std::io::Result<Self> {
        let pov_dir = out_dir.join("pov");
        let samples_dir = out_dir.join("samples");
        fs::create_dir_all(&pov_dir)?;
        fs::create_dir_all(&samples_dir)?;

        let replay_writer = BufWriter::new(File::create(out_dir.join("replay.jsonl"))?);
        let index_writer = BufWriter::new(File::create(pov_dir.join("index.jsonl"))?);

        let mut pov_writers = Vec::with_capacity(agent_names.len());
        let mut pov_paths = Vec::with_capacity(agent_names.len());
        for (i, name) in agent_names.iter().enumerate() {
            let p = pov_dir.join(format!("agent_{}_{}.mjpeg", i, name.to_ascii_lowercase()));
            pov_paths.push(p.display().to_string());
            pov_writers.push(BufWriter::new(File::create(&p)?));
        }

        Ok(Self {
            out_dir: out_dir.to_path_buf(),
            replay_writer,
            index_writer,
            pov_writers,
            pov_offsets: vec![0; agent_names.len()],
            pov_paths,
            sample_paths: Vec::new(),
            jpeg_quality,
            max_samples: 24,
        })
    }

    pub fn write_tick_log(&mut self, log: &TickEventLog) {
        if let Ok(line) = serde_json::to_string(log) {
            let _ = writeln!(self.replay_writer, "{}", line);
        }
    }

    pub fn record_pov_jpeg(&mut self, tick: u64, time: f32, agent_id: usize, jpeg: &[u8]) {
        if agent_id >= self.pov_writers.len() {
            return;
        }
        let offset = self.pov_offsets[agent_id];
        if self.pov_writers[agent_id].write_all(jpeg).is_ok() {
            self.pov_offsets[agent_id] += jpeg.len() as u64;
            let row = FrameIndexRow {
                tick,
                time,
                agent_id,
                offset,
                len: jpeg.len(),
            };
            if let Ok(line) = serde_json::to_string(&row) {
                let _ = writeln!(self.index_writer, "{}", line);
            }
        }
    }

    pub fn save_sample_png(&mut self, tag: &str, agent_id: usize, agent_name: &str, tick: u64, fb: &FrameBuffer) {
        if self.sample_paths.len() >= self.max_samples {
            return;
        }
        let fname = format!(
            "agent_{}_{}_{}_t{:04}.png",
            agent_id,
            agent_name.to_ascii_lowercase(),
            tag,
            tick
        );
        let path = self.out_dir.join("samples").join(fname);
        let bytes = fb.encode_png();
        if fs::write(&path, bytes).is_ok() {
            self.sample_paths.push(path.display().to_string());
        }
    }

    pub fn maybe_save_kill_samples(
        &mut self,
        kills: &[KillEvent],
        tick: u64,
        fbs: &[FrameBuffer],
        names: &[String],
    ) {
        for k in kills {
            let tag = if k.headshot { "headshot" } else { "kill" };
            if k.killer_id < fbs.len() {
                self.save_sample_png(tag, k.killer_id, &names[k.killer_id], tick, &fbs[k.killer_id]);
            }
        }
    }

    pub fn finish(&mut self, summary: &MatchSummary) -> std::io::Result<()> {
        let _ = self.replay_writer.flush();
        let _ = self.index_writer.flush();
        for w in &mut self.pov_writers {
            let _ = w.flush();
        }
        let summary_json = serde_json::to_string_pretty(summary).unwrap_or_else(|_| "{}".to_string());
        fs::write(self.out_dir.join("match_summary.json"), summary_json)
    }
}

pub struct DecisionLog {
    writer: BufWriter<File>,
}

impl DecisionLog {
    pub fn new(path: &Path) -> std::io::Result<Self> {
        Ok(Self {
            writer: BufWriter::new(File::create(path)?),
        })
    }

    pub fn write(&mut self, d: &DecisionTelemetry) {
        if let Ok(line) = serde_json::to_string(d) {
            let _ = writeln!(self.writer, "{}", line);
        }
    }

    pub fn flush(&mut self) {
        let _ = self.writer.flush();
    }
}

pub struct BroadcastRecorder {
    pub dir: PathBuf,
    pub mjpeg_path: PathBuf,
    writer: BufWriter<File>,
    pub frames: u64,
    pub fps: u32,
    quality: u8,
}

impl BroadcastRecorder {
    pub fn new(out_dir: &Path, fps: u32, quality: u8) -> std::io::Result<Self> {
        fs::create_dir_all(out_dir)?;
        let mjpeg_path = out_dir.join("broadcast.mjpeg");
        Ok(Self {
            dir: out_dir.to_path_buf(),
            writer: BufWriter::with_capacity(1 << 22, File::create(&mjpeg_path)?),
            mjpeg_path,
            frames: 0,
            fps,
            quality,
        })
    }

    pub fn push(&mut self, fb: &FrameBuffer) {
        let jpeg = fb.encode_jpeg(self.quality);
        if self.writer.write_all(&jpeg).is_ok() {
            self.frames += 1;
        }
    }

    pub fn finish(&mut self) -> std::io::Result<PathBuf> {
        self.writer.flush()?;
        let script = self.dir.join("encode_on_hcserver.sh");
        fs::write(&script, encode_script(self.fps, self.frames))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&script, fs::Permissions::from_mode(0o755))?;
        }
        Ok(script)
    }
}

fn encode_script(fps: u32, frames: u64) -> String {
    let secs = frames as f64 / fps.max(1) as f64;
    let picks: Vec<String> = [0.2, 0.5, 0.8]
        .iter()
        .map(|f| format!("{:.2}", secs * f))
        .collect();
    format!(
        r#"#!/usr/bin/env bash
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
RUN="$(basename "$HERE")"
HOST="${{VAL_ARENA_ENCODE_HOST:-hcserver}}"
RDIR="val-arena-renders/$RUN"
ssh "$HOST" "mkdir -p $RDIR"
rsync -a "$HERE/broadcast.mjpeg" "$HOST:$RDIR/"
ssh "$HOST" "export PATH=/opt/homebrew/bin:/usr/local/bin:\$PATH; cd $RDIR && ffmpeg -y -loglevel error -f mjpeg -framerate {fps} -i broadcast.mjpeg -c:v libx264 -preset slow -crf 16 -pix_fmt yuv420p -r {fps} -movflags +faststart broadcast_1080p{fps}.mp4 && i=1 && for t in {picks}; do ffmpeg -y -loglevel error -ss \$t -i broadcast_1080p{fps}.mp4 -frames:v 1 keyframe_\$i.png; i=\$((i+1)); done && ffprobe -v error -select_streams v:0 -show_entries stream=width,height,r_frame_rate,nb_frames -of compact broadcast_1080p{fps}.mp4"
rsync -a "$HOST:$RDIR/broadcast_1080p{fps}.mp4" "$HOST:$RDIR/keyframe_*.png" "$HERE/"
echo "$HERE/broadcast_1080p{fps}.mp4"
"#,
        fps = fps,
        picks = picks.join(" ")
    )
}
