use crate::agent::AbilityKind;
use crate::math::{forward_xz_from_yaw, wrap_angle, Rng};
use crate::sim::{AgentAction, Simulation};
use crate::weapon::WeaponKind;
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::Instant;

pub const VISION_SYSTEM_PROMPT: &str = "You are playing a 5-player Valorant-style Deathmatch FPS on a Haven 3-site map (A, B, C, Mid, Garage) using ONLY this first-person screenshot. Enemies are humanoid agents with red outlines, colored armor, and bright white/visor heads. Top-left is a live minimap (white dot + yellow cone = you; red dots = enemies). Center is crosshair. Bottom shows HP/armor, abilities [1]/[2], weapon/ammo. Respond with ONLY a single valid JSON object and no other text: {\"move_forward\": number -1..1, \"move_right\": number -1..1, \"yaw_delta\": number -45..45, \"pitch_delta\": number -20..20, \"shoot\": boolean, \"reload\": boolean, \"switch_weapon\": null or \"Vandal\"|\"Phantom\"|\"Operator\"|\"Sheriff\"|\"Spectre\", \"cast_ability\": null or 1 or 2, \"crouch\": boolean}. Positive yaw_delta turns RIGHT, negative turns LEFT. Positive pitch_delta aims UP, negative aims DOWN. Center crosshair on enemy HEAD and set shoot=true for headshots. If facing a wall or no enemy is visible, turn toward open lanes or red minimap dots and move_forward=1.";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VisionDecisionRecord {
    pub tick: u64,
    pub agent_id: usize,
    pub backend: String,
    pub model: String,
    pub latency_ms: u64,
    pub parsed_ok: bool,
    pub action: AgentAction,
    pub raw_excerpt: String,
    pub error: Option<String>,
}

pub struct ObservationFrame<'a> {
    pub tick: u64,
    pub agent_id: usize,
    pub width: usize,
    pub height: usize,
    pub jpeg_bytes: &'a [u8],
    pub png_bytes: Option<&'a [u8]>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct CompletionUsage {
    pub prompt_tokens: u64,
    pub completion_tokens: u64,
    pub total_tokens: u64,
    pub cost_usd: f64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ControllerTelemetry {
    pub model_label: String,
    pub model_id: String,
    pub prompt_tokens: u64,
    pub completion_tokens: u64,
    pub total_tokens: u64,
    pub cost_usd: f64,
    pub avg_latency_ms: u64,
}

pub fn pretty_model_name(model_id: &str) -> String {
    let low = model_id.to_ascii_lowercase();
    if low == "bot" {
        return "Tactical Bot".to_string();
    }
    if low == "static-s1" {
        return "Static S1".to_string();
    }
    if low.contains("nemotron-3.5-super") {
        return "Nemotron 3.5 Super".to_string();
    }
    if low.contains("nemotron-3.5-lightning") {
        return "Nemotron 3.5 Lightning".to_string();
    }
    if low.contains("nemotron-3-ultra") {
        return "Nemotron 3 Ultra".to_string();
    }
    if low.contains("nemotron-3-nano") {
        return "Nemotron 3 Nano".to_string();
    }
    if low.contains("gemma-4-31b") {
        return "Gemma 4 31B".to_string();
    }
    if low.contains("gemma-4-26b") {
        return "Gemma 4 26B".to_string();
    }
    if low.contains("glm-5.3") {
        return "GLM 5.3".to_string();
    }
    if low.contains("deepseek") {
        return "DeepSeek".to_string();
    }
    let tail = model_id.rsplit('/').next().unwrap_or(model_id);
    tail.trim_end_matches(":free").to_string()
}

pub trait AgentController {
    fn decide(
        &mut self,
        sim: &Simulation,
        agent_id: usize,
        obs: Option<&ObservationFrame<'_>>,
    ) -> AgentAction;

    fn needs_vision_frame(&self) -> bool {
        false
    }

    fn backend_label(&self) -> String;

    fn telemetry(&self) -> ControllerTelemetry {
        let lbl = self.backend_label();
        ControllerTelemetry {
            model_label: pretty_model_name(&lbl),
            model_id: lbl,
            ..ControllerTelemetry::default()
        }
    }

    fn two_brain_view(&self) -> Option<crate::two_brain::TwoBrainView> {
        None
    }

