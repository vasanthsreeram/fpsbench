use crate::decision::{DecisionTelemetry, Intent};
use crate::map::{MaterialKind, ZoneId};
use crate::sim::{KillEvent, Simulation};
use crate::weapon::WeaponKind;
use serde::Serialize;
use std::fs::File;
use std::io::BufWriter;
use std::path::Path;

#[derive(Clone, Serialize)]
struct ReplayBox {
    min: [f32; 3],
    max: [f32; 3],
    color: [u8; 3],
    material: &'static str,
}

#[derive(Clone, Serialize)]
struct ReplayMap {
    name: &'static str,
    width: f32,
    depth: f32,
    boxes: Vec<ReplayBox>,
}

#[derive(Clone, Serialize)]
struct ReplayOperator {
    id: usize,
    name: &'static str,
    role: &'static str,
    model: String,
    color: [u8; 3],
    accent: [u8; 3],
    portrait: &'static str,
    default_weapon: &'static str,
}

#[derive(Clone, Serialize)]
struct ReplayAgentFrame {
    id: usize,
    pos: [f32; 3],
    yaw: f32,
    pitch: f32,
    hp: f32,
    armor: f32,
    alive: bool,
    crouching: bool,
    weapon: &'static str,
    ammo: u16,
    reloading: bool,
    intent: &'static str,
    latency_us: u64,
    target_id: Option<usize>,
    kills: u32,
    deaths: u32,
}

#[derive(Clone, Serialize)]
struct ReplayFrame {
    tick: u64,
    time: f32,
    agents: Vec<ReplayAgentFrame>,
}

#[derive(Clone, Serialize)]
struct ReplayShot {
    tick: u64,
    time: f32,
    shooter_id: usize,
    start: [f32; 3],
    end: [f32; 3],
    color: [u8; 3],
    weapon: &'static str,
}

#[derive(Clone, Serialize)]
struct ReplayKill {
    tick: u64,
    time: f32,
    killer_id: usize,
    killer_name: &'static str,
    victim_id: usize,
    victim_name: &'static str,
    weapon: &'static str,
    headshot: bool,
    zone: &'static str,
    latency_us: u64,
}

#[derive(Clone, Serialize)]
struct ReplayAgentAnalytics {
    id: usize,
    name: &'static str,
    role: &'static str,
    model: String,
    kills: u32,
    deaths: u32,
    kd: f32,
    headshots: u32,
    hs_pct: f32,
    shots_fired: u32,
    hits: u32,
    accuracy_pct: f32,
    damage_dealt: f32,
    mean_latency_ms: f32,
    p50_latency_ms: f32,
    p95_latency_ms: f32,
    intent_counts: std::collections::BTreeMap<&'static str, u64>,
}

#[derive(Clone, Serialize)]
struct ReplayFile {
    version: u32,
    title: &'static str,
    tick_rate: u32,
    duration: f32,
    seed: u64,
    map: ReplayMap,
    operators: Vec<ReplayOperator>,
    frames: Vec<ReplayFrame>,
    shots: Vec<ReplayShot>,
    kills: Vec<ReplayKill>,
    analytics: Vec<ReplayAgentAnalytics>,
}

struct OperatorMeta {
    name: &'static str,
    role: &'static str,
    color: [u8; 3],
    accent: [u8; 3],
    portrait: &'static str,
}

const OPERATORS: [OperatorMeta; 5] = [
    OperatorMeta {
        name: "STRIKER",
        role: "ASSAULT",
        color: [48, 128, 255],
        accent: [224, 240, 255],
        portrait: "/assets/characters/striker.jpg",
    },
    OperatorMeta {
        name: "WARDEN",
        role: "BREACHER",
        color: [245, 158, 11],
        accent: [255, 243, 214],
        portrait: "/assets/characters/warden.jpg",
    },
    OperatorMeta {
        name: "OPTIC",
        role: "MARKSMAN",
        color: [34, 197, 94],
        accent: [220, 252, 231],
        portrait: "/assets/characters/optic.jpg",
    },
    OperatorMeta {
        name: "SPARK",
        role: "TECH",
        color: [239, 68, 68],
        accent: [254, 226, 226],
        portrait: "/assets/characters/spark.jpg",
    },
    OperatorMeta {
        name: "GHOST",
        role: "FLANKER",
        color: [168, 85, 247],
        accent: [243, 232, 255],
        portrait: "/assets/characters/ghost.jpg",
    },
];

pub fn generic_weapon_name(w: WeaponKind) -> &'static str {
    match w {
        WeaponKind::Vandal => "RIFLE",
        WeaponKind::Phantom => "CARBINE",
        WeaponKind::Operator => "SNIPER",
        WeaponKind::Sheriff => "PISTOL",
        WeaponKind::Spectre => "SMG",
        WeaponKind::Knife => "KNIFE",
    }
}

