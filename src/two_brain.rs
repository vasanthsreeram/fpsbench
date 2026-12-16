use crate::agent::AbilityKind;
use crate::controller::{
    extract_chat_completion_text, extract_chat_completion_usage, extract_json_object,
    pretty_model_name, AgentController, CompletionUsage, ControllerTelemetry, ObservationFrame,
};
use crate::map::ZoneId;
use crate::math::{forward_xz_from_yaw, wrap_angle, Rng};
use crate::sim::{AgentAction, Simulation};
use crate::weapon::WeaponKind;
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::VecDeque;
use std::fs::OpenOptions;
use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, SyncSender, TrySendError};
use std::sync::{Arc, Mutex, RwLock};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

pub const S2_SYSTEM_PROMPT: &str = "You are System 2, the strategic coach for a Valorant-style Deathmatch FPS agent on Haven (zones: ASite, ALong, AShort, ALink, BSite, Mid, CLink, Garage, CSite, CLong, DefenderSpawn, AttackerSpawn). Tune System 1's fast motor/tactical harness mid-match based on live telemetry to maximize kills, K/D, ADR, and headshot %. Weapons: Vandal (160 HS / 40 body, strong all ranges, high move spread), Phantom (156 HS / 39 body, faster fire rate & lower recoil, strong close-mid), Operator (255 HS / 150 body, slow fire, lethal long range when still), Sheriff (159 HS, 6 mag), Spectre (78 HS, very low move spread, close range). Mechanics: moving while shooting adds heavy spread; crouching and tap/burst firing at range increases headshot rate; kills grant +25 HP and instant mag refill so winning duels quickly beats retreating too early. Parameter semantics: aggression (0.0..1.0, higher = hunt enemies & push), preferred_range (5.0..28.0m), strafe_cadence (0.25..2.0s), burst_vs_tap_dist (4.0..30.0m, tap-fire above this dist), peek_style (\"Wide\"|\"Jiggle\"|\"Hold\"|\"Crouch\"), retreat_hp (0.0..85.0, disengage below this HP; low values keep pressure on), preaim_sensitivity (0.4..1.5, higher = faster target snap, tighter aim, and minimap pre-aim), aim_head_bias (0.35..0.98, higher = aim for head more often), zone_preference (null or zone name), weapon_choice (null or \"Vandal\"|\"Phantom\"|\"Operator\"|\"Sheriff\"|\"Spectre\"), active_directive (short uppercase tag), focus_enemy (null or enemy name), avoid_zone (null or zone name), rationale (short string <= 160 chars). Respond with ONLY a single valid JSON object.";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum PeekStyle {
    Wide,
    Jiggle,
    Hold,
    Crouch,
}