    fn finish_controller(&mut self) {}
}

pub fn parse_action_from_text(raw: &str) -> Result<AgentAction, String> {
    let cleaned = raw
        .trim()
        .trim_start_matches("```json")
        .trim_start_matches("```")
        .trim_end_matches("```")
        .trim();

    let json_slice = extract_json_object(cleaned).ok_or_else(|| "no json object found".to_string())?;
    let val: Value = serde_json::from_str(json_slice).map_err(|e| e.to_string())?;
    let obj = val.as_object().ok_or_else(|| "root is not json object".to_string())?;

    let mut act = AgentAction::default();

    if let Some(v) = obj.get("move_forward").or_else(|| obj.get("forward")) {
        act.move_forward = parse_axis(v, "w", "s").clamp(-1.0, 1.0);
    }
    if let Some(v) = obj.get("move_right").or_else(|| obj.get("strafe")) {
        act.move_right = parse_axis(v, "d", "a").clamp(-1.0, 1.0);
    }
    if let Some(m) = obj.get("move").and_then(|v| v.as_str()) {
        let low = m.to_ascii_lowercase();
        if low.contains('w') {
            act.move_forward = 1.0;
        }
        if low.contains('s') {
            act.move_forward = -1.0;
        }
        if low.contains('d') {
            act.move_right = 1.0;
        }
        if low.contains('a') {
            act.move_right = -1.0;
        }
    }
    if let Some(v) = obj.get("yaw_delta").or_else(|| obj.get("turn_yaw")) {
        act.yaw_delta = parse_f32(v).clamp(-45.0, 45.0);
    }
    if let Some(v) = obj.get("pitch_delta").or_else(|| obj.get("turn_pitch")) {
        act.pitch_delta = parse_f32(v).clamp(-25.0, 25.0);
    }
    if let Some(v) = obj.get("shoot").or_else(|| obj.get("fire")) {
        act.shoot = parse_bool(v);
    }
    if let Some(v) = obj.get("reload") {
        act.reload = parse_bool(v);
    }
    if let Some(v) = obj.get("crouch") {
        act.crouch = parse_bool(v);
    }
    if let Some(v) = obj.get("walk") {
        act.walk = parse_bool(v);
    }
    if let Some(v) = obj.get("jump") {
        act.jump = parse_bool(v);
    }
    if let Some(v) = obj.get("switch_weapon") {
        if let Some(s) = v.as_str() {
            if WeaponKind::from_str_loose(s).is_some() {
                act.switch_weapon = Some(s.to_string());
            }
        } else if let Some(n) = v.as_u64() {
            let s = n.to_string();
            if WeaponKind::from_str_loose(&s).is_some() {
                act.switch_weapon = Some(s);
            }
        }
    }
    if let Some(v) = obj.get("cast_ability").or_else(|| obj.get("ability")) {
        if let Some(n) = v.as_u64() {
            if n == 1 || n == 2 {
                act.cast_ability = Some(n as u8);
            }
        } else if let Some(s) = v.as_str() {
            let low = s.trim().to_ascii_lowercase();
            if low == "1" || low == "q" {
                act.cast_ability = Some(1);
            } else if low == "2" || low == "e" {
                act.cast_ability = Some(2);
            }
        }
    }

    Ok(act)
}

pub fn extract_json_object(s: &str) -> Option<&str> {
    let start = s.find('{')?;
    let mut depth = 0i32;
    let mut in_str = false;
    let mut esc = false;
    for (idx, ch) in s[start..].char_indices() {
        if in_str {
            if esc {
                esc = false;
            } else if ch == '\\' {
                esc = true;
            } else if ch == '"' {
                in_str = false;
            }
            continue;
        }
        match ch {
            '"' => in_str = true,
            '{' => depth += 1,
            '}' => {
                depth -= 1;
                if depth == 0 {
                    return Some(&s[start..start + idx + 1]);
                }
            }
            _ => {}
        }
    }
    None
}

fn parse_f32(v: &Value) -> f32 {
    if let Some(f) = v.as_f64() {
        f as f32
    } else if let Some(s) = v.as_str() {
        s.trim().parse::<f32>().unwrap_or(0.0)
    } else {
        0.0
    }
}

