use std::env;
use std::fs;
use std::path::PathBuf;
use std::thread;
use std::time::{Duration, Instant};
use fpsbench::controller::{
    AgentController, AgyGeminiController, BotController, BotDifficulty, ObservationFrame,
    VisionHttpController,
};
use fpsbench::decision::{DecisionTelemetry, ModelAgent};
use fpsbench::math::Vec3;
use fpsbench::recorder::{BroadcastRecorder, DecisionLog, MatchRecorder, MatchSummary, SpectatorHub};
use fpsbench::render::{BroadcastLayout, FrameBuffer, Renderer};
use fpsbench::replay::ReplayRecorder;
use fpsbench::sim::{AgentAction, DifficultyPreset, KillEvent, Simulation};
use fpsbench::two_brain::{
    S1HarnessConfig, S2Backend, S2Settings, TwoBrainController, TwoBrainView,
};

struct Config {
    mode: String,
    duration: f32,
    num_agents: usize,
    tick_rate: u32,
    width: usize,
    height: usize,
    record_fps: u32,
    out_dir: PathBuf,
    seed: u64,
    controller: String,
    model: String,
    s2_model: String,
    s2_models: Vec<String>,
    s2_interval: f32,
    s2_cooldown: f32,
    s2_vision: bool,
    memory_frames: usize,
    abilities_enabled: bool,
    pace: Option<f32>,
    kh_item: String,
    endpoint: String,
    vision_endpoints: Vec<String>,
    vision_models: Vec<String>,
    async_vision: bool,
    vision_interval: u64,
    stream_port: Option<u16>,
    no_record: bool,
    bench_frames: u32,
    probe_steps: u32,
    broadcast: bool,
    replay: bool,
    weapon: Option<String>,
    preset: DifficultyPreset,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            mode: "match".to_string(),
            duration: 300.0,
            num_agents: 5,
            tick_rate: 20,
            width: 512,
            height: 288,
            record_fps: 5,
            out_dir: PathBuf::from("runs/latest"),
            seed: 42,
            controller: "bot".to_string(),
            model: "nvidia/nemotron-3.5-super-vl:free".to_string(),
            s2_model: "nvidia/nemotron-3.5-super-vl:free".to_string(),
            s2_models: Vec::new(),
            s2_interval: 12.0,
            s2_cooldown: 5.0,
            s2_vision: false,
            memory_frames: 6,
            abilities_enabled: false,
            pace: None,
            kh_item: "a6e30252-5309-4f1b-9ee3-b4f3009ec29d".to_string(),
            endpoint: "https://openrouter.ai/api/v1/chat/completions".to_string(),
            vision_endpoints: Vec::new(),
            vision_models: Vec::new(),
            async_vision: false,
            vision_interval: 10,
            stream_port: None,
            no_record: false,
            bench_frames: 200,
            probe_steps: 6,
            broadcast: false,
            replay: false,
            weapon: None,
            preset: DifficultyPreset::Standard,
        }
    }
}

fn print_help() {
    println!("fpsbench - Lightweight Rust Valorant-style 5-POV Deathmatch AI Arena");
    println!();
    println!("USAGE:");
    println!("  fpsbench [match|bench|probe-vision] [OPTIONS]");
    println!();
    println!("OPTIONS:");
    println!("  --duration <secs>        Match duration in seconds (default: 300)");
    println!("  --agents <2..5>          Number of agents (default: 5)");
    println!("  --tick-rate <hz>         Simulation tick rate (default: 20)");
    println!("  --width <px>             POV frame width (default: 512)");
    println!("  --height <px>            POV frame height (default: 288)");
    println!("  --record-fps <hz>        5-POV MJPEG capture rate (default: 5)");
    println!("  --out-dir <dir>          Output directory for replays/POVs (default: runs/latest)");
    println!("  --seed <u64>             Deterministic match seed (default: 42)");
    println!("  --controller <kind>      bot | static-s1 | two-brain | two-brain-http | vision-kh | vision-http | agy | mixed-vision-kh | mixed-vision-http | mixed-agy");
    println!("  --model <id>             Vision model identifier");
    println!("  --s2-model <id>          System 2 LLM model identifier (default: nvidia/nemotron-3.5-super-vl:free)");
    println!("  --s2-models <csv>        Comma-separated S2 models for multi-model arena (agents 0..N)");
    println!("  --s2-interval <secs>     Simulated seconds between periodic S2 updates (default: 12)");
    println!("  --s2-cooldown <secs>     Minimum simulated seconds between S2 updates (default: 5)");
    println!("  --memory-frames <n>      N-frame attention/memory window for System 2 (default: 6)");
    println!("  --abilities              Enable agent abilities (disabled by default in Deathmatch)");
    println!("  --s2-vision              Attach POV JPEG frame to S2 LLM prompts");
    println!("  --pace <mult>            Wall-clock sim speed multiplier (0=unpaced, 1=realtime, 2=2x)");
    println!("  --kh-item <id>           Keyholder credential item ID for kh http");
    println!("  --endpoint <url>         OpenAI-compatible chat/completions URL");
    println!("  --vision-interval <n>    Ticks between vision model calls (default: 10)");
    println!("  --stream-port <port>     Enable live HTTP 5-POV spectator server on localhost");
    println!("  --no-record              Disable disk frame recording");
    println!("  --broadcast              Record a 1920x1080 60fps featured+grid broadcast (sim runs at 60Hz)");
    println!("  --weapon <name>          Force equal weapon for all agents");
    println!("  --preset <mode>          Difficulty preset: standard | accessible (default: standard)");
    println!("  --frames <n>             Frames per agent in bench mode (default: 200)");
    println!("  --steps <n>              Closed-loop steps in probe-vision mode (default: 6)");
}

