use crate::agent::AbilityKind;
use crate::intent::{parse_intent, Intent, IntentExecutor};
use crate::math::Vec3;
use crate::math::{forward_xz_from_yaw, wrap_angle, Rng};
use crate::sim::{AgentAction, Simulation};
use crate::weapon::WeaponKind;
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::VecDeque;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::thread;
use std::time::Instant;

pub const VISION_SYSTEM_PROMPT: &str = "You are playing a 5-player Valorant-style Deathmatch FPS on a Haven 3-site map (A, B, C, Mid, Garage) using ONLY this first-person screenshot. Enemies are humanoid agents with red outlines, colored armor, and bright white/visor heads. Top-left is a live minimap (white dot + yellow cone = you; red dots = enemies). Center is crosshair. Bottom shows HP/armor, abilities [1]/[2], weapon/ammo. Respond with ONLY a single valid JSON object and no other text: {\"move_forward\": number -1..1, \"move_right\": number -1..1, \"yaw_delta\": number -45..45, \"pitch_delta\": number -20..20, \"shoot\": boolean, \"reload\": boolean, \"switch_weapon\": null or \"Vandal\"|\"Phantom\"|\"Operator\"|\"Sheriff\"|\"Spectre\", \"cast_ability\": null or 1 or 2, \"crouch\": boolean}. Positive yaw_delta turns RIGHT, negative turns LEFT. Positive pitch_delta aims UP, negative aims DOWN. Center crosshair on enemy HEAD and set shoot=true for headshots. If facing a wall or no enemy is visible, turn toward open lanes or red minimap dots and move_forward=1.";