fn parse_bool(v: &Value) -> bool {
    if let Some(b) = v.as_bool() {
        b
    } else if let Some(n) = v.as_i64() {
        n != 0
    } else if let Some(s) = v.as_str() {
        matches!(s.trim().to_ascii_lowercase().as_str(), "true" | "1" | "yes")
    } else {
        false
    }
}

fn parse_axis(v: &Value, pos_key: &str, neg_key: &str) -> f32 {
    if let Some(f) = v.as_f64() {
        return f as f32;
    }
    if let Some(b) = v.as_bool() {
        return if b { 1.0 } else { 0.0 };
    }
    if let Some(s) = v.as_str() {
        let low = s.trim().to_ascii_lowercase();
        if let Ok(f) = low.parse::<f32>() {
            return f;
        }
        if low == pos_key {
            return 1.0;
        }
        if low == neg_key {
            return -1.0;
        }
    }
    0.0
}

pub struct BotController {
    rng: Rng,
    target_wp: usize,
    strafe_dir: f32,
    strafe_timer: f32,
    stuck_ticks: u32,
    last_pos: [f32; 2],
    aim_bias_head: f32,
}

impl BotController {
    pub fn new(seed: u64, start_wp: usize) -> Self {
        let mut rng = Rng::new(seed);
        let bias = rng.range_f32(0.55, 0.85);
        Self {
            rng,
            target_wp: start_wp,
            strafe_dir: 1.0,
            strafe_timer: 1.2,
            stuck_ticks: 0,
            last_pos: [0.0, 0.0],
            aim_bias_head: bias,
        }
    }
}

impl AgentController for BotController {
    fn backend_label(&self) -> String {
        "bot".to_string()
    }