fn generic_zone_name(z: ZoneId) -> &'static str {
    match z {
        ZoneId::ASite => "SECTOR A",
        ZoneId::ALong => "A CORRIDOR",
        ZoneId::AShort => "A SHORT",
        ZoneId::ALink => "A LINK",
        ZoneId::BSite => "SECTOR B",
        ZoneId::Mid => "CENTER",
        ZoneId::CLink => "C LINK",
        ZoneId::Garage => "BAY",
        ZoneId::CSite => "SECTOR C",
        ZoneId::CLong => "C CORRIDOR",
        ZoneId::DefenderSpawn => "NORTH SPAWN",
        ZoneId::AttackerSpawn => "SOUTH SPAWN",
    }
}

fn material_name(m: MaterialKind) -> &'static str {
    match m {
        MaterialKind::Wall => "wall",
        MaterialKind::Crate => "crate",
        MaterialKind::Radianite => "energy_crate",
        MaterialKind::AccentTrim => "trim",
        MaterialKind::Platform => "platform",
    }
}

fn operator_meta(id: usize) -> &'static OperatorMeta {
    &OPERATORS[id % OPERATORS.len()]
}

pub struct ReplayRecorder {
    tick_rate: u32,
    seed: u64,
    map: ReplayMap,
    operators: Vec<ReplayOperator>,
    frames: Vec<ReplayFrame>,
    shots: Vec<ReplayShot>,
    kills: Vec<ReplayKill>,
    latencies_us: Vec<Vec<u64>>,
    intent_counts: Vec<std::collections::BTreeMap<&'static str, u64>>,
    prev_tracer_count: usize,
}

impl ReplayRecorder {
    pub fn new(sim: &Simulation, models: &[String], tick_rate: u32, seed: u64) -> Self {
        let boxes = sim
            .map
            .boxes
            .iter()
            .map(|b| ReplayBox {
                min: [b.min.x, b.min.y, b.min.z],
                max: [b.max.x, b.max.y, b.max.z],
                color: b.color,
                material: material_name(b.material),
            })
            .collect();

        let map = ReplayMap {
            name: "TACTICAL ARENA",
            width: sim.map.width,
            depth: sim.map.depth,
            boxes,
        };

        let n = sim.agents.len();
        let operators = (0..n)
            .map(|i| {
                let meta = operator_meta(i);
                ReplayOperator {
                    id: i,
                    name: meta.name,
                    role: meta.role,
                    model: models.get(i).cloned().unwrap_or_else(|| "AI".to_string()),
                    color: meta.color,
                    accent: meta.accent,
                    portrait: meta.portrait,
                    default_weapon: generic_weapon_name(sim.agents[i].weapon.kind),
                }
            })
            .collect();

        Self {
            tick_rate,
            seed,
            map,
            operators,
            frames: Vec::with_capacity(2048),
            shots: Vec::with_capacity(512),
            kills: Vec::with_capacity(128),
            latencies_us: vec![Vec::new(); n],
            intent_counts: vec![std::collections::BTreeMap::new(); n],
            prev_tracer_count: 0,
        }
    }