fn parse_args() -> Result<Config, String> {
    let mut cfg = Config::default();
    let args: Vec<String> = env::args().skip(1).collect();
    let mut i = 0;

    if let Some(first) = args.first() {
        if matches!(first.as_str(), "match" | "bench" | "probe-vision") {
            cfg.mode = first.clone();
            i = 1;
        } else if first == "-h" || first == "--help" {
            print_help();
            std::process::exit(0);
        }
    }

    while i < args.len() {
        let key = args[i].as_str();
        let next_val = |idx: usize| -> Result<String, String> {
            args.get(idx + 1)
                .cloned()
                .ok_or_else(|| format!("missing value for {}", key))
        };
        match key {
            "-h" | "--help" => {
                print_help();
                std::process::exit(0);
            }
            "--duration" => {
                cfg.duration = next_val(i)?.parse().map_err(|_| "invalid --duration")?;
                i += 2;
            }
            "--agents" => {
                cfg.num_agents = next_val(i)?.parse().map_err(|_| "invalid --agents")?;
                i += 2;
            }
            "--tick-rate" => {
                cfg.tick_rate = next_val(i)?.parse().map_err(|_| "invalid --tick-rate")?;
                i += 2;
            }
            "--width" => {
                cfg.width = next_val(i)?.parse().map_err(|_| "invalid --width")?;
                i += 2;
            }
            "--height" => {
                cfg.height = next_val(i)?.parse().map_err(|_| "invalid --height")?;
                i += 2;
            }
            "--record-fps" => {
                cfg.record_fps = next_val(i)?.parse().map_err(|_| "invalid --record-fps")?;
                i += 2;
            }
            "--out-dir" => {
                cfg.out_dir = PathBuf::from(next_val(i)?);
                i += 2;
            }
            "--seed" => {
                cfg.seed = next_val(i)?.parse().map_err(|_| "invalid --seed")?;
                i += 2;
            }
            "--controller" => {
                cfg.controller = next_val(i)?;
                i += 2;
            }
            "--model" => {
                cfg.model = next_val(i)?;
                i += 2;
            }
            "--s2-model" => {
                cfg.s2_model = next_val(i)?;
                i += 2;
            }
            "--s2-models" => {
                cfg.s2_models = next_val(i)?
                    .split(',')
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .collect();
                i += 2;
            }
            "--s2-interval" => {
                cfg.s2_interval = next_val(i)?.parse().map_err(|_| "invalid --s2-interval")?;
                i += 2;
            }
            "--s2-cooldown" => {
                cfg.s2_cooldown = next_val(i)?.parse().map_err(|_| "invalid --s2-cooldown")?;
                i += 2;
            }
            "--memory-frames" => {
                cfg.memory_frames = next_val(i)?
                    .parse()
                    .map_err(|_| "invalid --memory-frames")?;
                i += 2;
            }
            "--abilities" => {
                cfg.abilities_enabled = true;
                i += 1;
            }
            "--s2-vision" => {
                cfg.s2_vision = true;
                i += 1;
            }
            "--pace" => {
                cfg.pace = Some(next_val(i)?.parse().map_err(|_| "invalid --pace")?);
                i += 2;
            }
            "--kh-item" => {
                cfg.kh_item = next_val(i)?;
                i += 2;
            }
            "--endpoint" => {
                cfg.endpoint = next_val(i)?;
                i += 2;
            }
            "--vision-endpoints" => {
                cfg.vision_endpoints = next_val(i)?
                    .split(',')
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .collect();
                i += 2;
            }
            "--vision-models" => {
                cfg.vision_models = next_val(i)?
                    .split(',')
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .collect();
                i += 2;
            }
            "--async-vision" => {
                cfg.async_vision = true;
                i += 1;
            }
            "--vision-interval" => {
                cfg.vision_interval = next_val(i)?
                    .parse()
                    .map_err(|_| "invalid --vision-interval")?;
                i += 2;
            }
            "--stream-port" => {
                cfg.stream_port = Some(next_val(i)?.parse().map_err(|_| "invalid --stream-port")?);
                i += 2;
            }
            "--broadcast" => {
                cfg.broadcast = true;
                i += 1;
            }
            "--replay" => {
                cfg.replay = true;
                i += 1;
            }
            "--weapon" => {
                cfg.weapon = Some(next_val(i)?);
                i += 2;
            }
            "--preset" => {
                let val = next_val(i)?;
                cfg.preset = match val.to_ascii_lowercase().as_str() {
                    "accessible" | "easy" => DifficultyPreset::Accessible,
                    "standard" | "normal" => DifficultyPreset::Standard,
                    _ => return Err(format!("invalid --preset: {}", val)),
                };
                i += 2;
            }
            "--no-record" => {
                cfg.no_record = true;
                i += 1;
            }
            "--frames" => {
                cfg.bench_frames = next_val(i)?.parse().map_err(|_| "invalid --frames")?;
                i += 2;
            }
            "--steps" => {
                cfg.probe_steps = next_val(i)?.parse().map_err(|_| "invalid --steps")?;
                i += 2;
            }
            other => return Err(format!("unknown argument: {}", other)),
        }
    }

    if cfg.broadcast {
        cfg.tick_rate = 60;
        cfg.record_fps = 0;
    }
    if cfg.replay {
        cfg.tick_rate = 30;
        cfg.record_fps = 0;
        cfg.no_record = true;
    }
    Ok(cfg)
}