    fn decide(
        &mut self,
        sim: &Simulation,
        agent_id: usize,
        _obs: Option<&ObservationFrame<'_>>,
    ) -> AgentAction {
        let me = &sim.agents[agent_id];
        if !me.alive {
            return AgentAction::default();
        }

        let mut act = AgentAction::default();
        let dt = sim.dt;
        let tick_scale = (dt * 20.0).min(1.0);
        self.strafe_timer -= dt;
        if self.strafe_timer <= 0.0 {
            self.strafe_dir = if self.rng.next_f32() < 0.5 { -1.0 } else { 1.0 };
            self.strafe_timer = self.rng.range_f32(0.45, 1.35);
        }

        let dx_move = me.pos.x - self.last_pos[0];
        let dz_move = me.pos.z - self.last_pos[1];
        if (dx_move * dx_move + dz_move * dz_move) < 0.002 {
            self.stuck_ticks += 1;
        } else {
            self.stuck_ticks = 0;
        }
        self.last_pos = [me.pos.x, me.pos.z];

        if me.weapon.ammo <= 2 && !me.weapon.is_reloading() {
            act.reload = true;
        }

        if sim.abilities_enabled {
            for slot in 0..2 {
                if me.ability_cooldowns[slot] <= 0.01 {
                    match me.archetype.abilities[slot] {
                        AbilityKind::Heal if me.hp < 72.0 => {
                            act.cast_ability = Some((slot + 1) as u8);
                        }
                        AbilityKind::Recon if self.rng.next_f32() < 0.018 * tick_scale => {
                            act.cast_ability = Some((slot + 1) as u8);
                        }
                        _ => {}
                    }
                }
            }
        }

        let mut visible_enemy: Option<(usize, f32)> = None;
        for other in &sim.agents {
            if other.id == agent_id || !other.alive {
                continue;
            }
            if sim.can_see(agent_id, other.id) {
                let d = me.pos.dist(other.pos);
                if visible_enemy.map(|(_, bd)| d < bd).unwrap_or(true) {
                    visible_enemy = Some((other.id, d));
                }
            }
        }

        if let Some((tid, dist)) = visible_enemy {
            let tgt = &sim.agents[tid];
            let aim_head = self.rng.next_f32() < self.aim_bias_head;
            let aim_pt = if aim_head {
                tgt.head_center()
            } else {
                let (bmin, bmax) = tgt.body_bounds();
                (bmin + bmax) * 0.5
            };
            let eye = me.eye_pos();
            let to = aim_pt - eye;
            let horiz = (to.x * to.x + to.z * to.z).sqrt().max(1e-4);
            let desired_yaw = to.x.atan2(to.z);
            let desired_pitch = (to.y / horiz).atan();

            let blind_jitter = if me.flash_blind_timer > 0.25 { 18.0 } else { 0.9 };
            let dyaw = wrap_angle(desired_yaw - me.yaw).to_degrees()
                + self.rng.range_f32(-blind_jitter, blind_jitter);
            let dpitch = (desired_pitch - me.pitch).to_degrees()
                + self.rng.range_f32(-blind_jitter * 0.5, blind_jitter * 0.5);

            act.yaw_delta = dyaw.clamp(-24.0 * tick_scale, 24.0 * tick_scale);
            act.pitch_delta = dpitch.clamp(-14.0 * tick_scale, 14.0 * tick_scale);

            let aligned = dyaw.abs() < 6.5 && dpitch.abs() < 5.5 && me.flash_blind_timer < 0.35;
            if aligned && !me.weapon.is_reloading() {
                act.shoot = true;
                if dist > 9.0 {
                    act.crouch = me.weapon.kind != WeaponKind::Spectre;
                    act.move_forward = 0.0;
                    act.move_right = self.strafe_dir * 0.2;
                } else {
                    act.move_right = self.strafe_dir * 0.85;
                    act.move_forward = if dist < 4.5 { -0.4 } else { 0.1 };
                }
            } else {
                act.move_right = self.strafe_dir * 0.9;
                act.move_forward = if dist > 16.0 { 0.5 } else { 0.0 };
            }

            if sim.abilities_enabled && act.cast_ability.is_none() && dist > 6.0 && dist < 18.0 {
                for slot in 0..2 {
                    if me.ability_cooldowns[slot] <= 0.01 {
                        let k = me.archetype.abilities[slot];
                        if matches!(k, AbilityKind::Flash | AbilityKind::Smoke | AbilityKind::Dash)
                            && self.rng.next_f32() < 0.06 * tick_scale
                        {
                            act.cast_ability = Some((slot + 1) as u8);
                            break;
                        }
                    }
                }
            }
            return act;
        }

        let wps = &sim.map.waypoints;
        if self.target_wp >= wps.len() {
            self.target_wp = 0;
        }
        let cur_wp = &wps[self.target_wp];
        if me.pos.dist_xz(cur_wp.pos) < 2.2 || self.stuck_ticks as f32 * dt > 0.7 {
            self.stuck_ticks = 0;
            if !cur_wp.neighbors.is_empty() {
                let mut chosen = cur_wp.neighbors[self.rng.range_usize(cur_wp.neighbors.len())];
                let mut best_enemy_dist = f32::INFINITY;
                for other in &sim.agents {
                    if other.id != agent_id
                        && other.alive
                        && sim.is_revealed_on_minimap(agent_id, other.id)
                    {
                        for &n in &cur_wp.neighbors {
                            let d = wps[n].pos.dist_xz(other.pos);
                            if d < best_enemy_dist {
                                best_enemy_dist = d;
                                chosen = n;
                            }
                        }
                    }
                }
                self.target_wp = chosen;
            } else {
                self.target_wp = self.rng.range_usize(wps.len());
            }
        }

        let dest = wps[self.target_wp].pos;
        let to_dest = dest - me.pos;
        let desired_yaw = to_dest.x.atan2(to_dest.z);
        let dyaw = wrap_angle(desired_yaw - me.yaw).to_degrees();
        act.yaw_delta = dyaw.clamp(-18.0 * tick_scale, 18.0 * tick_scale);
        act.pitch_delta = (-me.pitch.to_degrees()).clamp(-10.0 * tick_scale, 10.0 * tick_scale);
        act.move_forward = 1.0;

        let fwd = forward_xz_from_yaw(me.yaw);
        let ahead = me.pos + fwd * 1.1;
        if sim.map.collides_circle(ahead.x, ahead.z, me.pos.y, 0.45) {
            act.move_right = self.strafe_dir;
            act.yaw_delta = self.strafe_dir * 20.0 * tick_scale;
            if self.stuck_ticks as f32 * dt > 0.3 && me.grounded {
                act.jump = true;
            }
        }

        if me.weapon.ammo < me.weapon.kind.spec().mag_size / 2 && !me.weapon.is_reloading() {
            act.reload = true;
        }

        act
    }
}