pub const ACCESSIBLE_VISION_PROMPT: &str = "You are playing a Deathmatch FPS. Reply with ONLY one JSON object: {\"move\":\"forward\"|\"left\"|\"right\"|\"back\"|\"stop\",\"aim\":\"far_left\"|\"left\"|\"slight_left\"|\"center\"|\"slight_right\"|\"right\"|\"far_right\",\"shoot\":true|false,\"reload\":false}. Turn toward the enemy bearing in HUD or red minimap dot. When an enemy is visible near center (within 10 deg), set aim=\"center\" and shoot=true. If wall_ahead=true, turn left or right.";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum BotDifficulty {
    #[default]
    Standard,
    Accessible,
}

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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub intent: Option<Intent>,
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
        let low = m.trim().to_ascii_lowercase();
        match low.as_str() {
            "forward" | "fwd" | "up" => act.move_forward = 1.0,
            "back" | "backward" | "down" => act.move_forward = -1.0,
            "left" | "strafe_left" => {
                act.move_forward = 0.25;
                act.move_right = -1.0;
            }
            "right" | "strafe_right" => {
                act.move_forward = 0.25;
                act.move_right = 1.0;
            }
            "stop" | "hold" | "none" => {
                act.move_forward = 0.0;
                act.move_right = 0.0;
            }
            _ => {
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
        }
    }
    if let Some(v) = obj.get("aim").or_else(|| obj.get("turn")) {
        if let Some(s) = v.as_str() {
            act.yaw_delta = match s.trim().to_ascii_lowercase().as_str() {
                "far_left" | "hard_left" => -32.0,
                "mid_left" | "left" | "turn_left" => -18.0,
                "slight_left" | "small_left" => -7.0,
                "center" | "straight" | "none" | "hold" => 0.0,
                "slight_right" | "small_right" => 7.0,
                "mid_right" | "right" | "turn_right" => 18.0,
                "far_right" | "hard_right" => 32.0,
                other => other.parse::<f32>().unwrap_or(0.0).clamp(-45.0, 45.0),
            };
        } else {
            act.yaw_delta = parse_f32(v).clamp(-45.0, 45.0);
        }
    }
    if let Some(v) = obj.get("pitch") {
        if let Some(s) = v.as_str() {
            act.pitch_delta = match s.trim().to_ascii_lowercase().as_str() {
                "up" => 10.0,
                "slight_up" => 4.0,
                "level" | "center" | "none" => 0.0,
                "slight_down" => -4.0,
                "down" => -10.0,
                other => other.parse::<f32>().unwrap_or(0.0).clamp(-25.0, 25.0),
            };
        } else {
            act.pitch_delta = parse_f32(v).clamp(-25.0, 25.0);
        }
    }
    if let Some(v) = obj.get("action").and_then(|v| v.as_str()) {
        match v.trim().to_ascii_lowercase().as_str() {
            "shoot" | "fire" => act.shoot = true,
            "turn_left" | "left" => act.yaw_delta = -18.0,
            "turn_right" | "right" => act.yaw_delta = 18.0,
            "forward" | "move_forward" => act.move_forward = 1.0,
            "back" | "move_back" => act.move_forward = -1.0,
            "reload" => act.reload = true,
            _ => {}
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
    difficulty: BotDifficulty,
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
            difficulty: BotDifficulty::Standard,
        }
    }

    pub fn with_difficulty(mut self, difficulty: BotDifficulty) -> Self {
        self.difficulty = difficulty;
        if difficulty == BotDifficulty::Accessible {
            self.aim_bias_head = 0.2;
        }
        self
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

            let easy = self.difficulty == BotDifficulty::Accessible;
            let blind_jitter = if me.flash_blind_timer > 0.25 {
                18.0
            } else if easy {
                5.5
            } else {
                0.9
            };
            let dyaw = wrap_angle(desired_yaw - me.yaw).to_degrees()
                + self.rng.range_f32(-blind_jitter, blind_jitter);
            let dpitch = (desired_pitch - me.pitch).to_degrees()
                + self.rng.range_f32(-blind_jitter * 0.5, blind_jitter * 0.5);

            let max_yaw = if easy { 12.0 } else { 24.0 };
            let max_pitch = if easy { 8.0 } else { 14.0 };
            act.yaw_delta = dyaw.clamp(-max_yaw * tick_scale, max_yaw * tick_scale);
            act.pitch_delta = dpitch.clamp(-max_pitch * tick_scale, max_pitch * tick_scale);

            let aligned = dyaw.abs() < 6.5 && dpitch.abs() < 5.5 && me.flash_blind_timer < 0.35;
            if aligned && !me.weapon.is_reloading() {
                act.shoot = if easy { self.rng.next_f32() < 0.45 } else { true };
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

#[derive(Debug, Clone, Default)]
pub struct AgentMemory {
    pub last_pos: Option<[f32; 2]>,
    pub stuck_ticks: u32,
    pub last_hp: f32,
    pub recent_damage_taken: f32,
    pub last_damage_taken_time: f32,
    pub last_damage_dealt: f32,
    pub recent_damage_dealt: f32,
    pub last_seen_enemy: Option<(f32, f32, f32)>,
    pub last_seen_pos: Option<(Vec3, f32)>,
    pub kills: u32,
    pub deaths: u32,
    pub last_kill_time: Option<f32>,
    pub last_death_time: Option<f32>,
    pub intent_label: String,
    pub intent_since: f32,
    pub recent_actions: VecDeque<String>,
}

impl AgentMemory {
    pub fn update(&mut self, sim: &Simulation, agent_id: usize) {
        let me = &sim.agents[agent_id];
        if me.stats.kills > self.kills {
            self.last_kill_time = Some(sim.time);
            self.last_seen_pos = None;
            self.last_seen_enemy = None;
        }
        if me.stats.deaths > self.deaths {
            self.last_death_time = Some(sim.time);
        }
        self.kills = me.stats.kills;
        self.deaths = me.stats.deaths;
        if !me.alive {
            self.stuck_ticks = 0;
            self.last_pos = None;
            self.last_hp = 100.0;
            self.recent_damage_taken = 0.0;
            return;
        }
        if let Some(prev) = self.last_pos {
            let dx = me.pos.x - prev[0];
            let dz = me.pos.z - prev[1];
            if dx * dx + dz * dz < 0.004 {
                self.stuck_ticks = self.stuck_ticks.saturating_add(1);
            } else {
                self.stuck_ticks = 0;
            }
        }
        self.last_pos = Some([me.pos.x, me.pos.z]);

        if self.last_hp > 0.0 && me.hp < self.last_hp {
            self.recent_damage_taken = self.last_hp - me.hp;
            self.last_damage_taken_time = sim.time;
        } else if sim.time - self.last_damage_taken_time > 2.5 {
            self.recent_damage_taken = 0.0;
        }
        self.last_hp = me.hp;

        if me.stats.damage_dealt > self.last_damage_dealt {
            self.recent_damage_dealt = me.stats.damage_dealt - self.last_damage_dealt;
            self.last_damage_dealt = me.stats.damage_dealt;
        } else {
            self.recent_damage_dealt *= 0.85;
        }

        let mut best_vis: Option<(f32, f32)> = None;
        let mut best_pos: Option<Vec3> = None;
        for other in &sim.agents {
            if other.id == agent_id || !other.alive {
                continue;
            }
            if sim.can_see(agent_id, other.id) {
                let to = other.pos - me.pos;
                let dist = me.pos.dist(other.pos);
                let desired_yaw = to.x.atan2(to.z);
                let rel_deg = wrap_angle(desired_yaw - me.yaw).to_degrees();
                if best_vis.map(|(_, d)| dist < d).unwrap_or(true) {
                    best_vis = Some((rel_deg, dist));
                    best_pos = Some(other.pos);
                }
            }
        }
        if let Some((deg, dist)) = best_vis {
            self.last_seen_enemy = Some((deg, dist, sim.time));
        }
        if let Some(p) = best_pos {
            self.last_seen_pos = Some((p, sim.time));
        }
    }

    pub fn record_action(&mut self, tick: u64, act: &AgentAction) {
        let mv = if act.move_forward > 0.5 && act.move_right.abs() < 0.3 {
            "fwd"
        } else if act.move_forward < -0.5 {
            "back"
        } else if act.move_right < -0.3 {
            "left"
        } else if act.move_right > 0.3 {
            "right"
        } else {
            "stop"
        };
        let entry = format!(
            "t{}:{},yaw={:+.0},fire={}",
            tick,
            mv,
            act.yaw_delta,
            if act.shoot { 1 } else { 0 }
        );
        self.recent_actions.push_back(entry);
        while self.recent_actions.len() > 4 {
            self.recent_actions.pop_front();
        }
    }

    pub fn record_intent(&mut self, sim: &Simulation, intent: &Intent) {
        let label = intent.label();
        if label != self.intent_label {
            self.intent_since = sim.time;
            self.intent_label = label.clone();
        }
        self.recent_actions.push_back(format!("t{:.1}s:{}", sim.time, label));
        while self.recent_actions.len() > 6 {
            self.recent_actions.pop_front();
        }
    }

    pub fn memory_line(&self, sim: &Simulation, agent_id: usize) -> String {
        let me = &sim.agents[agent_id];
        let last_seen = match self.last_seen_pos {
            Some((p, t)) if sim.time - t <= 10.0 => {
                let to = p - me.pos;
                let bearing = wrap_angle(to.x.atan2(to.z) - me.yaw).to_degrees();
                format!(
                    "last_seen_bearing_deg={:+.0} last_seen_dist={:.1}m last_seen_ago={:.1}s",
                    bearing,
                    me.pos.dist_xz(p),
                    sim.time - t
                )
            }
            _ => "last_seen=none".to_string(),
        };
        let ago = |t: Option<f32>| t.map(|t| format!("{:.1}s", sim.time - t)).unwrap_or_else(|| "never".to_string());
        format!(
            "MEMORY: {} kills={} deaths={} last_kill_ago={} last_death_ago={} hit_by_unseen={} current_intent={} intent_held={:.1}s stuck_for={:.1}s",
            last_seen,
            self.kills,
            self.deaths,
            ago(self.last_kill_time),
            ago(self.last_death_time),
            self.recent_damage_taken > 0.0 && self.last_seen_pos.map(|(_, t)| sim.time - t > 1.0).unwrap_or(true),
            if self.intent_label.is_empty() { "none" } else { &self.intent_label },
            sim.time - self.intent_since,
            self.stuck_ticks as f32 * sim.dt
        )
    }
}

pub struct VisionHttpController {
    pub endpoint: String,
    pub model: String,
    pub kh_item: Option<String>,
    pub decision_interval: u64,
    pub max_tokens: u32,
    pub trace_path: Option<PathBuf>,
    pub context_frames: usize,
    pub async_mode: bool,
    pub accessible_mode: bool,
    frame_history: VecDeque<String>,
    memory: AgentMemory,
    executor: IntentExecutor,
    in_flight: bool,
    req_tx: Option<mpsc::Sender<(u64, usize, Vec<String>, String)>>,
    resp_rx: Option<mpsc::Receiver<VisionDecisionRecord>>,
    last_decision_tick: u64,
    cached_action: AgentAction,
    pending_yaw: f32,
    pending_pitch: f32,
    pub calls: u32,
    pub parse_ok: u32,
    pub total_latency_ms: u64,
}

pub fn build_accessible_hud_prompt(sim: &Simulation, agent_id: usize) -> String {
    build_accessible_hud_prompt_with_memory(sim, agent_id, &AgentMemory::default())
}

pub fn build_accessible_hud_prompt_with_memory(
    sim: &Simulation,
    agent_id: usize,
    mem: &AgentMemory,
) -> String {
    let me = &sim.agents[agent_id];
    let fwd = forward_xz_from_yaw(me.yaw);
    let right = crate::math::Vec3::new(fwd.z, 0.0, -fwd.x);
    let ahead = me.pos + fwd * 1.4;
    let left_pt = me.pos - right * 1.2;
    let right_pt = me.pos + right * 1.2;
    let wall_ahead = sim.map.collides_circle(ahead.x, ahead.z, me.pos.y, 0.45);
    let wall_left = sim.map.collides_circle(left_pt.x, left_pt.z, me.pos.y, 0.45);
    let wall_right = sim.map.collides_circle(right_pt.x, right_pt.z, me.pos.y, 0.45);
    let stuck = mem.stuck_ticks >= 12;

    let mut best_vis: Option<(f32, f32, f32)> = None;
    let mut best_any: Option<(f32, f32)> = None;
    for other in &sim.agents {
        if other.id == agent_id || !other.alive {
            continue;
        }
        let to = other.pos - me.pos;
        let dist = me.pos.dist(other.pos);
        let desired_yaw = to.x.atan2(to.z);
        let rel_deg = wrap_angle(desired_yaw - me.yaw).to_degrees();
        if sim.can_see(agent_id, other.id) {
            let head_to = other.head_center() - me.eye_pos();
            let horiz = (head_to.x * head_to.x + head_to.z * head_to.z).sqrt().max(1e-4);
            let desired_pitch = (head_to.y / horiz).atan();
            let pitch_deg = (desired_pitch - me.pitch).to_degrees();
            if best_vis.map(|(_, _, d)| dist < d).unwrap_or(true) {
                best_vis = Some((rel_deg, pitch_deg, dist));
            }
        }
        if sim.is_revealed_on_minimap(agent_id, other.id) && best_any.map(|(_, d)| dist < d).unwrap_or(true) {
            best_any = Some((rel_deg, dist));
        }
    }

    let enemy_str = if let Some((deg, pitch_deg, dist)) = best_vis {
        format!(
            "enemy_visible=true bearing_deg={:+.0} pitch_deg={:+.0} dist={:.1}m",
            deg, pitch_deg, dist
        )
    } else if let Some((deg, dist)) = best_any {
        let s = format!("enemy_visible=false minimap_bearing_deg={:+.0} dist={:.1}m", deg, dist);
        s
    } else {
        "enemy_visible=false".to_string()
    };

    let zone = format!("{:?}", sim.map.zone_at(me.pos));
    let mut nav_bearing = 0.0f32;
    let wps = &sim.map.waypoints;
    if !wps.is_empty() {
        let nearest_idx = wps
            .iter()
            .enumerate()
            .min_by(|(_, a), (_, b)| {
                me.pos
                    .dist_xz(a.pos)
                    .partial_cmp(&me.pos.dist_xz(b.pos))
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
            .map(|(i, _)| i)
            .unwrap_or(0);
        let cur_wp = &wps[nearest_idx];
        let mut target_wp = nearest_idx;
        if me.pos.dist_xz(cur_wp.pos) < 3.0 && !cur_wp.neighbors.is_empty() {
            let mut best_d = f32::INFINITY;
            for other in &sim.agents {
                if other.id != agent_id && other.alive {
                    for &n in &cur_wp.neighbors {
                        let d = wps[n].pos.dist_xz(other.pos);
                        if d < best_d {
                            best_d = d;
                            target_wp = n;
                        }
                    }
                }
            }
        }
        let to_wp = wps[target_wp].pos - me.pos;
        nav_bearing = wrap_angle(to_wp.x.atan2(to_wp.z) - me.yaw).to_degrees();
    }

    let hist = if mem.recent_actions.is_empty() {
        "none".to_string()
    } else {
        mem.recent_actions.iter().cloned().collect::<Vec<_>>().join(",")
    };

    format!(
        "{}\nHUD: zone={} hp={:.0} ammo={} reloading={} wall_ahead={} wall_left={} wall_right={} stuck={} nav_bearing_deg={:+.0} dmg_taken={:.0} dmg_dealt={:.0} {}\n{}\nHISTORY: {}",
        ACCESSIBLE_VISION_PROMPT,
        zone,
        me.hp,
        me.weapon.ammo,
        me.weapon.is_reloading(),
        wall_ahead,
        wall_left,
        wall_right,
        stuck,
        nav_bearing,
        mem.recent_damage_taken,
        mem.recent_damage_dealt,
        enemy_str,
        mem.memory_line(sim, agent_id),
        hist
    )
}

fn execute_vision_http(
    endpoint: &str,
    model: &str,
    kh_item: Option<&str>,
    max_tokens: u32,
    tick: u64,
    agent_id: usize,
    backend_label: String,
    prompt_text: &str,
    data_urls: &[String],
    trace_path: Option<&PathBuf>,
) -> VisionDecisionRecord {
    let start = Instant::now();
    let mut content = Vec::with_capacity(data_urls.len() + 1);
    content.push(serde_json::json!({ "type": "text", "text": prompt_text }));
    for url in data_urls {
        content.push(serde_json::json!({ "type": "image_url", "image_url": { "url": url } }));
    }
    let payload = serde_json::json!({
        "model": model,
        "temperature": 0.1,
        "max_tokens": max_tokens,
        "reasoning": { "enabled": false },
        "messages": [
            {
                "role": "user",
                "content": content
            }
        ]
    });
    let body_str = payload.to_string();

    let resp_res = if let Some(item) = kh_item {
        let output = Command::new("/usr/local/bin/kh")
            .args([
                "http",
                item,
                endpoint,
                "-X",
                "POST",
                "-H",
                "Content-Type: application/json",
                "--purpose",
                "fpsbench vision-only agent step",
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
                endpoint,
            ])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
        {
            Ok(c) => c,
            Err(e) => {
                return VisionDecisionRecord {
                    tick,
                    agent_id,
                    backend: backend_label,
                    model: model.to_string(),
                    latency_ms: start.elapsed().as_millis() as u64,
                    parsed_ok: false,
                    action: AgentAction::default(),
                    raw_excerpt: String::new(),
                    error: Some(format!("curl spawn failed: {}", e)),
                    intent: None,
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
    let rec = match resp_res {
        Ok(raw_http) => {
            let content_res = extract_chat_completion_text(&raw_http);
            match content_res {
                Ok(content_text) => match parse_action_from_text(&content_text) {
                    Ok(action) => VisionDecisionRecord {
                        tick,
                        agent_id,
                        backend: backend_label,
                        model: model.to_string(),
                        latency_ms,
                        parsed_ok: true,
                        action,
                        raw_excerpt: truncate_str(&content_text, 240),
                        error: None,
                        intent: parse_intent(&content_text),
                    },
                    Err(e) => VisionDecisionRecord {
                        tick,
                        agent_id,
                        backend: backend_label,
                        model: model.to_string(),
                        latency_ms,
                        parsed_ok: false,
                        action: AgentAction::default(),
                        raw_excerpt: truncate_str(&content_text, 240),
                        error: Some(format!("action parse error: {}", e)),
                        intent: None,
                    },
                },
                Err(e) => VisionDecisionRecord {
                    tick,
                    agent_id,
                    backend: backend_label,
                    model: model.to_string(),
                    latency_ms,
                    parsed_ok: false,
                    action: AgentAction::default(),
                    raw_excerpt: truncate_str(&raw_http, 240),
                    error: Some(e),
                    intent: None,
                },
            }
        }
        Err(e) => VisionDecisionRecord {
            tick,
            agent_id,
            backend: backend_label,
            model: model.to_string(),
            latency_ms,
            parsed_ok: false,
            action: AgentAction::default(),
            raw_excerpt: String::new(),
            error: Some(e),
            intent: None,
        },
    };

    if let Some(path) = trace_path {
        if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(path) {
            if let Ok(line) = serde_json::to_string(&rec) {
                let _ = writeln!(f, "{}", line);
            }
        }
    }
    rec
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
            context_frames: 1,
            async_mode: false,
            accessible_mode: false,
            frame_history: VecDeque::new(),
            memory: AgentMemory::default(),
            executor: IntentExecutor::default(),
            in_flight: false,
            req_tx: None,
            resp_rx: None,
            last_decision_tick: u64::MAX / 2,
            cached_action: AgentAction::default(),
            pending_yaw: 0.0,
            pending_pitch: 0.0,
            calls: 0,
            parse_ok: 0,
            total_latency_ms: 0,
        }
    }

    pub fn with_context_frames(mut self, n: usize) -> Self {
        self.context_frames = n.max(1);
        self
    }

    pub fn with_async_mode(mut self, enabled: bool) -> Self {
        self.async_mode = enabled;
        self
    }

    pub fn with_accessible_mode(mut self, enabled: bool) -> Self {
        self.accessible_mode = enabled;
        self
    }

    fn ensure_worker(&mut self) {
        if self.req_tx.is_some() {
            return;
        }
        let (req_tx, req_rx) = mpsc::channel::<(u64, usize, Vec<String>, String)>();
        let (resp_tx, resp_rx) = mpsc::channel::<VisionDecisionRecord>();
        let endpoint = self.endpoint.clone();
        let model = self.model.clone();
        let kh_item = self.kh_item.clone();
        let max_tokens = self.max_tokens;
        let backend_label = self.backend_label();
        let trace_path = self.trace_path.clone();
        thread::spawn(move || {
            while let Ok((tick, agent_id, urls, prompt)) = req_rx.recv() {
                let rec = execute_vision_http(
                    &endpoint,
                    &model,
                    kh_item.as_deref(),
                    max_tokens,
                    tick,
                    agent_id,
                    backend_label.clone(),
                    &prompt,
                    &urls,
                    trace_path.as_ref(),
                );
                if resp_tx.send(rec).is_err() {
                    break;
                }
            }
        });
        self.req_tx = Some(req_tx);
        self.resp_rx = Some(resp_rx);
    }

    fn push_frame(&mut self, obs: &ObservationFrame<'_>) -> Vec<String> {
        let b64 = base64::engine::general_purpose::STANDARD.encode(obs.jpeg_bytes);
        let data_url = format!("data:image/jpeg;base64,{}", b64);
        self.frame_history.push_back(data_url);
        while self.frame_history.len() > self.context_frames {
            self.frame_history.pop_front();
        }
        self.frame_history.iter().cloned().collect()
    }

    pub fn query_once(&mut self, obs: &ObservationFrame<'_>) -> VisionDecisionRecord {
        self.query_once_with_prompt(obs, VISION_SYSTEM_PROMPT)
    }

    pub fn query_once_with_prompt(
        &mut self,
        obs: &ObservationFrame<'_>,
        prompt_text: &str,
    ) -> VisionDecisionRecord {
        let urls = self.push_frame(obs);
        let rec = execute_vision_http(
            &self.endpoint,
            &self.model,
            self.kh_item.as_deref(),
            self.max_tokens,
            obs.tick,
            obs.agent_id,
            self.backend_label(),
            prompt_text,
            &urls,
            self.trace_path.as_ref(),
        );
        self.calls += 1;
        self.total_latency_ms += rec.latency_ms;
        if rec.parsed_ok {
            self.parse_ok += 1;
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

    fn telemetry(&self) -> ControllerTelemetry {
        ControllerTelemetry {
            model_label: self.model.clone(),
            model_id: self.model.clone(),
            prompt_tokens: 0,
            completion_tokens: 0,
            total_tokens: 0,
            cost_usd: 0.0,
            avg_latency_ms: if self.calls > 0 {
                self.total_latency_ms / self.calls as u64
            } else {
                0
            },
        }
    }

    fn decide(
        &mut self,
        sim: &Simulation,
        agent_id: usize,
        obs: Option<&ObservationFrame<'_>>,
    ) -> AgentAction {
        if !sim.agents[agent_id].alive {
            self.memory.update(sim, agent_id);
            return AgentAction::default();
        }
        self.memory.update(sim, agent_id);
        if self.async_mode {
            self.ensure_worker();
            if let Some(ref rx) = self.resp_rx {
                while let Ok(rec) = rx.try_recv() {
                    self.in_flight = false;
                    self.calls += 1;
                    self.total_latency_ms += rec.latency_ms;
                    self.last_decision_tick = sim.tick;
                    if rec.parsed_ok && rec.intent.is_some() {
                        self.parse_ok += 1;
                        let intent = rec.intent.unwrap();
                        self.memory.record_intent(sim, &intent);
                        self.executor.set(intent);
                    } else if rec.parsed_ok {
                        self.parse_ok += 1;
                        self.memory.record_action(sim.tick, &rec.action);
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

            if self.executor.intent.is_some() {
                if !self.in_flight {
                    if let Some(frame) = obs {
                        let urls = self.push_frame(frame);
                        let prompt = build_accessible_hud_prompt_with_memory(sim, agent_id, &self.memory);
                        if let Some(ref tx) = self.req_tx {
                            if tx.send((sim.tick, agent_id, urls, prompt)).is_ok() {
                                self.in_flight = true;
                            }
                        }
                    }
                }
                return self.executor.step(sim, agent_id, self.memory.last_seen_pos);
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

            if !self.in_flight && self.pending_yaw.abs() < 0.01 && self.pending_pitch.abs() < 0.01 {
                if let Some(frame) = obs {
                    let urls = self.push_frame(frame);
                    let prompt = if self.accessible_mode {
                        build_accessible_hud_prompt_with_memory(sim, agent_id, &self.memory)
                    } else {
                        VISION_SYSTEM_PROMPT.to_string()
                    };
                    if let Some(ref tx) = self.req_tx {
                        if tx.send((sim.tick, agent_id, urls, prompt)).is_ok() {
                            self.in_flight = true;
                        }
                    }
                }
            }
            return step_act;
        }

        let should_query = self.last_decision_tick > sim.tick
            || sim.tick.saturating_sub(self.last_decision_tick) >= self.decision_interval;

        if should_query {
            if let Some(frame) = obs {
                let prompt = if self.accessible_mode {
                    build_accessible_hud_prompt_with_memory(sim, agent_id, &self.memory)
                } else {
                    VISION_SYSTEM_PROMPT.to_string()
                };
                let rec = self.query_once_with_prompt(frame, &prompt);
                self.last_decision_tick = sim.tick;
                if rec.parsed_ok && rec.intent.is_some() {
                    let intent = rec.intent.unwrap();
                    self.memory.record_intent(sim, &intent);
                    self.executor.set(intent);
                } else if rec.parsed_ok {
                    self.memory.record_action(sim.tick, &rec.action);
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

        if self.executor.intent.is_some() {
            return self.executor.step(sim, agent_id, self.memory.last_seen_pos);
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
                intent: None,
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
                        intent: None,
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
                            intent: None,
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
                            intent: None,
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
                intent: None,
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