fn build_controllers(cfg: &Config, num_agents: usize) -> Vec<Box<dyn AgentController>> {
    let trace_path = cfg.out_dir.join("vision_trace.jsonl");
    let agy_tmp = cfg.out_dir.join("tmp");
    let mut ctrls: Vec<Box<dyn AgentController>> = Vec::with_capacity(num_agents);

    for i in 0..num_agents {
        let agent_endpoint = cfg
            .vision_endpoints
            .get(i)
            .cloned()
            .unwrap_or_else(|| cfg.endpoint.clone());
        let agent_model = cfg
            .vision_models
            .get(i)
            .cloned()
            .unwrap_or_else(|| cfg.model.clone());
        let accessible = cfg.preset == DifficultyPreset::Accessible;
        let make_vision_kh = || -> Box<dyn AgentController> {
            Box::new(
                VisionHttpController::new(
                    agent_endpoint.clone(),
                    agent_model.clone(),
                    Some(cfg.kh_item.clone()),
                    cfg.vision_interval,
                    Some(trace_path.clone()),
                )
                .with_context_frames(cfg.memory_frames.max(1))
                .with_async_mode(cfg.async_vision)
                .with_accessible_mode(accessible),
            )
        };
        let make_vision_http = || -> Box<dyn AgentController> {
            Box::new(
                VisionHttpController::new(
                    agent_endpoint.clone(),
                    agent_model.clone(),
                    None,
                    cfg.vision_interval,
                    Some(trace_path.clone()),
                )
                .with_context_frames(cfg.memory_frames.max(1))
                .with_async_mode(cfg.async_vision)
                .with_accessible_mode(accessible),
            )
        };
        let make_agy = || -> Box<dyn AgentController> {
            Box::new(AgyGeminiController::new(
                cfg.model.clone(),
                agy_tmp.clone(),
                cfg.vision_interval,
                Some(trace_path.clone()),
            ))
        };
        let make_bot = |idx: usize| -> Box<dyn AgentController> {
            let diff = if accessible {
                BotDifficulty::Accessible
            } else {
                BotDifficulty::Standard
            };
            Box::new(
                BotController::new(
                    cfg.seed.wrapping_add((idx as u64 + 1) * 7919),
                    (idx * 4) % 20,
                )
                .with_difficulty(diff),
            )
        };
        let make_static_s1 = |idx: usize| -> Box<dyn AgentController> {
            Box::new(TwoBrainController::new(
                idx,
                cfg.seed.wrapping_add((idx as u64 + 1) * 7919),
                (idx * 4) % 20,
                S1HarnessConfig::default(),
                S2Settings {
                    backend: S2Backend::Disabled,
                    ..S2Settings::default()
                },
            ))
        };
        let make_two_brain = |idx: usize, use_kh: bool, model_id: String| -> Box<dyn AgentController> {
            let s2_log = if idx == 0 {
                cfg.out_dir.join("s2_reconfigs.jsonl")
            } else {
                cfg.out_dir.join(format!("s2_reconfigs_agent_{}.jsonl", idx))
            };
            let _ = fs::remove_file(&s2_log);
            Box::new(TwoBrainController::new(
                idx,
                cfg.seed.wrapping_add((idx as u64 + 1) * 7919),
                (idx * 4) % 20,
                S1HarnessConfig::default(),
                S2Settings {
                    backend: S2Backend::Http {
                        endpoint: cfg.endpoint.clone(),
                        model: model_id,
                        kh_item: if use_kh {
                            Some(cfg.kh_item.clone())
                        } else {
                            None
                        },
                        include_vision: cfg.s2_vision,
                    },
                    interval_secs: cfg.s2_interval,
                    min_cooldown_secs: cfg.s2_cooldown,
                    memory_window: cfg.memory_frames,
                    log_path: Some(s2_log),
                    verbose: true,
                },
            ))
        };

        let ctrl = if !cfg.s2_models.is_empty() && i < cfg.s2_models.len() {
            let m = &cfg.s2_models[i];
            if m.eq_ignore_ascii_case("static-s1") {
                make_static_s1(i)
            } else if m.eq_ignore_ascii_case("bot") {
                make_bot(i)
            } else {
                make_two_brain(i, true, m.clone())
            }
        } else {
            match cfg.controller.as_str() {
                "vision-kh" => make_vision_kh(),
                "vision-http" => make_vision_http(),
                "agy" => make_agy(),
                "mixed-vision-kh" if i == 0 => make_vision_kh(),
                "mixed-vision-http" if i == 0 => make_vision_http(),
                "mixed-agy" if i == 0 => make_agy(),
                "static-s1" if i == 0 => make_static_s1(i),
                "two-brain" if i == 0 => make_two_brain(i, true, cfg.s2_model.clone()),
                "two-brain-http" if i == 0 => make_two_brain(i, false, cfg.s2_model.clone()),
                _ => make_bot(i),
            }
        };
        ctrls.push(ctrl);
    }

    ctrls
}