pub struct VisionHttpController {
    pub endpoint: String,
    pub model: String,
    pub kh_item: Option<String>,
    pub decision_interval: u64,
    pub max_tokens: u32,
    pub trace_path: Option<PathBuf>,
    last_decision_tick: u64,
    cached_action: AgentAction,
    pending_yaw: f32,
    pending_pitch: f32,
    pub calls: u32,
    pub parse_ok: u32,
    pub total_latency_ms: u64,
}

impl VisionHttpController {
    pub fn new(
        endpoint: String,
        model: String,
        kh_item: Option<String>,
        decision_interval: u64,
        trace_path: Option<PathBuf>,
    ) -> Self {
        Self {
            endpoint,
            model,
            kh_item,
            decision_interval: decision_interval.max(1),
            max_tokens: 256,
            trace_path,
            last_decision_tick: u64::MAX / 2,
            cached_action: AgentAction::default(),
            pending_yaw: 0.0,
            pending_pitch: 0.0,
            calls: 0,
            parse_ok: 0,
            total_latency_ms: 0,
        }
    }

    pub fn query_once(&mut self, obs: &ObservationFrame<'_>) -> VisionDecisionRecord {
        let start = Instant::now();
        let b64 = base64::engine::general_purpose::STANDARD.encode(obs.jpeg_bytes);
        let data_url = format!("data:image/jpeg;base64,{}", b64);
        let payload = serde_json::json!({
            "model": self.model,
            "temperature": 0.1,
            "max_tokens": self.max_tokens,
            "reasoning": { "enabled": false },
            "messages": [
                {
                    "role": "user",
                    "content": [
                        { "type": "text", "text": VISION_SYSTEM_PROMPT },
                        { "type": "image_url", "image_url": { "url": data_url } }
                    ]
                }
            ]
        });
        let body_str = payload.to_string();

        let resp_res = if let Some(ref item) = self.kh_item {
            let output = Command::new("/usr/local/bin/kh")
                .args([
                    "http",
                    item,
                    &self.endpoint,
                    "-X",
                    "POST",
                    "-H",
                    "Content-Type: application/json",
                    "--purpose",
                    "val-arena vision-only agent step",
                    "-d",
                    &body_str,
                ])
                .output();
            match output {
                Ok(out) => {
                    let stdout = String::from_utf8_lossy(&out.stdout).to_string();
                    let stderr = String::from_utf8_lossy(&out.stderr).to_string();
                    if out.status.success() {
                        Ok(stdout)
                    } else {
                        Err(format!("kh http exit {:?}: {} {}", out.status.code(), stdout, stderr))
                    }
                }
                Err(e) => Err(format!("failed to execute kh: {}", e)),
            }
        } else {
            let mut child = match Command::new("curl")
                .args([
                    "-sS",
                    "--max-time",
                    "25",
                    "-X",
                    "POST",
                    "-H",
                    "Content-Type: application/json",
                    "--data-binary",
                    "@-",
                    &self.endpoint,
                ])
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped())
                .spawn()
            {
                Ok(c) => c,
                Err(e) => {
                    return VisionDecisionRecord {
                        tick: obs.tick,
                        agent_id: obs.agent_id,
                        backend: self.backend_label(),
                        model: self.model.clone(),
                        latency_ms: start.elapsed().as_millis() as u64,
                        parsed_ok: false,
                        action: AgentAction::default(),
                        raw_excerpt: String::new(),
                        error: Some(format!("curl spawn failed: {}", e)),
                    };
                }
            };
            if let Some(mut stdin) = child.stdin.take() {
                let _ = stdin.write_all(body_str.as_bytes());
            }
            match child.wait_with_output() {
                Ok(out) => {
                    if out.status.success() {
                        Ok(String::from_utf8_lossy(&out.stdout).to_string())
                    } else {
                        Err(String::from_utf8_lossy(&out.stderr).to_string())
                    }
                }
                Err(e) => Err(e.to_string()),
            }
        };

        let latency_ms = start.elapsed().as_millis() as u64;
        self.calls += 1;
        self.total_latency_ms += latency_ms;