    pub fn record_tick(
        &mut self,
        sim: &Simulation,
        telemetry: &[Option<DecisionTelemetry>],
        new_kills: &[KillEvent],
    ) {
        let mut agents = Vec::with_capacity(sim.agents.len());
        for (i, a) in sim.agents.iter().enumerate() {
            let (intent_label, latency_us, target_id) = match telemetry.get(i).and_then(|t| t.as_ref()) {
                Some(t) => (t.intent.label(), t.latency_us, t.target_id),
                None => (if a.alive { Intent::Hold.label() } else { Intent::Dead.label() }, 0, None),
            };
            self.latencies_us[i].push(latency_us);
            *self.intent_counts[i].entry(intent_label).or_insert(0) += 1;

            agents.push(ReplayAgentFrame {
                id: i,
                pos: [
                    (a.pos.x * 100.0).round() / 100.0,
                    (a.pos.y * 100.0).round() / 100.0,
                    (a.pos.z * 100.0).round() / 100.0,
                ],
                yaw: (a.yaw * 1000.0).round() / 1000.0,
                pitch: (a.pitch * 1000.0).round() / 1000.0,
                hp: a.hp.round(),
                armor: a.armor.round(),
                alive: a.alive,
                crouching: a.crouching,
                weapon: generic_weapon_name(a.weapon.kind),
                ammo: a.weapon.ammo,
                reloading: a.weapon.reload_timer > 0.0,
                intent: intent_label,
                latency_us,
                target_id,
                kills: a.stats.kills,
                deaths: a.stats.deaths,
            });
        }

        self.frames.push(ReplayFrame {
            tick: sim.tick,
            time: (sim.time * 1000.0).round() / 1000.0,
            agents,
        });

        let fresh_tracers = if sim.tracers.len() > self.prev_tracer_count {
            &sim.tracers[self.prev_tracer_count..]
        } else {
            &[]
        };
        for tr in fresh_tracers {
            let mut best_shooter = 0usize;
            let mut best_dist = f32::MAX;
            for (idx, a) in sim.agents.iter().enumerate() {
                let d = (a.pos.x - tr.start.x).powi(2) + (a.pos.z - tr.start.z).powi(2);
                if d < best_dist {
                    best_dist = d;
                    best_shooter = idx;
                }
            }
            self.shots.push(ReplayShot {
                tick: sim.tick,
                time: (sim.time * 1000.0).round() / 1000.0,
                shooter_id: best_shooter,
                start: [
                    (tr.start.x * 100.0).round() / 100.0,
                    (tr.start.y * 100.0).round() / 100.0,
                    (tr.start.z * 100.0).round() / 100.0,
                ],
                end: [
                    (tr.end.x * 100.0).round() / 100.0,
                    (tr.end.y * 100.0).round() / 100.0,
                    (tr.end.z * 100.0).round() / 100.0,
                ],
                color: tr.color,
                weapon: generic_weapon_name(sim.agents[best_shooter].weapon.kind),
            });
        }
        self.prev_tracer_count = sim.tracers.len();

        for k in new_kills {
            let lat = telemetry
                .get(k.killer_id)
                .and_then(|t| t.as_ref())
                .map(|t| t.latency_us)
                .unwrap_or(0);
            self.kills.push(ReplayKill {
                tick: k.tick,
                time: (k.time * 1000.0).round() / 1000.0,
                killer_id: k.killer_id,
                killer_name: operator_meta(k.killer_id).name,
                victim_id: k.victim_id,
                victim_name: operator_meta(k.victim_id).name,
                weapon: generic_weapon_name(k.weapon),
                headshot: k.headshot,
                zone: generic_zone_name(k.zone),
                latency_us: lat,
            });
        }
    }

    pub fn write(&self, sim: &Simulation, path: &Path) -> std::io::Result<()> {
        let mut analytics = Vec::with_capacity(sim.agents.len());
        for (i, a) in sim.agents.iter().enumerate() {
            let meta = operator_meta(i);
            let mut lats = self.latencies_us[i].clone();
            lats.sort_unstable();
            let mean_ms = if lats.is_empty() {
                0.0
            } else {
                (lats.iter().sum::<u64>() as f64 / lats.len() as f64 / 1000.0) as f32
            };
            let p50_ms = if lats.is_empty() {
                0.0
            } else {
                lats[lats.len() / 2] as f32 / 1000.0
            };
            let p95_ms = if lats.is_empty() {
                0.0
            } else {
                lats[(lats.len() * 95 / 100).min(lats.len() - 1)] as f32 / 1000.0
            };
            let kd = if a.stats.deaths == 0 {
                a.stats.kills as f32
            } else {
                a.stats.kills as f32 / a.stats.deaths as f32
            };
            let hs_pct = if a.stats.kills == 0 {
                0.0
            } else {
                a.stats.headshots as f32 * 100.0 / a.stats.kills as f32
            };
            let acc_pct = if a.stats.shots_fired == 0 {
                0.0
            } else {
                a.stats.hits as f32 * 100.0 / a.stats.shots_fired as f32
            };
            analytics.push(ReplayAgentAnalytics {
                id: i,
                name: meta.name,
                role: meta.role,
                model: self.operators[i].model.clone(),
                kills: a.stats.kills,
                deaths: a.stats.deaths,
                kd: (kd * 100.0).round() / 100.0,
                headshots: a.stats.headshots,
                hs_pct: (hs_pct * 10.0).round() / 10.0,
                shots_fired: a.stats.shots_fired,
                hits: a.stats.hits,
                accuracy_pct: (acc_pct * 10.0).round() / 10.0,
                damage_dealt: a.stats.damage_dealt.round(),
                mean_latency_ms: (mean_ms * 1000.0).round() / 1000.0,
                p50_latency_ms: (p50_ms * 1000.0).round() / 1000.0,
                p95_latency_ms: (p95_ms * 1000.0).round() / 1000.0,
                intent_counts: self.intent_counts[i].clone(),
            });
        }

        let file = ReplayFile {
            version: 1,
            title: "TACTICAL AI ARENA",
            tick_rate: self.tick_rate,
            duration: sim.time,
            seed: self.seed,
            map: self.map.clone(),
            operators: self.operators.clone(),
            frames: self.frames.clone(),
            shots: self.shots.clone(),
            kills: self.kills.clone(),
            analytics,
        };

        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let tmp = path.with_extension("json.tmp");
        {
            let f = File::create(&tmp)?;
            let writer = BufWriter::new(f);
            serde_json::to_writer(writer, &file)?;
        }
        std::fs::rename(&tmp, path)?;
        Ok(())
    }
}