struct Director {
    featured: usize,
    hold: f32,
}

impl Director {
    fn update(&mut self, sim: &Simulation, kills: &[KillEvent]) {
        self.hold += sim.dt;
        if let Some(k) = kills.iter().rev().find(|k| k.killer_id != self.featured) {
            if self.hold > 2.5 {
                self.cut_to(k.killer_id);
            }
            return;
        }
        if !sim.agents[self.featured].alive && self.hold > 1.5 {
            if let Some(next) = sim.scoreboard().iter().find(|r| r.alive) {
                self.cut_to(next.id);
            }
        }
    }

    fn cut_to(&mut self, id: usize) {
        self.featured = id;
        self.hold = 0.0;
    }
}

struct Broadcast {
    layout: BroadcastLayout,
    featured_fb: FrameBuffer,
    canvas: FrameBuffer,
    recorder: Option<BroadcastRecorder>,
    director: Director,
}

fn observe(
    renderer: &Renderer,
    sim: &Simulation,
    fbs: &mut [FrameBuffer],
    wanted: &[bool],
    featured: Option<(usize, &mut FrameBuffer)>,
    telemetry: &[Option<DecisionTelemetry>],
) -> u64 {
    let mut count = 0;
    std::thread::scope(|s| {
        if let Some((id, fb)) = featured {
            count += 1;
            let d = telemetry[id].as_ref();
            s.spawn(move || renderer.render_pov_with(sim, id, fb, d));
        }
        for (id, fb) in fbs.iter_mut().enumerate() {
            if wanted[id] {
                count += 1;
                let d = telemetry[id].as_ref();
                s.spawn(move || renderer.render_pov_with(sim, id, fb, d));
            }
        }
    });
    count
}

fn sync_model_stats(sim: &mut Simulation, agents: &[ModelAgent]) {
    for a in agents {
        let tel = a.controller.telemetry();
        let agent = &mut sim.agents[a.agent_id];
        agent.model_label = tel.model_label;
        agent.model_id = tel.model_id;
        agent.stats.prompt_tokens = tel.prompt_tokens;
        agent.stats.completion_tokens = tel.completion_tokens;
        agent.stats.total_tokens = tel.total_tokens;
        agent.stats.cost_usd = tel.cost_usd;
        agent.stats.avg_latency_ms = tel.avg_latency_ms;
    }
}