        let rec = match resp_res {
            Ok(raw_http) => {
                let content_res = extract_chat_completion_text(&raw_http);
                match content_res {
                    Ok(content_text) => match parse_action_from_text(&content_text) {
                        Ok(action) => {
                            self.parse_ok += 1;
                            VisionDecisionRecord {
                                tick: obs.tick,
                                agent_id: obs.agent_id,
                                backend: self.backend_label(),
                                model: self.model.clone(),
                                latency_ms,
                                parsed_ok: true,
                                action,
                                raw_excerpt: truncate_str(&content_text, 240),
                                error: None,
                            }
                        }
                        Err(e) => VisionDecisionRecord {
                            tick: obs.tick,
                            agent_id: obs.agent_id,
                            backend: self.backend_label(),
                            model: self.model.clone(),
                            latency_ms,
                            parsed_ok: false,
                            action: AgentAction::default(),
                            raw_excerpt: truncate_str(&content_text, 240),
                            error: Some(format!("action parse error: {}", e)),
                        },
                    },
                    Err(e) => VisionDecisionRecord {
                        tick: obs.tick,
                        agent_id: obs.agent_id,
                        backend: self.backend_label(),
                        model: self.model.clone(),
                        latency_ms,
                        parsed_ok: false,
                        action: AgentAction::default(),
                        raw_excerpt: truncate_str(&raw_http, 240),
                        error: Some(e),
                    },
                }
            }
            Err(e) => VisionDecisionRecord {
                tick: obs.tick,
                agent_id: obs.agent_id,
                backend: self.backend_label(),
                model: self.model.clone(),
                latency_ms,
                parsed_ok: false,
                action: AgentAction::default(),
                raw_excerpt: String::new(),
                error: Some(e),
            },
        };

        if let Some(ref path) = self.trace_path {
            if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(path) {
                if let Ok(line) = serde_json::to_string(&rec) {
                    let _ = writeln!(f, "{}", line);
                }
            }
        }
        rec
    }
}

impl AgentController for VisionHttpController {
    fn needs_vision_frame(&self) -> bool {
        true
    }

    fn backend_label(&self) -> String {
        if self.kh_item.is_some() {
            format!("kh-vision:{}", self.model)
        } else {
            format!("http-vision:{}", self.model)
        }
    }

    fn decide(
        &mut self,
        sim: &Simulation,
        agent_id: usize,
        obs: Option<&ObservationFrame<'_>>,
    ) -> AgentAction {
        if !sim.agents[agent_id].alive {
            return AgentAction::default();
        }
        let should_query = self.last_decision_tick > sim.tick
            || sim.tick.saturating_sub(self.last_decision_tick) >= self.decision_interval;

        if should_query {
            if let Some(frame) = obs {
                let rec = self.query_once(frame);
                self.last_decision_tick = sim.tick;
                if rec.parsed_ok {
                    self.pending_yaw = rec.action.yaw_delta;
                    self.pending_pitch = rec.action.pitch_delta;
                    self.cached_action = rec.action;
                } else {
                    self.pending_yaw = 18.0;
                    self.pending_pitch = 0.0;
                    self.cached_action = AgentAction {
                        move_forward: 0.7,
                        ..AgentAction::default()
                    };
                }
            }
        }

        let mut step_act = self.cached_action.clone();
        let yaw_step = self.pending_yaw.clamp(-18.0, 18.0);
        let pitch_step = self.pending_pitch.clamp(-10.0, 10.0);
        self.pending_yaw -= yaw_step;
        self.pending_pitch -= pitch_step;
        step_act.yaw_delta = yaw_step;
        step_act.pitch_delta = pitch_step;
        self.cached_action.cast_ability = None;
        self.cached_action.switch_weapon = None;
        self.cached_action.reload = false;
        step_act
    }
}

pub struct AgyGeminiController {
    pub model: String,
    pub work_dir: PathBuf,
    pub decision_interval: u64,
    pub trace_path: Option<PathBuf>,
    last_decision_tick: u64,
    cached_action: AgentAction,
    pending_yaw: f32,
    pending_pitch: f32,
}

impl AgyGeminiController {
    pub fn new(
        model: String,
        work_dir: PathBuf,
        decision_interval: u64,
        trace_path: Option<PathBuf>,
    ) -> Self {
        let _ = fs::create_dir_all(&work_dir);
        Self {
            model,
            work_dir,
            decision_interval: decision_interval.max(1),
            trace_path,
            last_decision_tick: u64::MAX / 2,
            cached_action: AgentAction::default(),
            pending_yaw: 0.0,
            pending_pitch: 0.0,
        }
    }