impl PeekStyle {
    pub fn from_str_loose(s: &str) -> Option<Self> {
        let norm = s.trim().to_ascii_lowercase();
        match norm.as_str() {
            "wide" | "wide_peek" | "widepeek" => Some(Self::Wide),
            "jiggle" | "jiggle_peek" | "jigglepeek" | "shoulder" => Some(Self::Jiggle),
            "hold" | "angle" | "static" | "anchor" => Some(Self::Hold),
            "crouch" | "crouch_peek" | "crouchpeek" => Some(Self::Crouch),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct S1HarnessConfig {
    pub aggression: f32,
    pub preferred_range: f32,
    pub strafe_cadence: f32,
    pub burst_vs_tap_dist: f32,
    pub peek_style: PeekStyle,
    pub retreat_hp: f32,
    pub preaim_sensitivity: f32,
    pub aim_head_bias: f32,
    pub zone_preference: Option<ZoneId>,
    pub weapon_choice: Option<WeaponKind>,
}

impl Default for S1HarnessConfig {
    fn default() -> Self {
        Self {
            aggression: 0.55,
            preferred_range: 13.0,
            strafe_cadence: 0.85,
            burst_vs_tap_dist: 14.0,
            peek_style: PeekStyle::Jiggle,
            retreat_hp: 30.0,
            preaim_sensitivity: 1.0,
            aim_head_bias: 0.72,
            zone_preference: None,
            weapon_choice: None,
        }
    }
}

impl S1HarnessConfig {
    pub fn clamp_in_place(&mut self) {
        self.aggression = clamp_finite(self.aggression, 0.0, 1.0, 0.55);
        self.preferred_range = clamp_finite(self.preferred_range, 5.0, 28.0, 13.0);
        self.strafe_cadence = clamp_finite(self.strafe_cadence, 0.25, 2.0, 0.85);
        self.burst_vs_tap_dist = clamp_finite(self.burst_vs_tap_dist, 4.0, 30.0, 14.0);
        self.retreat_hp = clamp_finite(self.retreat_hp, 0.0, 85.0, 30.0);
        self.preaim_sensitivity = clamp_finite(self.preaim_sensitivity, 0.4, 1.5, 1.0);
        self.aim_head_bias = clamp_finite(self.aim_head_bias, 0.35, 0.98, 0.72);
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TacticalContext {
    pub active_directive: String,
    pub focus_enemy: Option<String>,
    pub avoid_zone: Option<ZoneId>,
    pub rationale: String,
}

impl Default for TacticalContext {
    fn default() -> Self {
        Self {
            active_directive: "BALANCED_ROAM".to_string(),
            focus_enemy: None,
            avoid_zone: None,
            rationale: "Initial baseline S1 harness".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HarnessSnapshot {
    pub version: u64,
    pub config: S1HarnessConfig,
    pub context: TacticalContext,
}

impl Default for HarnessSnapshot {
    fn default() -> Self {
        Self {
            version: 0,
            config: S1HarnessConfig::default(),
            context: TacticalContext::default(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ConfigDiffEntry {
    pub field: String,
    pub old: String,
    pub new: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct S2ReconfigEvent {
    pub timestamp_sim_secs: f32,
    pub tick: u64,
    pub trigger: String,
    pub telemetry_summary: String,
    pub latency_ms: u64,
    pub parsed_ok: bool,
    pub diff: Vec<ConfigDiffEntry>,
    pub rationale: String,
    pub error: Option<String>,
    pub new_version: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct S2Stats {
    pub enabled: bool,
    pub model: String,
    pub memory_window: usize,
    pub triggers_sent: u32,
    pub triggers_dropped_busy: u32,
    pub calls: u32,
    pub valid_reconfigs: u32,
    pub failed_calls: u32,
    pub total_latency_ms: u64,
    pub avg_latency_ms: u64,
    pub prompt_tokens: u64,
    pub completion_tokens: u64,
    pub total_tokens: u64,
    pub cost_usd: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TwoBrainView {
    pub agent_id: usize,
    pub version: u64,
    pub config: S1HarnessConfig,
    pub context: TacticalContext,
    pub stats: S2Stats,
    pub recent_decisions: Vec<S2ReconfigEvent>,
}

pub struct SharedTwoBrainState {
    pub version: AtomicU64,
    pub harness: RwLock<HarnessSnapshot>,
    pub stats: Mutex<S2Stats>,
    pub recent_decisions: Mutex<Vec<S2ReconfigEvent>>,
}

impl SharedTwoBrainState {
    pub fn new(
        enabled: bool,
        model: String,
        memory_window: usize,
        initial_config: S1HarnessConfig,
    ) -> Self {
        let mut cfg = initial_config;
        cfg.clamp_in_place();
        Self {
            version: AtomicU64::new(0),
            harness: RwLock::new(HarnessSnapshot {
                version: 0,
                config: cfg,
                context: TacticalContext::default(),
            }),
            stats: Mutex::new(S2Stats {
                enabled,
                model,
                memory_window,
                ..S2Stats::default()
            }),
            recent_decisions: Mutex::new(Vec::new()),
        }
    }

    pub fn snapshot_view(&self, agent_id: usize) -> TwoBrainView {
        let snap = self
            .harness
            .read()
            .map(|g| g.clone())
            .unwrap_or_default();
        let stats = self.stats.lock().map(|g| g.clone()).unwrap_or_default();
        let recent_decisions = self
            .recent_decisions
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default();
        TwoBrainView {
            agent_id,
            version: snap.version,
            config: snap.config,
            context: snap.context,
            stats,
            recent_decisions,
        }
    }
}

#[derive(Debug, Clone)]
pub enum S2Backend {
    Disabled,
    Http {
        endpoint: String,
        model: String,
        kh_item: Option<String>,
        include_vision: bool,
    },
    Mock {
        responses: Vec<String>,
        delay_ms: u64,
    },
}

#[derive(Debug, Clone)]
pub struct S2Settings {
    pub backend: S2Backend,
    pub interval_secs: f32,
    pub min_cooldown_secs: f32,
    pub memory_window: usize,
    pub log_path: Option<PathBuf>,
    pub verbose: bool,
}

impl Default for S2Settings {
    fn default() -> Self {
        Self {
            backend: S2Backend::Disabled,
            interval_secs: 12.0,
            min_cooldown_secs: 5.0,
            memory_window: 6,
            log_path: None,
            verbose: true,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct FrameMemoryEntry {
    pub t: f32,
    pub zone: ZoneId,
    pub hp: f32,
    pub weapon: WeaponKind,
    pub speed: f32,
    pub airborne: bool,
    pub visible_enemies: u32,
    pub nearest_enemy_m: Option<f32>,
    pub kills: u32,
    pub deaths: u32,
    pub damage: f32,
}

#[derive(Debug, Clone, Serialize)]
struct DeathSummary {
    time: f32,
    killer: String,
    weapon: WeaponKind,
    headshot: bool,
    zone: ZoneId,
}

#[derive(Debug, Clone, Serialize)]
struct KillSummary {
    time: f32,
    victim: String,
    weapon: WeaponKind,
    headshot: bool,
    zone: ZoneId,
}

#[derive(Debug, Clone, Serialize)]
struct OpponentTendency {
    name: String,
    kills: u32,
    deaths: u32,
    weapon: WeaponKind,
    zone: ZoneId,
}

#[derive(Debug, Clone)]
struct S2TriggerPayload {
    tick: u64,
    sim_time: f32,
    remaining_time: f32,
    trigger: String,
    agent_name: String,
    role: String,
    current_weapon: WeaponKind,
    current_zone: ZoneId,
    hp: f32,
    armor: f32,
    kills: u32,
    deaths: u32,
    headshots: u32,
    shots_fired: u32,
    hits: u32,
    damage_dealt: f32,
    avg_engagement_dist: f32,
    close_fights: u32,
    mid_fights: u32,
    long_fights: u32,
    recent_deaths: Vec<DeathSummary>,
    recent_kills: Vec<KillSummary>,
    opponents: Vec<OpponentTendency>,
    current_config: S1HarnessConfig,
    current_context: TacticalContext,
    memory_window: usize,
    memory_frames: Vec<FrameMemoryEntry>,
    pov_jpeg: Option<Vec<u8>>,
}

impl S2TriggerPayload {
    fn compact_summary(&self) -> String {
        let kd = if self.deaths == 0 {
            self.kills as f32
        } else {
            self.kills as f32 / self.deaths as f32
        };
        let hs_pct = if self.kills > 0 {
            (self.headshots as f32 / self.kills as f32) * 100.0
        } else {
            0.0
        };
        let hit_pct = if self.shots_fired > 0 {
            (self.hits as f32 / self.shots_fired as f32) * 100.0
        } else {
            0.0
        };
        let dpm = if self.sim_time > 1.0 {
            self.damage_dealt * (60.0 / self.sim_time)
        } else {
            self.damage_dealt
        };
        format!(
            "t={:.1}s K/D={}/{}({:.2}) HS={:.0}% Hit={:.0}% DPM={:.0} dist={:.1}m wp={:?} zone={:?}",
            self.sim_time,
            self.kills,
            self.deaths,
            kd,
            hs_pct,
            hit_pct,
            dpm,
            self.avg_engagement_dist,
            self.current_weapon,
            self.current_zone
        )
    }

    fn build_user_prompt(&self) -> String {
        let kd = if self.deaths == 0 {
            self.kills as f32
        } else {
            self.kills as f32 / self.deaths as f32
        };
        let hs_pct = if self.kills > 0 {
            (self.headshots as f32 / self.kills as f32) * 100.0
        } else {
            0.0
        };
        let hit_pct = if self.shots_fired > 0 {
            (self.hits as f32 / self.shots_fired as f32) * 100.0
        } else {
            0.0
        };
        let telemetry = serde_json::json!({
            "trigger": self.trigger,
            "match_time_s": (self.sim_time * 10.0).round() / 10.0,
            "remaining_s": (self.remaining_time * 10.0).round() / 10.0,
            "agent": {
                "name": self.agent_name,
                "role": self.role,
                "weapon": self.current_weapon,
                "zone": self.current_zone,
                "hp": self.hp.round(),
                "armor": self.armor.round(),
            },
            "stats": {
                "kills": self.kills,
                "deaths": self.deaths,
                "kd": (kd * 100.0).round() / 100.0,
                "headshots": self.headshots,
                "hs_pct": hs_pct.round(),
                "hit_pct": hit_pct.round(),
                "damage_dealt": self.damage_dealt.round(),
                "avg_fight_dist_m": (self.avg_engagement_dist * 10.0).round() / 10.0,
                "fights_close_mid_long": [self.close_fights, self.mid_fights, self.long_fights],
            },
            "recent_deaths": self.recent_deaths,
            "recent_kills": self.recent_kills,
            "opponents": self.opponents,
            "memory_window_size": self.memory_window,
            "memory_frames": self.memory_frames,
            "current_s1_config": self.current_config,
            "current_tactical_context": self.current_context,
        });
        format!(
            "Live match telemetry:\n{}\nOutput ONLY a single JSON object patching S1 config/context to maximize kills and K/D.",
            telemetry
        )
    }
}

pub fn parse_and_apply_s2_patch(
    current_cfg: &S1HarnessConfig,
    current_ctx: &TacticalContext,
    raw: &str,
) -> Result<(S1HarnessConfig, TacticalContext, Vec<ConfigDiffEntry>), String> {
    let cleaned = raw
        .trim()
        .trim_start_matches("```json")
        .trim_start_matches("```")
        .trim_end_matches("```")
        .trim();

    let json_slice =
        extract_json_object(cleaned).ok_or_else(|| "no json object found".to_string())?;
    let val: Value = serde_json::from_str(json_slice).map_err(|e| e.to_string())?;
    let root = val
        .as_object()
        .ok_or_else(|| "root is not json object".to_string())?;

    let mut cfg = current_cfg.clone();
    let mut ctx = current_ctx.clone();
    let mut diffs = Vec::new();

    let cfg_obj = root
        .get("config")
        .or_else(|| root.get("s1_config"))
        .or_else(|| root.get("harness"))
        .and_then(|v| v.as_object())
        .unwrap_or(root);

    let ctx_obj = root
        .get("context")
        .or_else(|| root.get("tactical_context"))
        .and_then(|v| v.as_object())
        .unwrap_or(root);

    let lookup_cfg = |k: &str| cfg_obj.get(k).or_else(|| root.get(k));
    let lookup_ctx = |k: &str| ctx_obj.get(k).or_else(|| root.get(k));

    if let Some(v) = lookup_cfg("aggression").and_then(value_to_f32) {
        let clamped = v.clamp(0.0, 1.0);
        if (clamped - cfg.aggression).abs() > 1e-4 {
            diffs.push(ConfigDiffEntry {
                field: "aggression".to_string(),
                old: format!("{:.2}", cfg.aggression),
                new: format!("{:.2}", clamped),
            });
            cfg.aggression = clamped;
        }
    }
    if let Some(v) = lookup_cfg("preferred_range").and_then(value_to_f32) {
        let clamped = v.clamp(5.0, 28.0);
        if (clamped - cfg.preferred_range).abs() > 1e-3 {
            diffs.push(ConfigDiffEntry {
                field: "preferred_range".to_string(),
                old: format!("{:.1}", cfg.preferred_range),
                new: format!("{:.1}", clamped),
            });
            cfg.preferred_range = clamped;
        }
    }
    if let Some(v) = lookup_cfg("strafe_cadence").and_then(value_to_f32) {
        let clamped = v.clamp(0.25, 2.0);
        if (clamped - cfg.strafe_cadence).abs() > 1e-4 {
            diffs.push(ConfigDiffEntry {
                field: "strafe_cadence".to_string(),
                old: format!("{:.2}", cfg.strafe_cadence),
                new: format!("{:.2}", clamped),
            });
            cfg.strafe_cadence = clamped;
        }
    }
    if let Some(v) = lookup_cfg("burst_vs_tap_dist").and_then(value_to_f32) {
        let clamped = v.clamp(4.0, 30.0);
        if (clamped - cfg.burst_vs_tap_dist).abs() > 1e-3 {
            diffs.push(ConfigDiffEntry {
                field: "burst_vs_tap_dist".to_string(),
                old: format!("{:.1}", cfg.burst_vs_tap_dist),
                new: format!("{:.1}", clamped),
            });
            cfg.burst_vs_tap_dist = clamped;
        }
    }
    if let Some(s) = lookup_cfg("peek_style").and_then(|v| v.as_str()) {
        if let Some(ps) = PeekStyle::from_str_loose(s) {
            if ps != cfg.peek_style {
                diffs.push(ConfigDiffEntry {
                    field: "peek_style".to_string(),
                    old: format!("{:?}", cfg.peek_style),
                    new: format!("{:?}", ps),
                });
                cfg.peek_style = ps;
            }
        }
    }
    if let Some(v) = lookup_cfg("retreat_hp").and_then(value_to_f32) {
        let clamped = v.clamp(0.0, 85.0);
        if (clamped - cfg.retreat_hp).abs() > 1e-3 {
            diffs.push(ConfigDiffEntry {
                field: "retreat_hp".to_string(),
                old: format!("{:.0}", cfg.retreat_hp),
                new: format!("{:.0}", clamped),
            });
            cfg.retreat_hp = clamped;
        }
    }
    if let Some(v) = lookup_cfg("preaim_sensitivity").and_then(value_to_f32) {
        let clamped = v.clamp(0.4, 1.5);
        if (clamped - cfg.preaim_sensitivity).abs() > 1e-4 {
            diffs.push(ConfigDiffEntry {
                field: "preaim_sensitivity".to_string(),
                old: format!("{:.2}", cfg.preaim_sensitivity),
                new: format!("{:.2}", clamped),
            });
            cfg.preaim_sensitivity = clamped;
        }
    }
    if let Some(v) = lookup_cfg("aim_head_bias").and_then(value_to_f32) {
        let clamped = v.clamp(0.35, 0.98);
        if (clamped - cfg.aim_head_bias).abs() > 1e-4 {
            diffs.push(ConfigDiffEntry {
                field: "aim_head_bias".to_string(),
                old: format!("{:.2}", cfg.aim_head_bias),
                new: format!("{:.2}", clamped),
            });
            cfg.aim_head_bias = clamped;
        }
    }
    if let Some(v) = lookup_cfg("zone_preference") {
        let next_zone = if v.is_null() {
            Some(None)
        } else if let Some(s) = v.as_str() {
            let trimmed = s.trim();
            if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("none") || trimmed.eq_ignore_ascii_case("null") {
                Some(None)
            } else {
                ZoneId::from_str_loose(trimmed).map(Some)
            }
        } else {
            None
        };
        if let Some(nz) = next_zone {
            if nz != cfg.zone_preference {
                diffs.push(ConfigDiffEntry {
                    field: "zone_preference".to_string(),
                    old: format!("{:?}", cfg.zone_preference),
                    new: format!("{:?}", nz),
                });
                cfg.zone_preference = nz;
            }
        }
    }
    if let Some(v) = lookup_cfg("weapon_choice") {
        let next_wp = if v.is_null() {
            Some(None)
        } else if let Some(s) = v.as_str() {
            let trimmed = s.trim();
            if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("none") || trimmed.eq_ignore_ascii_case("null") {
                Some(None)
            } else {
                WeaponKind::from_str_loose(trimmed).map(Some)
            }
        } else {
            None
        };
        if let Some(nw) = next_wp {
            if nw != cfg.weapon_choice {
                diffs.push(ConfigDiffEntry {
                    field: "weapon_choice".to_string(),
                    old: format!("{:?}", cfg.weapon_choice),
                    new: format!("{:?}", nw),
                });
                cfg.weapon_choice = nw;
            }
        }
    }

    if let Some(s) = lookup_ctx("active_directive").and_then(|v| v.as_str()) {
        let cleaned_dir = truncate_clean(s, 64);
        if !cleaned_dir.is_empty() && cleaned_dir != ctx.active_directive {
            diffs.push(ConfigDiffEntry {
                field: "active_directive".to_string(),
                old: ctx.active_directive.clone(),
                new: cleaned_dir.clone(),
            });
            ctx.active_directive = cleaned_dir;
        }
    }
    if let Some(v) = lookup_ctx("focus_enemy") {
        let next_enemy = if v.is_null() {
            Some(None)
        } else if let Some(s) = v.as_str() {
            let cleaned_e = truncate_clean(s, 24).to_ascii_uppercase();
            if cleaned_e.is_empty() || cleaned_e == "NONE" || cleaned_e == "NULL" {
                Some(None)
            } else {
                Some(Some(cleaned_e))
            }
        } else {
            None
        };
        if let Some(ne) = next_enemy {
            if ne != ctx.focus_enemy {
                diffs.push(ConfigDiffEntry {
                    field: "focus_enemy".to_string(),
                    old: format!("{:?}", ctx.focus_enemy),
                    new: format!("{:?}", ne),
                });
                ctx.focus_enemy = ne;
            }
        }
    }
    if let Some(v) = lookup_ctx("avoid_zone") {
        let next_az = if v.is_null() {
            Some(None)
        } else if let Some(s) = v.as_str() {
            let trimmed = s.trim();
            if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("none") || trimmed.eq_ignore_ascii_case("null") {
                Some(None)
            } else {
                ZoneId::from_str_loose(trimmed).map(Some)
            }
        } else {
            None
        };
        if let Some(na) = next_az {
            if na != ctx.avoid_zone {
                diffs.push(ConfigDiffEntry {
                    field: "avoid_zone".to_string(),
                    old: format!("{:?}", ctx.avoid_zone),
                    new: format!("{:?}", na),
                });
                ctx.avoid_zone = na;
            }
        }
    }
    if let Some(s) = lookup_ctx("rationale").and_then(|v| v.as_str()) {
        let cleaned_r = truncate_clean(s, 200);
        if !cleaned_r.is_empty() {
            ctx.rationale = cleaned_r;
        }
    }

    cfg.clamp_in_place();
    Ok((cfg, ctx, diffs))
}

pub struct System1Core {
    rng: Rng,
    target_wp: usize,
    strafe_dir: f32,
    strafe_timer: f32,
    stuck_ticks: u32,
    last_pos: [f32; 2],
    burst_ticks: u32,
    jiggle_stop_ticks: u32,
}

impl System1Core {
    pub fn new(seed: u64, start_wp: usize) -> Self {
        Self {
            rng: Rng::new(seed),
            target_wp: start_wp,
            strafe_dir: 1.0,
            strafe_timer: 0.85,
            stuck_ticks: 0,
            last_pos: [0.0, 0.0],
            burst_ticks: 0,
            jiggle_stop_ticks: 0,
        }
    }

    pub fn decide(
        &mut self,
        sim: &Simulation,
        agent_id: usize,
        cfg: &S1HarnessConfig,
        ctx: &TacticalContext,
    ) -> AgentAction {
        let me = &sim.agents[agent_id];
        if !me.alive {
            self.burst_ticks = 0;
            self.jiggle_stop_ticks = 0;
            return AgentAction::default();
        }

        let mut act = AgentAction::default();
        let dt = sim.dt;
        self.strafe_timer -= dt;
        if self.strafe_timer <= 0.0 {
            self.strafe_dir = if self.rng.next_f32() < 0.5 { -1.0 } else { 1.0 };
            let lo = (cfg.strafe_cadence * 0.6).clamp(0.15, 2.0);
            let hi = (cfg.strafe_cadence * 1.4).clamp(lo + 0.05, 2.5);
            self.strafe_timer = self.rng.range_f32(lo, hi);
            if cfg.peek_style == PeekStyle::Jiggle {
                self.jiggle_stop_ticks = 2;
            }
        }
        if self.jiggle_stop_ticks > 0 {
            self.jiggle_stop_ticks -= 1;
        }

        let dx_move = me.pos.x - self.last_pos[0];
        let dz_move = me.pos.z - self.last_pos[1];
        if (dx_move * dx_move + dz_move * dz_move) < 0.002 {
            self.stuck_ticks += 1;
        } else {
            self.stuck_ticks = 0;
        }
        self.last_pos = [me.pos.x, me.pos.z];

        let mut visible_enemy: Option<(usize, f32)> = None;
        let mut best_priority = f32::INFINITY;
        for other in &sim.agents {
            if other.id == agent_id || !other.alive {
                continue;
            }
            if sim.can_see(agent_id, other.id) {
                let d = me.pos.dist(other.pos);
                let mut score = d;
                if let Some(ref focus) = ctx.focus_enemy {
                    if other.archetype.name.eq_ignore_ascii_case(focus) {
                        score *= 0.65;
                    }
                }
                if score < best_priority {
                    best_priority = score;
                    visible_enemy = Some((other.id, d));
                }
            }
        }

        if let Some(desired_wp) = cfg.weapon_choice {
            if desired_wp != me.weapon.kind && visible_enemy.is_none() {
                act.switch_weapon = Some(desired_wp.spec().name.to_string());
            }
        }

        let eff_hp = me.hp + me.armor * 0.4;
        let should_retreat = eff_hp <= cfg.retreat_hp;

        if me.weapon.ammo <= 2 && !me.weapon.is_reloading() {
            act.reload = true;
        }

        if sim.abilities_enabled {
            for slot in 0..2 {
                if me.ability_cooldowns[slot] <= 0.01 {
                    match me.archetype.abilities[slot] {
                        AbilityKind::Heal if me.hp < (cfg.retreat_hp + 40.0).min(85.0) => {
                            act.cast_ability = Some((slot + 1) as u8);
                        }
                        AbilityKind::Recon if self.rng.next_f32() < (0.014 + cfg.aggression * 0.014) => {
                            act.cast_ability = Some((slot + 1) as u8);
                        }
                        _ => {}
                    }
                }
            }
        }

        if let Some((tid, dist)) = visible_enemy {
            let tgt = &sim.agents[tid];
            let head_prob = if dist > cfg.burst_vs_tap_dist {
                (cfg.aim_head_bias + 0.1).min(0.98)
            } else {
                cfg.aim_head_bias
            };
            let aim_head = self.rng.next_f32() < head_prob;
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

            let jitter_base = (1.15 - cfg.preaim_sensitivity * 0.45).clamp(0.35, 1.15);
            let blind_jitter = if me.flash_blind_timer > 0.25 {
                18.0
            } else {
                jitter_base
            };
            let dyaw = wrap_angle(desired_yaw - me.yaw).to_degrees()
                + self.rng.range_f32(-blind_jitter, blind_jitter);
            let dpitch = (desired_pitch - me.pitch).to_degrees()
                + self.rng.range_f32(-blind_jitter * 0.5, blind_jitter * 0.5);

            let max_yaw = (22.0 * cfg.preaim_sensitivity).clamp(14.0, 34.0);
            let max_pitch = (13.0 * cfg.preaim_sensitivity).clamp(9.0, 20.0);
            act.yaw_delta = dyaw.clamp(-max_yaw, max_yaw);
            act.pitch_delta = dpitch.clamp(-max_pitch, max_pitch);

            if should_retreat {
                act.move_forward = -1.0;
                act.move_right = self.strafe_dir * 0.85;
                if sim.abilities_enabled && act.cast_ability.is_none() {
                    for slot in 0..2 {
                        if me.ability_cooldowns[slot] <= 0.01
                            && matches!(
                                me.archetype.abilities[slot],
                                AbilityKind::Dash | AbilityKind::Smoke | AbilityKind::Heal
                            )
                        {
                            act.cast_ability = Some((slot + 1) as u8);
                            break;
                        }
                    }
                }
                if dyaw.abs() < 6.0 && dpitch.abs() < 5.0 && !me.weapon.is_reloading() {
                    act.shoot = true;
                }
                return act;
            }

            let align_yaw = if dist > cfg.burst_vs_tap_dist { 4.8 } else { 6.8 };
            let align_pitch = if dist > cfg.burst_vs_tap_dist { 4.2 } else { 5.8 };
            let aligned =
                dyaw.abs() < align_yaw && dpitch.abs() < align_pitch && me.flash_blind_timer < 0.35;

            let is_tap_range = dist > cfg.burst_vs_tap_dist
                || matches!(me.weapon.kind, WeaponKind::Operator | WeaponKind::Sheriff);

            if aligned && !me.weapon.is_reloading() {
                let recoil_ready = if is_tap_range {
                    me.weapon.recoil_heat < 1.35
                } else {
                    me.weapon.recoil_heat < 3.6
                };

                match cfg.peek_style {
                    PeekStyle::Hold => {
                        act.crouch = me.weapon.kind != WeaponKind::Spectre;
                        act.move_forward = 0.0;
                        act.move_right = 0.0;
                        act.shoot = recoil_ready;
                    }
                    PeekStyle::Crouch => {
                        act.crouch = dist > 6.5 && me.weapon.kind != WeaponKind::Spectre;
                        act.move_forward = 0.0;
                        act.move_right = if is_tap_range { 0.0 } else { self.strafe_dir * 0.25 };
                        act.shoot = recoil_ready;
                    }
                    PeekStyle::Jiggle => {
                        if is_tap_range {
                            let counter_strafe_window = self.jiggle_stop_ticks > 0 || me.speed_xz() < 1.6;
                            if counter_strafe_window {
                                act.move_forward = 0.0;
                                act.move_right = 0.0;
                                act.crouch = dist > 18.0 && me.weapon.kind != WeaponKind::Spectre;
                                act.shoot = recoil_ready;
                            } else {
                                act.move_right = self.strafe_dir * 0.9;
                                act.move_forward = 0.0;
                                act.shoot = false;
                            }
                        } else {
                            act.move_right = self.strafe_dir * 0.65;
                            act.move_forward = range_adjust_forward(dist, cfg.preferred_range, cfg.aggression);
                            act.shoot = recoil_ready;
                        }
                    }
                    PeekStyle::Wide => {
                        act.move_right = self.strafe_dir * if is_tap_range { 0.35 } else { 0.95 };
                        act.move_forward = range_adjust_forward(dist, cfg.preferred_range, cfg.aggression);
                        act.crouch = dist > 16.0 && me.weapon.kind != WeaponKind::Spectre;
                        act.shoot = recoil_ready;
                    }
                }
                if act.shoot {
                    self.burst_ticks += 1;
                } else {
                    self.burst_ticks = 0;
                }
            } else {
                self.burst_ticks = 0;
                act.move_right = self.strafe_dir * 0.85;
                act.move_forward = range_adjust_forward(dist, cfg.preferred_range, cfg.aggression);
            }

            if sim.abilities_enabled && act.cast_ability.is_none() && dist > 6.0 && dist < 19.0 {
                let cast_prob = 0.03 + cfg.aggression * 0.05;
                for slot in 0..2 {
                    if me.ability_cooldowns[slot] <= 0.01 {
                        let k = me.archetype.abilities[slot];
                        if matches!(k, AbilityKind::Flash | AbilityKind::Smoke | AbilityKind::Dash)
                            && self.rng.next_f32() < cast_prob
                        {
                            act.cast_ability = Some((slot + 1) as u8);
                            break;
                        }
                    }
                }
            }
            return act;
        }

        self.burst_ticks = 0;
        let wps = &sim.map.waypoints;
        if self.target_wp >= wps.len() {
            self.target_wp = 0;
        }
        let cur_wp = &wps[self.target_wp];
        if me.pos.dist_xz(cur_wp.pos) < 2.2 || self.stuck_ticks > 14 {
            self.stuck_ticks = 0;
            if !cur_wp.neighbors.is_empty() {
                let mut best_neighbor = cur_wp.neighbors[self.rng.range_usize(cur_wp.neighbors.len())];
                let mut best_score = f32::NEG_INFINITY;

                let pref_center = cfg.zone_preference.and_then(|z| {
                    wps.iter().find(|w| w.zone == z).map(|w| w.pos)
                });

                for &n in &cur_wp.neighbors {
                    let nwp = &wps[n];
                    let mut score = self.rng.range_f32(0.0, 2.5);

                    if let Some(pref_z) = cfg.zone_preference {
                        if nwp.zone == pref_z {
                            score += 10.0 * (1.2 - cfg.aggression * 0.4);
                        } else if let Some(pc) = pref_center {
                            let d_pref = nwp.pos.dist_xz(pc);
                            score += (30.0 - d_pref).max(0.0) * 0.22;
                        }
                    }

                    if let Some(az) = ctx.avoid_zone {
                        if nwp.zone == az {
                            score -= 12.0;
                        }
                    }

                    for other in &sim.agents {
                        if other.id != agent_id
                            && other.alive
                            && sim.is_revealed_on_minimap(agent_id, other.id)
                        {
                            let d = nwp.pos.dist_xz(other.pos);
                            let focus_mult = if ctx
                                .focus_enemy
                                .as_deref()
                                .map(|f| other.archetype.name.eq_ignore_ascii_case(f))
                                .unwrap_or(false)
                            {
                                1.5
                            } else {
                                1.0
                            };
                            let hunt_weight = (cfg.aggression - 0.25) * 0.45 * focus_mult;
                            score += (35.0 - d).max(0.0) * hunt_weight;
                        }
                    }

                    if score > best_score {
                        best_score = score;
                        best_neighbor = n;
                    }
                }
                self.target_wp = best_neighbor;
            } else {
                self.target_wp = self.rng.range_usize(wps.len());
            }
        }

        let dest = wps[self.target_wp].pos;
        let to_dest = dest - me.pos;
        let mut desired_yaw = to_dest.x.atan2(to_dest.z);

        if cfg.preaim_sensitivity >= 0.9 {
            let mut closest_ping: Option<f32> = None;
            for other in &sim.agents {
                if other.id != agent_id
                    && other.alive
                    && sim.is_revealed_on_minimap(agent_id, other.id)
                {
                    let d = me.pos.dist_xz(other.pos);
                    if d < 18.0 && closest_ping.map(|bd| d < bd).unwrap_or(true) {
                        closest_ping = Some(d);
                        let to_e = other.pos - me.pos;
                        let e_yaw = to_e.x.atan2(to_e.z);
                        if wrap_angle(e_yaw - desired_yaw).abs() < 0.75 {
                            desired_yaw = e_yaw;
                        }
                    }
                }
            }
        }

        let dyaw = wrap_angle(desired_yaw - me.yaw).to_degrees();
        let nav_yaw_cap = (18.0 * cfg.preaim_sensitivity).clamp(12.0, 26.0);
        act.yaw_delta = dyaw.clamp(-nav_yaw_cap, nav_yaw_cap);
        act.pitch_delta = (-me.pitch.to_degrees()).clamp(-10.0, 10.0);
        act.move_forward = 1.0;

        let fwd = forward_xz_from_yaw(me.yaw);
        let ahead = me.pos + fwd * 1.1;
        if sim.map.collides_circle(ahead.x, ahead.z, me.pos.y, 0.45) {
            act.move_right = self.strafe_dir;
            act.yaw_delta = self.strafe_dir * 20.0;
            if self.stuck_ticks > 6 && me.grounded {
                act.jump = true;
            }
        }
        if cfg.peek_style == PeekStyle::Hold && self.stuck_ticks == 0 && me.grounded {
            act.walk = true;
        }

        if me.weapon.ammo < me.weapon.kind.spec().mag_size / 2 && !me.weapon.is_reloading() {
            act.reload = true;
        }

        act
    }
}

pub struct TwoBrainController {
    agent_id: usize,
    s1: System1Core,
    shared: Arc<SharedTwoBrainState>,
    local_version: u64,
    local_snapshot: HarnessSnapshot,
    tx: Option<SyncSender<S2TriggerPayload>>,
    worker: Option<JoinHandle<()>>,
    include_vision: bool,
    interval_secs: f32,
    min_cooldown_secs: f32,
    memory_window: usize,
    memory_buf: VecDeque<FrameMemoryEntry>,
    last_memory_sample_time: f32,
    last_trigger_sim_time: f32,
    last_known_deaths: u32,
    last_known_kills: u32,
    death_streak: u32,
    kill_streak: u32,
    last_kill_sim_time: f32,
    dist_sum: f32,
    dist_samples: u32,
    close_fights: u32,
    mid_fights: u32,
    long_fights: u32,
}

impl TwoBrainController {
    pub fn new(
        agent_id: usize,
        seed: u64,
        start_wp: usize,
        initial_config: S1HarnessConfig,
        settings: S2Settings,
    ) -> Self {
        let (enabled, model_label, include_vision) = match &settings.backend {
            S2Backend::Disabled => (false, "static-s1".to_string(), false),
            S2Backend::Http {
                model,
                include_vision,
                ..
            } => (true, model.clone(), *include_vision),
            S2Backend::Mock { .. } => (true, "mock-s2".to_string(), false),
        };

        let memory_window = settings.memory_window.clamp(1, 32);
        let shared = Arc::new(SharedTwoBrainState::new(
            enabled,
            model_label,
            memory_window,
            initial_config,
        ));
        let local_snapshot = shared
            .harness
            .read()
            .map(|g| g.clone())
            .unwrap_or_default();

        let (tx, worker) = if enabled {
            let (sender, receiver) = mpsc::sync_channel::<S2TriggerPayload>(1);
            let shared_bg = Arc::clone(&shared);
            let backend = settings.backend.clone();
            let log_path = settings.log_path.clone();
            let verbose = settings.verbose;
            let handle = thread::spawn(move || {
                s2_worker_loop(receiver, shared_bg, backend, log_path, verbose);
            });
            (Some(sender), Some(handle))
        } else {
            (None, None)
        };

        Self {
            agent_id,
            s1: System1Core::new(seed, start_wp),
            shared,
            local_version: 0,
            local_snapshot,
            tx,
            worker,
            include_vision,
            interval_secs: settings.interval_secs.max(1.0),
            min_cooldown_secs: settings.min_cooldown_secs.max(0.5),
            memory_window,
            memory_buf: VecDeque::with_capacity(memory_window + 1),
            last_memory_sample_time: -10.0,
            last_trigger_sim_time: -100.0,
            last_known_deaths: 0,
            last_known_kills: 0,
            death_streak: 0,
            kill_streak: 0,
            last_kill_sim_time: 0.0,
            dist_sum: 0.0,
            dist_samples: 0,
            close_fights: 0,
            mid_fights: 0,
            long_fights: 0,
        }
    }

    pub fn shared_state(&self) -> Arc<SharedTwoBrainState> {
        Arc::clone(&self.shared)
    }

    fn sync_local_harness_nonblocking(&mut self) {
        let ver = self.shared.version.load(Ordering::Acquire);
        if ver != self.local_version {
            if let Ok(guard) = self.shared.harness.try_read() {
                self.local_snapshot = guard.clone();
                self.local_version = guard.version;
            }
        }
    }

    fn update_telemetry_and_maybe_trigger(
        &mut self,
        sim: &Simulation,
        agent_id: usize,
        obs: Option<&ObservationFrame<'_>>,
    ) {
        let me = &sim.agents[agent_id];
        let mut vis_count = 0u32;
        let mut nearest_vis: Option<f32> = None;
        for other in &sim.agents {
            if other.id != agent_id && other.alive && sim.can_see(agent_id, other.id) {
                let d = me.pos.dist(other.pos);
                vis_count += 1;
                nearest_vis = Some(nearest_vis.map(|b| b.min(d)).unwrap_or(d));
                if vis_count == 1 {
                    self.dist_sum += d;
                    self.dist_samples += 1;
                    if d < 9.0 {
                        self.close_fights += 1;
                    } else if d < 18.0 {
                        self.mid_fights += 1;
                    } else {
                        self.long_fights += 1;
                    }
                }
            }
        }

        if sim.time - self.last_memory_sample_time >= 1.5
            || me.stats.deaths > self.last_known_deaths
            || me.stats.kills > self.last_known_kills
        {
            self.last_memory_sample_time = sim.time;
            if self.memory_buf.len() >= self.memory_window {
                self.memory_buf.pop_front();
            }
            self.memory_buf.push_back(FrameMemoryEntry {
                t: (sim.time * 10.0).round() / 10.0,
                zone: sim.map.zone_at(me.pos),
                hp: me.hp.round(),
                weapon: me.weapon.kind,
                speed: (me.speed_xz() * 10.0).round() / 10.0,
                airborne: !me.grounded,
                visible_enemies: vis_count,
                nearest_enemy_m: nearest_vis.map(|d| (d * 10.0).round() / 10.0),
                kills: me.stats.kills,
                deaths: me.stats.deaths,
                damage: me.stats.damage_dealt.round(),
            });
        }

        let mut trigger_reason: Option<&'static str> = None;

        if me.stats.deaths > self.last_known_deaths {
            self.last_known_deaths = me.stats.deaths;
            self.death_streak += 1;
            self.kill_streak = 0;
            trigger_reason = Some(if self.death_streak >= 2 {
                "death_streak"
            } else {
                "death"
            });
        }

        if me.stats.kills > self.last_known_kills {
            self.last_known_kills = me.stats.kills;
            self.kill_streak += 1;
            self.death_streak = 0;
            self.last_kill_sim_time = sim.time;
            if self.kill_streak >= 3 && trigger_reason.is_none() {
                trigger_reason = Some("kill_streak");
            }
        }

        let since_last = sim.time - self.last_trigger_sim_time;
        if trigger_reason.is_none()
            && sim.time >= 4.0
            && since_last >= self.interval_secs
        {
            trigger_reason = Some(if sim.time - self.last_kill_sim_time >= 16.0 {
                "drought"
            } else {
                "periodic"
            });
        }

        let Some(reason) = trigger_reason else {
            return;
        };
        if since_last < self.min_cooldown_secs {
            return;
        }
        let Some(ref tx) = self.tx else {
            return;
        };

        let recent_deaths: Vec<DeathSummary> = sim
            .killfeed
            .iter()
            .rev()
            .filter(|k| k.victim_id == agent_id)
            .take(4)
            .map(|k| DeathSummary {
                time: (k.time * 10.0).round() / 10.0,
                killer: k.killer_name.clone(),
                weapon: k.weapon,
                headshot: k.headshot,
                zone: k.zone,
            })
            .collect();

        let recent_kills: Vec<KillSummary> = sim
            .killfeed
            .iter()
            .rev()
            .filter(|k| k.killer_id == agent_id)
            .take(4)
            .map(|k| KillSummary {
                time: (k.time * 10.0).round() / 10.0,
                victim: k.victim_name.clone(),
                weapon: k.weapon,
                headshot: k.headshot,
                zone: k.zone,
            })
            .collect();

        let opponents: Vec<OpponentTendency> = sim
            .agents
            .iter()
            .filter(|a| a.id != agent_id)
            .map(|a| OpponentTendency {
                name: a.archetype.name.to_string(),
                kills: a.stats.kills,
                deaths: a.stats.deaths,
                weapon: a.weapon.kind,
                zone: sim.map.zone_at(a.pos),
            })
            .collect();

        let avg_dist = if self.dist_samples > 0 {
            self.dist_sum / self.dist_samples as f32
        } else {
            13.0
        };

        let pov_jpeg = if self.include_vision {
            obs.map(|f| f.jpeg_bytes.to_vec())
        } else {
            None
        };

        let payload = S2TriggerPayload {
            tick: sim.tick,
            sim_time: sim.time,
            remaining_time: sim.remaining_time(),
            trigger: reason.to_string(),
            agent_name: me.archetype.name.to_string(),
            role: me.archetype.role.to_string(),
            current_weapon: me.weapon.kind,
            current_zone: sim.map.zone_at(me.pos),
            hp: me.hp,
            armor: me.armor,
            kills: me.stats.kills,
            deaths: me.stats.deaths,
            headshots: me.stats.headshots,
            shots_fired: me.stats.shots_fired,
            hits: me.stats.hits,
            damage_dealt: me.stats.damage_dealt,
            avg_engagement_dist: avg_dist,
            close_fights: self.close_fights,
            mid_fights: self.mid_fights,
            long_fights: self.long_fights,
            recent_deaths,
            recent_kills,
            opponents,
            current_config: self.local_snapshot.config.clone(),
            current_context: self.local_snapshot.context.clone(),
            memory_window: self.memory_window,
            memory_frames: self.memory_buf.iter().cloned().collect(),
            pov_jpeg,
        };

        match tx.try_send(payload) {
            Ok(()) => {
                self.last_trigger_sim_time = sim.time;
                if let Ok(mut st) = self.shared.stats.try_lock() {
                    st.triggers_sent += 1;
                }
            }
            Err(TrySendError::Full(_)) => {
                if let Ok(mut st) = self.shared.stats.try_lock() {
                    st.triggers_dropped_busy += 1;
                }
            }
            Err(TrySendError::Disconnected(_)) => {}
        }
    }
}

impl Drop for TwoBrainController {
    fn drop(&mut self) {
        self.tx.take();
        if let Some(handle) = self.worker.take() {
            let _ = handle.join();
        }
    }
}

impl AgentController for TwoBrainController {
    fn needs_vision_frame(&self) -> bool {
        self.include_vision
    }

    fn backend_label(&self) -> String {
        let model = self
            .shared
            .stats
            .lock()
            .map(|s| {
                if s.enabled {
                    format!("two-brain:{}", s.model)
                } else {
                    "static-s1".to_string()
                }
            })
            .unwrap_or_else(|_| "two-brain".to_string());
        model
    }

    fn decide(
        &mut self,
        sim: &Simulation,
        agent_id: usize,
        obs: Option<&ObservationFrame<'_>>,
    ) -> AgentAction {
        self.sync_local_harness_nonblocking();
        self.update_telemetry_and_maybe_trigger(sim, agent_id, obs);
        self.s1.decide(
            sim,
            agent_id,
            &self.local_snapshot.config,
            &self.local_snapshot.context,
        )
    }

    fn two_brain_view(&self) -> Option<TwoBrainView> {
        Some(self.shared.snapshot_view(self.agent_id))
    }

    fn telemetry(&self) -> ControllerTelemetry {
        let st = self
            .shared
            .stats
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default();
        ControllerTelemetry {
            model_label: pretty_model_name(&st.model),
            model_id: st.model,
            prompt_tokens: st.prompt_tokens,
            completion_tokens: st.completion_tokens,
            total_tokens: st.total_tokens,
            cost_usd: st.cost_usd,
            avg_latency_ms: st.avg_latency_ms,
        }
    }

    fn finish_controller(&mut self) {
        self.tx.take();
        if let Some(handle) = self.worker.take() {
            let _ = handle.join();
        }
        self.sync_local_harness_nonblocking();
    }
}

fn s2_worker_loop(
    rx: mpsc::Receiver<S2TriggerPayload>,
    shared: Arc<SharedTwoBrainState>,
    backend: S2Backend,
    log_path: Option<PathBuf>,
    verbose: bool,
) {
    let mut mock_idx = 0usize;
    while let Ok(payload) = rx.recv() {
        let start = Instant::now();
        let telemetry_summary = payload.compact_summary();
        let raw_res = match &backend {
            S2Backend::Disabled => continue,
            S2Backend::Mock {
                responses,
                delay_ms,
            } => {
                if *delay_ms > 0 {
                    thread::sleep(Duration::from_millis(*delay_ms));
                }
                if responses.is_empty() {
                    Err("mock backend has no responses".to_string())
                } else {
                    let resp = responses[mock_idx % responses.len()].clone();
                    mock_idx += 1;
                    Ok((resp, CompletionUsage::default()))
                }
            }
            S2Backend::Http {
                endpoint,
                model,
                kh_item,
                ..
            } => call_s2_http(endpoint, model, kh_item.as_deref(), &payload),
        };
        let latency_ms = start.elapsed().as_millis() as u64;

        let (cur_cfg, cur_ctx, cur_ver) = match shared.harness.read() {
            Ok(g) => (g.config.clone(), g.context.clone(), g.version),
            Err(_) => continue,
        };

        let event = match raw_res {
            Ok((text, usage)) => match parse_and_apply_s2_patch(&cur_cfg, &cur_ctx, &text) {
                Ok((new_cfg, new_ctx, diff)) => {
                    let new_ver = cur_ver + 1;
                    if let Ok(mut g) = shared.harness.write() {
                        g.config = new_cfg;
                        g.context = new_ctx.clone();
                        g.version = new_ver;
                        shared.version.store(new_ver, Ordering::Release);
                    }
                    if let Ok(mut st) = shared.stats.lock() {
                        st.calls += 1;
                        st.valid_reconfigs += 1;
                        st.total_latency_ms += latency_ms;
                        st.avg_latency_ms = st.total_latency_ms / st.calls as u64;
                        st.prompt_tokens += usage.prompt_tokens;
                        st.completion_tokens += usage.completion_tokens;
                        st.total_tokens += usage.total_tokens;
                        st.cost_usd += usage.cost_usd;
                    }
                    S2ReconfigEvent {
                        timestamp_sim_secs: payload.sim_time,
                        tick: payload.tick,
                        trigger: payload.trigger,
                        telemetry_summary,
                        latency_ms,
                        parsed_ok: true,
                        diff,
                        rationale: new_ctx.rationale,
                        error: None,
                        new_version: new_ver,
                    }
                }
                Err(e) => {
                    if let Ok(mut st) = shared.stats.lock() {
                        st.calls += 1;
                        st.failed_calls += 1;
                        st.total_latency_ms += latency_ms;
                        st.avg_latency_ms = st.total_latency_ms / st.calls as u64;
                    }
                    S2ReconfigEvent {
                        timestamp_sim_secs: payload.sim_time,
                        tick: payload.tick,
                        trigger: payload.trigger,
                        telemetry_summary,
                        latency_ms,
                        parsed_ok: false,
                        diff: Vec::new(),
                        rationale: String::new(),
                        error: Some(format!("patch parse error: {}", e)),
                        new_version: cur_ver,
                    }
                }
            },
            Err(e) => {
                if let Ok(mut st) = shared.stats.lock() {
                    st.calls += 1;
                    st.failed_calls += 1;
                    st.total_latency_ms += latency_ms;
                    st.avg_latency_ms = st.total_latency_ms / st.calls as u64;
                }
                S2ReconfigEvent {
                    timestamp_sim_secs: payload.sim_time,
                    tick: payload.tick,
                    trigger: payload.trigger,
                    telemetry_summary,
                    latency_ms,
                    parsed_ok: false,
                    diff: Vec::new(),
                    rationale: String::new(),
                    error: Some(e),
                    new_version: cur_ver,
                }
            }
        };

        if let Ok(mut rec) = shared.recent_decisions.lock() {
            rec.push(event.clone());
            if rec.len() > 16 {
                let drain = rec.len() - 16;
                rec.drain(0..drain);
            }
        }

        if let Some(ref path) = log_path {
            if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(path) {
                if let Ok(line) = serde_json::to_string(&event) {
                    let _ = writeln!(f, "{}", line);
                }
            }
        }

        if verbose {
            let diff_str: String = event
                .diff
                .iter()
                .map(|d| format!("{}:{}->{}", d.field, d.old, d.new))
                .collect::<Vec<_>>()
                .join(", ");
            if event.parsed_ok {
                println!(
                    "[S2 v{} t={:.1}s trig={} {}ms] {} | {} | {}",
                    event.new_version,
                    event.timestamp_sim_secs,
                    event.trigger,
                    event.latency_ms,
                    if diff_str.is_empty() { "no-op" } else { &diff_str },
                    event.rationale,
                    event.telemetry_summary
                );
            } else {
                println!(
                    "[S2 FAIL t={:.1}s trig={} {}ms] err={:?}",
                    event.timestamp_sim_secs, event.trigger, event.latency_ms, event.error
                );
            }
        }
    }
}

fn call_s2_http(
    endpoint: &str,
    model: &str,
    kh_item: Option<&str>,
    payload: &S2TriggerPayload,
) -> Result<(String, CompletionUsage), String> {
    let user_text = payload.build_user_prompt();
    let messages = if let Some(ref jpeg) = payload.pov_jpeg {
        let b64 = base64::engine::general_purpose::STANDARD.encode(jpeg);
        let data_url = format!("data:image/jpeg;base64,{}", b64);
        serde_json::json!([
            { "role": "system", "content": S2_SYSTEM_PROMPT },
            {
                "role": "user",
                "content": [
                    { "type": "text", "text": user_text },
                    { "type": "image_url", "image_url": { "url": data_url } }
                ]
            }
        ])
    } else {
        serde_json::json!([
            { "role": "system", "content": S2_SYSTEM_PROMPT },
            { "role": "user", "content": user_text }
        ])
    };

    let body = serde_json::json!({
        "model": model,
        "temperature": 0.2,
        "max_tokens": 320,
        "reasoning": { "enabled": false },
        "messages": messages
    });
    let body_str = body.to_string();

    let raw_http = if let Some(item) = kh_item {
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
                "val-arena two-brain system2 strategy update",
                "-d",
                &body_str,
            ])
            .output()
            .map_err(|e| format!("failed to execute kh: {}", e))?;
        let stdout = String::from_utf8_lossy(&output.stdout).to_string();
        let stderr = String::from_utf8_lossy(&output.stderr).to_string();
        if output.status.success() {
            stdout
        } else {
            return Err(format!(
                "kh http exit {:?}: {} {}",
                output.status.code(),
                stdout,
                stderr
            ));
        }
    } else {
        let mut child = Command::new("curl")
            .args([
                "-sS",
                "--max-time",
                "20",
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
            .map_err(|e| format!("curl spawn failed: {}", e))?;
        if let Some(mut stdin) = child.stdin.take() {
            let _ = stdin.write_all(body_str.as_bytes());
        }
        let out = child.wait_with_output().map_err(|e| e.to_string())?;
        if out.status.success() {
            String::from_utf8_lossy(&out.stdout).to_string()
        } else {
            return Err(String::from_utf8_lossy(&out.stderr).to_string());
        }
    };

    let usage = extract_chat_completion_usage(&raw_http);
    let text = extract_chat_completion_text(&raw_http)?;
    Ok((text, usage))
}

fn range_adjust_forward(dist: f32, preferred_range: f32, aggression: f32) -> f32 {
    if dist > preferred_range + 3.0 {
        (0.25 + aggression * 0.75).clamp(0.0, 1.0)
    } else if dist < preferred_range - 3.5 {
        (-0.55 + aggression * 0.3).clamp(-0.8, 0.0)
    } else {
        0.0
    }
}

fn clamp_finite(val: f32, min: f32, max: f32, fallback: f32) -> f32 {
    if val.is_finite() {
        val.clamp(min, max)
    } else {
        fallback
    }
}

fn value_to_f32(v: &Value) -> Option<f32> {
    if let Some(f) = v.as_f64() {
        let f32v = f as f32;
        if f32v.is_finite() {
            return Some(f32v);
        }
    } else if let Some(s) = v.as_str() {
        if let Ok(f) = s.trim().parse::<f32>() {
            if f.is_finite() {
                return Some(f);
            }
        }
    }
    None
}

fn truncate_clean(s: &str, max_chars: usize) -> String {
    s.trim()
        .replace('\n', " ")
        .replace('\r', " ")
        .chars()
        .take(max_chars)
        .collect()
}