fn run_match(cfg: &Config) -> Result<(), String> {
    fs::create_dir_all(&cfg.out_dir).map_err(|e| e.to_string())?;
    let mut sim = Simulation::new(cfg.num_agents, cfg.duration, cfg.tick_rate, cfg.seed);
    sim.set_preset(cfg.preset);
    sim.abilities_enabled = cfg.abilities_enabled;
    if let Some(ref w) = cfg.weapon {
        let kind = fpsbench::weapon::WeaponKind::from_str_loose(w)
            .ok_or_else(|| format!("unknown --weapon: {}", w))?;
        sim.set_forced_weapon(kind);
    }
    let renderer = Renderer::new(&sim.map);
    let n = sim.agents.len();
    let mut agents: Vec<ModelAgent> = build_controllers(cfg, n)
        .into_iter()
        .enumerate()
        .map(|(i, c)| ModelAgent::new(i, c))
        .collect();
    sync_model_stats(&mut sim, &agents);
    let controller_labels: Vec<String> = agents.iter().map(|a| a.model.clone()).collect();
    let agent_names: Vec<String> = sim
        .agents
        .iter()
        .map(|a| a.archetype.name.to_string())
        .collect();

    let mut recorder = if cfg.no_record {
        None
    } else {
        Some(MatchRecorder::new(&cfg.out_dir, &agent_names, 72).map_err(|e| e.to_string())?)
    };
    let mut decision_log = if cfg.no_record {
        None
    } else {
        Some(DecisionLog::new(&cfg.out_dir.join("decisions.jsonl")).map_err(|e| e.to_string())?)
    };

    let hub = SpectatorHub::new(n);
    hub.set_map(&sim.map);
    if let Some(port) = cfg.stream_port {
        let bound_port = hub
            .spawn_http_server(port)
            .map_err(|e| format!("failed to bind spectator port {}: {}", port, e))?;
        println!("Spectator stream listening on http://127.0.0.1:{}", bound_port);
    }

    let mut broadcast = if cfg.broadcast {
        let layout = BroadcastLayout::hd1080();
        let rec = if cfg.no_record {
            None
        } else {
            Some(BroadcastRecorder::new(&cfg.out_dir, cfg.tick_rate, 92).map_err(|e| e.to_string())?)
        };
        Some(Broadcast {
            featured_fb: FrameBuffer::new(layout.featured_w, layout.featured_h),
            canvas: FrameBuffer::new(layout.width, layout.height),
            layout,
            recorder: rec,
            director: Director { featured: 0, hold: 0.0 },
        })
    } else {
        None
    };

    let (pov_w, pov_h) = match &broadcast {
        Some(b) => (b.layout.tile_w, b.layout.tile_h),
        None => (cfg.width, cfg.height),
    };
    let mut fbs: Vec<FrameBuffer> = (0..n).map(|_| FrameBuffer::new(pov_w, pov_h)).collect();
    let mut jpegs: Vec<Vec<u8>> = vec![Vec::new(); n];
    let mut telemetry: Vec<Option<DecisionTelemetry>> = vec![None; n];
    let mut replay_rec = if cfg.replay {
        let model_names: Vec<String> = agents.iter().map(|a| a.model.clone()).collect();
        Some(ReplayRecorder::new(&sim, &model_names, cfg.tick_rate, cfg.seed))
    } else {
        None
    };

    let record_stride = if cfg.record_fps == 0 {
        u64::MAX
    } else {
        (cfg.tick_rate / cfg.record_fps.max(1)).max(1) as u64
    };

    let start = Instant::now();
    let mut rendered_pov_frames: u64 = 0;
    let total_ticks = (cfg.duration * cfg.tick_rate as f32).ceil() as u64;
    let mid_sample_tick = (total_ticks / 2).max(2);

    let effective_pace = cfg.pace.unwrap_or_else(|| {
        if matches!(cfg.controller.as_str(), "two-brain" | "two-brain-http") {
            2.0
        } else {
            0.0
        }
    });

    while !sim.is_finished() {
        let tick_wall_start = Instant::now();
        let should_record_tick = record_stride != u64::MAX && sim.tick % record_stride == 0;
        let should_save_initial = sim.tick == 1;
        let should_save_mid = sim.tick == mid_sample_tick;
        let always = should_record_tick
            || should_save_initial
            || should_save_mid
            || cfg.stream_port.is_some()
            || broadcast.is_some();

        let wanted: Vec<bool> = agents.iter().map(|a| always || a.wants_frame()).collect();
        let featured = broadcast
            .as_mut()
            .map(|b| (b.director.featured, &mut b.featured_fb));
        rendered_pov_frames += observe(&renderer, &sim, &mut fbs, &wanted, featured, &telemetry);

        for i in 0..n {
            if agents[i].wants_frame() || should_record_tick || cfg.stream_port.is_some() {
                jpegs[i] = fbs[i].encode_jpeg(72);
            }
        }

        if let Some(b) = broadcast.as_mut() {
            b.layout
                .compose(&mut b.canvas, &sim, b.director.featured, &b.featured_fb, &fbs, &telemetry);
            if let Some(rec) = b.recorder.as_mut() {
                rec.push(&b.canvas);
            }
        }

        let mut actions = Vec::with_capacity(n);
        for i in 0..n {
            let act = if agents[i].wants_frame() {
                let obs = ObservationFrame {
                    tick: sim.tick,
                    agent_id: i,
                    width: pov_w,
                    height: pov_h,
                    jpeg_bytes: &jpegs[i],
                    png_bytes: None,
                };
                agents[i].step(&sim, Some(&obs))
            } else {
                agents[i].step(&sim, None)
            };
            telemetry[i] = agents[i].last.clone();
            if let (Some(log), Some(d)) = (decision_log.as_mut(), telemetry[i].as_ref()) {
                log.write(d);
            }
            actions.push(act);
        }

        let tick_log = sim.step(&actions);
        sync_model_stats(&mut sim, &agents);

        if let Some(ref mut rr) = replay_rec {
            rr.record_tick(&sim, &telemetry, &tick_log.new_kills);
            if sim.tick == 1 || sim.tick % 15 == 0 {
                let _ = rr.write(&sim, &cfg.out_dir.join("replay.json"));
            }
        }

        if let Some(b) = broadcast.as_mut() {
            b.director.update(&sim, &tick_log.new_kills);
        }

        if let Some(ref mut rec) = recorder {
            rec.write_tick_log(&tick_log);
            if should_record_tick {
                for i in 0..n {
                    rec.record_pov_jpeg(sim.tick, sim.time, i, &jpegs[i]);
                }
            }
            if should_save_initial {
                for i in 0..n {
                    rec.save_sample_png("spawn", i, &agent_names[i], sim.tick, &fbs[i]);
                }
            }
            if should_save_mid {
                for i in 0..n.min(2) {
                    rec.save_sample_png("mid", i, &agent_names[i], sim.tick, &fbs[i]);
                }
            }
            if !tick_log.new_kills.is_empty() {
                for k in &tick_log.new_kills {
                    renderer.render_pov_with(&sim, k.killer_id, &mut fbs[k.killer_id], telemetry[k.killer_id].as_ref());
                    rendered_pov_frames += 1;
                }
                rec.maybe_save_kill_samples(&tick_log.new_kills, sim.tick, &fbs, &agent_names);
            }
        }

        if cfg.stream_port.is_some() {
            let elapsed = start.elapsed().as_secs_f64().max(1e-6);
            for i in 0..n {
                hub.publish_frame(i, &jpegs[i]);
            }
            let tb_views: Vec<TwoBrainView> = agents
                .iter()
                .filter_map(|a| a.controller.two_brain_view())
                .collect();
            hub.publish_state(&sim, rendered_pov_frames as f64 / elapsed, &tb_views);
        }

        if effective_pace > 0.0 {
            let target_ms = (sim.dt / effective_pace) * 1000.0;
            let target_dur = Duration::from_secs_f32((target_ms / 1000.0).max(0.0));
            let spent = tick_wall_start.elapsed();
            if target_dur > spent {
                thread::sleep(target_dur - spent);
            }
        }
    }

    for a in &mut agents {
        a.controller.finish_controller();
    }
    sync_model_stats(&mut sim, &agents);
    let final_two_brain: Vec<TwoBrainView> = agents
        .iter()
        .filter_map(|a| a.controller.two_brain_view())
        .collect();
    if cfg.stream_port.is_some() {
        let elapsed = start.elapsed().as_secs_f64().max(1e-6);
        hub.publish_state(&sim, rendered_pov_frames as f64 / elapsed, &final_two_brain);
    }

    hub.mark_finished();
    if let Some(rr) = replay_rec {
        let replay_path = cfg.out_dir.join("replay.json");
        rr.write(&sim, &replay_path).map_err(|e| e.to_string())?;
        println!("Saved playable replay to {}", replay_path.display());
    }
    if let Some(log) = decision_log.as_mut() {
        log.flush();
    }
    let broadcast_script = match broadcast.as_mut().and_then(|b| b.recorder.as_mut()) {
        Some(rec) => Some((rec.finish().map_err(|e| e.to_string())?, rec.frames, rec.mjpeg_path.clone())),
        None => None,
    };
    let wall_secs = start.elapsed().as_secs_f64().max(1e-6);
    let scoreboard = sim.scoreboard();
    let total_kills: u32 = scoreboard.iter().map(|r| r.kills).sum();
    let total_headshots: u32 = scoreboard.iter().map(|r| r.headshots).sum();
    let headshot_pct = if total_kills > 0 {
        (total_headshots as f32 / total_kills as f32) * 100.0
    } else {
        0.0
    };

    let (sample_images, pov_streams) = match recorder.as_ref() {
        Some(r) => (r.sample_paths.clone(), r.pov_paths.clone()),
        None => (Vec::new(), Vec::new()),
    };

    let summary = MatchSummary {
        duration_secs: cfg.duration,
        simulated_secs: sim.time,
        ticks: sim.tick,
        wall_secs,
        sim_ticks_per_sec: sim.tick as f64 / wall_secs,
        rendered_pov_frames,
        effective_pov_fps: rendered_pov_frames as f64 / wall_secs,
        effective_5pov_fps: (rendered_pov_frames as f64 / sim.agents.len() as f64) / wall_secs,
        resolution: [cfg.width, cfg.height],
        winner: scoreboard.first().map(|r| r.name.clone()),
        total_kills,
        total_headshots,
        headshot_pct,
        controllers: controller_labels,
        scoreboard: scoreboard.clone(),
        sample_images,
        pov_streams,
        two_brain: final_two_brain.clone(),
    };

    if let Some(ref mut rec) = recorder {
        rec.finish(&summary).map_err(|e| e.to_string())?;
    } else {
        let summary_json =
            serde_json::to_string_pretty(&summary).unwrap_or_else(|_| "{}".to_string());
        fs::write(cfg.out_dir.join("match_summary.json"), summary_json)
            .map_err(|e| e.to_string())?;
    }

    println!("=== FPSBENCH MATCH COMPLETE ===");
    println!(
        "Simulated {:.1}s ({} ticks) in {:.3}s wall | {:.1} POV FPS ({:.1} full 5-POV FPS) | {}x{}",
        summary.simulated_secs,
        summary.ticks,
        summary.wall_secs,
        summary.effective_pov_fps,
        summary.effective_5pov_fps,
        cfg.width,
        cfg.height
    );
    println!(
        "Total Kills: {} | Headshots: {} ({:.1}%) | Winner: {}",
        summary.total_kills,
        summary.total_headshots,
        summary.headshot_pct,
        summary.winner.as_deref().unwrap_or("NONE")
    );
    println!();
    println!("{:<8} {:<10} {:>5} {:>5} {:>5} {:>6} {:>6} {:>7} {:>5}", "AGENT", "ROLE", "KILLS", "DEATH", "HS", "SHOTS", "HITS", "DMG", "ABIL");
    for r in &scoreboard {
        println!(
            "{:<8} {:<10} {:>5} {:>5} {:>5} {:>6} {:>6} {:>7.0} {:>5}",
            r.name, r.role, r.kills, r.deaths, r.headshots, r.shots_fired, r.hits, r.damage_dealt, r.abilities_used
        );
    }
    for tb in &final_two_brain {
        println!();
        println!(
            "TWO-BRAIN [agent {}]: enabled={} model={} version={} calls={} valid_reconfigs={} failed={} avg_latency={}ms directive={}",
            tb.agent_id,
            tb.stats.enabled,
            tb.stats.model,
            tb.version,
            tb.stats.calls,
            tb.stats.valid_reconfigs,
            tb.stats.failed_calls,
            tb.stats.avg_latency_ms,
            tb.context.active_directive
        );
    }
    println!();
    println!("{:<8} {:<10} {:>9} {:>11} {:>8}", "AGENT", "MODEL", "DECISIONS", "MEAN_LAT_US", "INTENT");
    for a in &agents {
        let intent = a.last.as_ref().map(|d| d.intent.label()).unwrap_or("NONE");
        println!(
            "{:<8} {:<10} {:>9} {:>11} {:>8}",
            agent_names[a.agent_id], a.model, a.decisions, a.mean_latency_us(), intent
        );
    }
    if !cfg.no_record {
        println!("Decision telemetry: {}", cfg.out_dir.join("decisions.jsonl").display());
    }
    if let Some((script, frames, mjpeg)) = &broadcast_script {
        println!(
            "Broadcast 1920x1080 @ {}fps: {} frames ({:.1}s) -> {}",
            cfg.tick_rate,
            frames,
            *frames as f64 / cfg.tick_rate.max(1) as f64,
            mjpeg.display()
        );
        println!("Encode on hcserver: {}", script.display());
    }
    if !summary.sample_images.is_empty() {
        println!();
        println!("Saved {} sample POV PNGs under {}/samples/", summary.sample_images.len(), cfg.out_dir.display());
        println!("Saved 5-POV MJPEG streams under {}/pov/", cfg.out_dir.display());
    }

    Ok(())
}