    pub fn query_once(&mut self, obs: &ObservationFrame<'_>) -> VisionDecisionRecord {
        let start = Instant::now();
        let frame_path = self
            .work_dir
            .join(format!("agy_pov_{}_t{}.jpg", obs.agent_id, obs.tick));
        if let Err(e) = fs::write(&frame_path, obs.jpeg_bytes) {
            return VisionDecisionRecord {
                tick: obs.tick,
                agent_id: obs.agent_id,
                backend: self.backend_label(),
                model: self.model.clone(),
                latency_ms: start.elapsed().as_millis() as u64,
                parsed_ok: false,
                action: AgentAction::default(),
                raw_excerpt: String::new(),
                error: Some(format!("write frame failed: {}", e)),
            };
        }

        let prompt = format!(
            "Read the POV screenshot at {} using your file/image reader. {}",
            frame_path.display(),
            VISION_SYSTEM_PROMPT
        );

        let mut cmd = Command::new("agy");
        cmd.args([
            "--print",
            "--disable-slash-commands",
            "--output-format",
            "json",
            "--print-timeout",
            "25s",
        ]);
        if !self.model.is_empty() {
            cmd.args(["--model", &self.model]);
        }
        cmd.arg(&prompt);

        let rec = match cmd.output() {
            Ok(out) => {
                let stdout = String::from_utf8_lossy(&out.stdout).to_string();
                let latency_ms = start.elapsed().as_millis() as u64;
                if !out.status.success() {
                    VisionDecisionRecord {
                        tick: obs.tick,
                        agent_id: obs.agent_id,
                        backend: self.backend_label(),
                        model: self.model.clone(),
                        latency_ms,
                        parsed_ok: false,
                        action: AgentAction::default(),
                        raw_excerpt: truncate_str(&stdout, 200),
                        error: Some(String::from_utf8_lossy(&out.stderr).to_string()),
                    }
                } else {
                    let extracted = extract_agy_result_text(&stdout);
                    match parse_action_from_text(&extracted) {
                        Ok(action) => VisionDecisionRecord {
                            tick: obs.tick,
                            agent_id: obs.agent_id,
                            backend: self.backend_label(),
                            model: self.model.clone(),
                            latency_ms,
                            parsed_ok: true,
                            action,
                            raw_excerpt: truncate_str(&extracted, 220),
                            error: None,
                        },
                        Err(e) => VisionDecisionRecord {
                            tick: obs.tick,
                            agent_id: obs.agent_id,
                            backend: self.backend_label(),
                            model: self.model.clone(),
                            latency_ms,
                            parsed_ok: false,
                            action: AgentAction::default(),
                            raw_excerpt: truncate_str(&extracted, 220),
                            error: Some(e),
                        },
                    }
                }
            }
            Err(e) => VisionDecisionRecord {
                tick: obs.tick,
                agent_id: obs.agent_id,
                backend: self.backend_label(),
                model: self.model.clone(),
                latency_ms: start.elapsed().as_millis() as u64,
                parsed_ok: false,
                action: AgentAction::default(),
                raw_excerpt: String::new(),
                error: Some(format!("agy invoke failed: {}", e)),
            },
        };

        let _ = fs::remove_file(&frame_path);
        if let Some(ref path) = self.trace_path {
            if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(path) {
                if let Ok(line) = serde_json::to_string(&rec) {
                    let _ = writeln!(f, "{}", line);
                }
            }
        }
        rec
    }
}

impl AgentController for AgyGeminiController {
    fn needs_vision_frame(&self) -> bool {
        true
    }

    fn backend_label(&self) -> String {
        format!("agy-gemini:{}", self.model)
    }

