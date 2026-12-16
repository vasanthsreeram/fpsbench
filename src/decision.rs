use crate::controller::{AgentController, ObservationFrame};
use crate::sim::{AgentAction, Simulation};
use serde::Serialize;
use std::time::Instant;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub enum Intent {
    Engage,
    Track,
    Ability,
    Reload,
    Rotate,
    Hold,
    Dead,
}

impl Intent {
    pub fn label(self) -> &'static str {
        match self {
            Intent::Engage => "ENGAGE",
            Intent::Track => "TRACK",
            Intent::Ability => "ABILITY",
            Intent::Reload => "RELOAD",
            Intent::Rotate => "ROTATE",
            Intent::Hold => "HOLD",
            Intent::Dead => "DEAD",
        }
    }

    pub fn color(self) -> [u8; 3] {
        match self {
            Intent::Engage => [255, 75, 75],
            Intent::Track => [245, 158, 11],
            Intent::Ability => [168, 140, 255],
            Intent::Reload => [255, 200, 0],
            Intent::Rotate => [28, 176, 246],
            Intent::Hold => [148, 163, 184],
            Intent::Dead => [100, 116, 139],
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct DecisionTelemetry {
    pub tick: u64,
    pub time: f32,
    pub agent_id: usize,
    pub agent: String,
    pub model: String,
    pub intent: Intent,
    pub target_id: Option<usize>,
    pub target: Option<String>,
    pub latency_us: u64,
    pub hp: f32,
    pub armor: f32,
    pub kills: u32,
    pub deaths: u32,
    pub weapon: String,
    pub ammo: u16,
    pub action: AgentAction,
}

impl DecisionTelemetry {
    pub fn latency_label(&self) -> String {
        if self.latency_us >= 10_000 {
            format!("{}MS", self.latency_us / 1000)
        } else if self.latency_us >= 1000 {
            format!("{:.1}MS", self.latency_us as f32 / 1000.0)
        } else {
            format!("{}US", self.latency_us)
        }
    }
}

pub struct ModelAgent {
    pub agent_id: usize,
    pub model: String,
    pub controller: Box<dyn AgentController>,
    pub last: Option<DecisionTelemetry>,
    pub decisions: u64,
    pub total_latency_us: u64,
}

impl ModelAgent {
    pub fn new(agent_id: usize, controller: Box<dyn AgentController>) -> Self {
        let model = controller.backend_label();
        Self {
            agent_id,
            model,
            controller,
            last: None,
            decisions: 0,
            total_latency_us: 0,
        }
    }

    pub fn wants_frame(&self) -> bool {
        self.controller.needs_vision_frame()
    }

    pub fn step(&mut self, sim: &Simulation, obs: Option<&ObservationFrame<'_>>) -> AgentAction {
        let started = Instant::now();
        let action = self.controller.decide(sim, self.agent_id, obs);
        let latency_us = started.elapsed().as_micros() as u64;
        self.decisions += 1;
        self.total_latency_us += latency_us;
        self.last = Some(describe(sim, self.agent_id, &self.model, &action, latency_us));
        action
    }

    pub fn mean_latency_us(&self) -> u64 {
        if self.decisions == 0 {
            0
        } else {
            self.total_latency_us / self.decisions
        }
    }
}

pub fn nearest_visible_enemy(sim: &Simulation, agent_id: usize) -> Option<usize> {
    let me = &sim.agents[agent_id];
    sim.agents
        .iter()
        .filter(|o| o.id != agent_id && o.alive && sim.can_see(agent_id, o.id))
        .min_by(|a, b| {
            me.pos
                .dist(a.pos)
                .partial_cmp(&me.pos.dist(b.pos))
                .unwrap_or(std::cmp::Ordering::Equal)
        })
        .map(|o| o.id)
}

pub fn classify(sim: &Simulation, agent_id: usize, action: &AgentAction) -> (Intent, Option<usize>) {
    let me = &sim.agents[agent_id];
    if !me.alive {
        return (Intent::Dead, None);
    }
    let target = nearest_visible_enemy(sim, agent_id);
    let intent = if action.shoot && target.is_some() {
        Intent::Engage
    } else if action.cast_ability.is_some() {
        Intent::Ability
    } else if action.reload || me.weapon.is_reloading() {
        Intent::Reload
    } else if target.is_some() {
        Intent::Track
    } else if action.move_forward.abs() > 0.2 || action.move_right.abs() > 0.2 {
        Intent::Rotate
    } else {
        Intent::Hold
    };
    (intent, target)
}

fn describe(
    sim: &Simulation,
    agent_id: usize,
    model: &str,
    action: &AgentAction,
    latency_us: u64,
) -> DecisionTelemetry {
    let me = &sim.agents[agent_id];
    let (intent, target_id) = classify(sim, agent_id, action);
    DecisionTelemetry {
        tick: sim.tick,
        time: sim.time,
        agent_id,
        agent: me.archetype.name.to_string(),
        model: model.to_string(),
        intent,
        target_id,
        target: target_id.map(|t| sim.agents[t].archetype.name.to_string()),
        latency_us,
        hp: me.hp,
        armor: me.armor,
        kills: me.stats.kills,
        deaths: me.stats.deaths,
        weapon: me.weapon.kind.spec().name.to_string(),
        ammo: me.weapon.ammo,
        action: action.clone(),
    }
}