fn run_bench(cfg: &Config) -> Result<(), String> {
    let mut sim = Simulation::new(5, 60.0, 20, cfg.seed);
    let renderer = Renderer::new(&sim.map);
    let mut bots: Vec<BotController> = (0..5)
        .map(|i| BotController::new(cfg.seed + i as u64 * 131, (i * 4) % 20))
        .collect();
    let mut fbs: Vec<FrameBuffer> = (0..5)
        .map(|_| FrameBuffer::new(cfg.width, cfg.height))
        .collect();

    let start_render = Instant::now();
    for _ in 0..cfg.bench_frames {
        let actions: Vec<AgentAction> = (0..5).map(|i| bots[i].decide(&sim, i, None)).collect();
        let _ = sim.step(&actions);
        for i in 0..5 {
            renderer.render_pov(&sim, i, &mut fbs[i]);
        }
    }
    let render_secs = start_render.elapsed().as_secs_f64().max(1e-6);
    let total_povs = (cfg.bench_frames as f64) * 5.0;

    let start_jpeg = Instant::now();
    let mut jpeg_bytes = 0usize;
    for _ in 0..20 {
        for fb in &fbs {
            jpeg_bytes += fb.encode_jpeg(72).len();
        }
    }
    let jpeg_secs = start_jpeg.elapsed().as_secs_f64().max(1e-6);

    println!("=== FPSBENCH RENDER BENCHMARK ({}x{}) ===", cfg.width, cfg.height);
    println!(
        "Render 5 POVs x {} ticks ({} POV frames) in {:.3}s => {:.1} single-POV FPS | {:.1} simultaneous 5-POV FPS",
        cfg.bench_frames,
        total_povs as u64,
        render_secs,
        total_povs / render_secs,
        cfg.bench_frames as f64 / render_secs
    );
    println!(
        "JPEG encode (q=72): {:.1} frames/sec | avg size {:.1} KB",
        100.0 / jpeg_secs,
        (jpeg_bytes as f64 / 100.0) / 1024.0
    );

    Ok(())
}