    fn decide(
        &mut self,
        sim: &Simulation,
        agent_id: usize,
        obs: Option<&ObservationFrame<'_>>,
    ) -> AgentAction {
        if !sim.agents[agent_id].alive {
            return AgentAction::default();
        }
        let should_query = self.last_decision_tick > sim.tick
            || sim.tick.saturating_sub(self.last_decision_tick) >= self.decision_interval;

        if should_query {
            if let Some(frame) = obs {
                let rec = self.query_once(frame);
                self.last_decision_tick = sim.tick;
                if rec.parsed_ok {
                    self.pending_yaw = rec.action.yaw_delta;
                    self.pending_pitch = rec.action.pitch_delta;
                    self.cached_action = rec.action;
                }
            }
        }

        let mut step_act = self.cached_action.clone();
        let yaw_step = self.pending_yaw.clamp(-18.0, 18.0);
        let pitch_step = self.pending_pitch.clamp(-10.0, 10.0);
        self.pending_yaw -= yaw_step;
        self.pending_pitch -= pitch_step;
        step_act.yaw_delta = yaw_step;
        step_act.pitch_delta = pitch_step;
        self.cached_action.cast_ability = None;
        self.cached_action.switch_weapon = None;
        self.cached_action.reload = false;
        step_act
    }
}

pub fn extract_chat_completion_usage(raw: &str) -> CompletionUsage {
    let Ok(val) = serde_json::from_str::<Value>(raw) else {
        return CompletionUsage::default();
    };
    let inner = if let Some(body) = val.get("body") {
        if let Some(s) = body.as_str() {
            serde_json::from_str::<Value>(s).unwrap_or_else(|_| body.clone())
        } else {
            body.clone()
        }
    } else {
        val
    };
    let Some(u) = inner.get("usage") else {
        return CompletionUsage::default();
    };
    let prompt_tokens = u.get("prompt_tokens").and_then(|v| v.as_u64()).unwrap_or(0);
    let completion_tokens = u
        .get("completion_tokens")
        .and_then(|v| v.as_u64())
        .unwrap_or(0);
    let total_tokens = u
        .get("total_tokens")
        .and_then(|v| v.as_u64())
        .unwrap_or(prompt_tokens + completion_tokens);
    let cost_usd = u.get("cost").and_then(|v| v.as_f64()).unwrap_or(0.0);
    CompletionUsage {
        prompt_tokens,
        completion_tokens,
        total_tokens,
        cost_usd,
    }
}

pub fn extract_chat_completion_text(raw: &str) -> Result<String, String> {
    let val: Value = serde_json::from_str(raw).map_err(|e| format!("invalid json response: {}", e))?;

    let inner = if let Some(body) = val.get("body") {
        if let Some(s) = body.as_str() {
            serde_json::from_str::<Value>(s).unwrap_or_else(|_| body.clone())
        } else {
            body.clone()
        }
    } else if val.get("ok").and_then(|v| v.as_bool()) == Some(false) {
        return Err(val
            .get("error")
            .and_then(|v| v.as_str())
            .unwrap_or("keyholder error")
            .to_string());
    } else {
        val
    };

    if let Some(err) = inner.get("error") {
        return Err(format!("api error: {}", err));
    }

    if let Some(choice) = inner
        .get("choices")
        .and_then(|c| c.as_array())
        .and_then(|arr| arr.first())
    {
        if let Some(msg) = choice.get("message") {
            if let Some(s) = msg.get("content").and_then(|c| c.as_str()) {
                if !s.trim().is_empty() {
                    return Ok(s.to_string());
                }
            }
            if let Some(parts) = msg.get("content").and_then(|c| c.as_array()) {
                let mut joined = String::new();
                for p in parts {
                    if let Some(t) = p.get("text").and_then(|v| v.as_str()) {
                        joined.push_str(t);
                    }
                }
                if !joined.trim().is_empty() {
                    return Ok(joined);
                }
            }
            if let Some(r) = msg.get("reasoning").and_then(|v| v.as_str()) {
                if !r.trim().is_empty() {
                    return Ok(r.to_string());
                }
            }
        }
    }

    Err("no completion content in response".to_string())
}

fn extract_agy_result_text(raw: &str) -> String {
    if let Ok(val) = serde_json::from_str::<Value>(raw) {
        if let Some(s) = val.get("result").and_then(|v| v.as_str()) {
            return s.to_string();
        }
        if let Some(s) = val.get("response").and_then(|v| v.as_str()) {
            return s.to_string();
        }
    }
    raw.to_string()
}

fn truncate_str(s: &str, max_chars: usize) -> String {
    s.chars().take(max_chars).collect()
}