fn run_probe_vision(cfg: &Config) -> Result<(), String> {
    fs::create_dir_all(&cfg.out_dir).map_err(|e| e.to_string())?;
    let mut sim = Simulation::new(5, 60.0, 20, cfg.seed);
    sim.agents[0].pos = Vec3::new(3.2, 0.0, 19.8);
    sim.agents[1].pos = Vec3::new(13.2, 0.0, 19.2);
    let to_enemy = sim.agents[1].pos - sim.agents[0].pos;
    let exact_yaw = to_enemy.x.atan2(to_enemy.z);
    sim.agents[0].yaw = exact_yaw - 0.20;
    sim.agents[0].pitch = 0.0;
    sim.agents[0].spawn_shield_timer = 0.0;

    sim.agents[1].yaw = (-to_enemy.x).atan2(-to_enemy.z);
    sim.agents[1].pitch = 0.0;
    sim.agents[1].spawn_shield_timer = 0.0;

    let renderer = Renderer::new(&sim.map);
    let mut fb = FrameBuffer::new(cfg.width, cfg.height);
    let trace_path = cfg.out_dir.join("vision_probe_trace.jsonl");
    let _ = fs::remove_file(&trace_path);

    let kh_opt = if cfg.controller.contains("kh") {
        Some(cfg.kh_item.clone())
    } else {
        None
    };

    let mut ctrl = VisionHttpController::new(
        cfg.endpoint.clone(),
        cfg.model.clone(),
        kh_opt,
        1,
        Some(trace_path.clone()),
    );

    println!(
        "=== FPSBENCH LIVE VISION PROBE (model={} steps={} {}x{}) ===",
        cfg.model, cfg.probe_steps, cfg.width, cfg.height
    );

    for step_idx in 0..cfg.probe_steps {
        renderer.render_pov(&sim, 0, &mut fb);
        let png_path = cfg.out_dir.join(format!("probe_step_{:02}.png", step_idx));
        let _ = fs::write(&png_path, fb.encode_png());
        let jpeg = fb.encode_jpeg(72);

        let obs = ObservationFrame {
            tick: sim.tick,
            agent_id: 0,
            width: cfg.width,
            height: cfg.height,
            jpeg_bytes: &jpeg,
            png_bytes: None,
        };
        let rec = ctrl.query_once(&obs);

        println!(
            "step {:02} | {}ms | parsed={} | yaw={:+.1} pitch={:+.1} fwd={:+.1} strafe={:+.1} shoot={} crouch={} | err={:?}",
            step_idx,
            rec.latency_ms,
            rec.parsed_ok,
            rec.action.yaw_delta,
            rec.action.pitch_delta,
            rec.action.move_forward,
            rec.action.move_right,
            rec.action.shoot,
            rec.action.crouch,
            rec.error
        );
        if !rec.raw_excerpt.is_empty() {
            println!("  raw: {}", rec.raw_excerpt.replace('\n', " "));
        }

        let mut remaining_yaw = rec.action.yaw_delta;
        let mut remaining_pitch = rec.action.pitch_delta;
        for sub in 0..4 {
            let mut a0 = rec.action.clone();
            let ys = remaining_yaw.clamp(-18.0, 18.0);
            let ps = remaining_pitch.clamp(-10.0, 10.0);
            remaining_yaw -= ys;
            remaining_pitch -= ps;
            a0.yaw_delta = ys;
            a0.pitch_delta = ps;
            if sub > 0 {
                a0.cast_ability = None;
                a0.switch_weapon = None;
                a0.reload = false;
            }
            let mut actions = vec![AgentAction::default(); sim.agents.len()];
            actions[0] = a0;
            let log = sim.step(&actions);
            for k in &log.new_kills {
                println!(
                    "  >>> KILL! {} killed {} with {} (HS={})",
                    k.killer_name,
                    k.victim_name,
                    k.weapon.spec().name,
                    k.headshot
                );
            }
        }
    }

    let a0 = &sim.agents[0];
    let avg_ms = if ctrl.calls > 0 {
        ctrl.total_latency_ms / ctrl.calls as u64
    } else {
        0
    };
    println!(
        "PROBE SUMMARY: calls={} parsed_ok={} avg_latency={}ms | VEX shots={} hits={} dmg={:.0} kills={} hs={}",
        ctrl.calls,
        ctrl.parse_ok,
        avg_ms,
        a0.stats.shots_fired,
        a0.stats.hits,
        a0.stats.damage_dealt,
        a0.stats.kills,
        a0.stats.headshots
    );
    Ok(())
}

fn main() {
    let cfg = match parse_args() {
        Ok(c) => c,
        Err(e) => {
            eprintln!("error: {}", e);
            print_help();
            std::process::exit(2);
        }
    };

    let res = match cfg.mode.as_str() {
        "bench" => run_bench(&cfg),
        "probe-vision" => run_probe_vision(&cfg),
        _ => run_match(&cfg),
    };

    if let Err(e) = res {
        eprintln!("fatal: {}", e);
        std::process::exit(1);
    }
}
