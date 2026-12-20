use crate::math::{forward_xz_from_yaw, wrap_angle, Vec3};
use crate::sim::{AgentAction, Simulation};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::VecDeque;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Track {
    Enemy,
    LastSeen,
    Route,
    ScanLeft,
    ScanRight,
    Hold,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MoveMode {
    Advance,
    StrafeLeft,
    StrafeRight,
    Back,
    Hold,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Intent {
    pub track: Track,
    pub move_mode: MoveMode,
    pub engage: bool,
    pub reload: bool,
}

impl Intent {
    pub fn label(&self) -> String {
        format!(
            "{}/{}/{}",
            serde_json::to_value(self.track).ok().and_then(|v| v.as_str().map(str::to_string)).unwrap_or_default(),
            serde_json::to_value(self.move_mode).ok().and_then(|v| v.as_str().map(str::to_string)).unwrap_or_default(),
            if self.engage { "engage" } else { "hold_fire" }
        )
    }
}

fn parse_track(s: &str) -> Option<Track> {
    Some(match s.trim().to_ascii_lowercase().as_str() {
        "enemy" | "visible_enemy" | "lock" => Track::Enemy,
        "last_seen" | "last_known" | "chase" => Track::LastSeen,
        "route" | "hunt" | "minimap" | "patrol" => Track::Route,
        "scan_left" => Track::ScanLeft,
        "scan_right" | "scan" => Track::ScanRight,
        "hold" | "none" => Track::Hold,
        _ => return None,
    })
}

fn parse_move(s: &str) -> MoveMode {
    match s.trim().to_ascii_lowercase().as_str() {
        "strafe_left" | "left" => MoveMode::StrafeLeft,
        "strafe_right" | "right" => MoveMode::StrafeRight,
        "back" | "retreat" => MoveMode::Back,
        "hold" | "stop" => MoveMode::Hold,
        _ => MoveMode::Advance,
    }
}

fn truthy(v: Option<&Value>) -> bool {
    match v {
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0) >= 0.5,
        Some(Value::String(s)) => matches!(s.to_ascii_lowercase().as_str(), "true" | "yes" | "1"),
        _ => false,
    }
}

pub fn parse_intent(raw: &str) -> Option<Intent> {
    let start = raw.find('{')?;
    let end = raw.rfind('}')?;
    let val: Value = serde_json::from_str(&raw[start..=end]).ok()?;
    let obj = val.as_object()?;
    let track = parse_track(obj.get("track")?.as_str()?)?;
    let move_mode = obj.get("move").and_then(|v| v.as_str()).map(parse_move).unwrap_or(MoveMode::Advance);
    Some(Intent {
        track,
        move_mode,
        engage: truthy(obj.get("engage")),
        reload: truthy(obj.get("reload")),
    })
}

pub fn visible_enemy(sim: &Simulation, agent_id: usize) -> Option<usize> {
    let me = &sim.agents[agent_id];
    sim.agents
        .iter()
        .filter(|o| o.id != agent_id && o.alive && sim.can_see(agent_id, o.id))
        .min_by(|a, b| me.pos.dist(a.pos).partial_cmp(&me.pos.dist(b.pos)).unwrap_or(std::cmp::Ordering::Equal))
        .map(|o| o.id)
}

pub fn minimap_enemy(sim: &Simulation, agent_id: usize) -> Option<Vec3> {
    let me = &sim.agents[agent_id];
    sim.agents
        .iter()
        .filter(|o| o.id != agent_id && o.alive && sim.is_revealed_on_minimap(agent_id, o.id))
        .min_by(|a, b| me.pos.dist(a.pos).partial_cmp(&me.pos.dist(b.pos)).unwrap_or(std::cmp::Ordering::Equal))
        .map(|o| o.pos)
}

fn nearest_wp(sim: &Simulation, p: Vec3) -> usize {
    sim.map
        .waypoints
        .iter()
        .enumerate()
        .min_by(|(_, a), (_, b)| p.dist_xz(a.pos).partial_cmp(&p.dist_xz(b.pos)).unwrap_or(std::cmp::Ordering::Equal))
        .map(|(i, _)| i)
        .unwrap_or(0)
}

fn next_hop(sim: &Simulation, from: usize, to: usize) -> usize {
    if from == to {
        return to;
    }
    let wps = &sim.map.waypoints;
    let mut prev = vec![usize::MAX; wps.len()];
    prev[from] = from;
    let mut q = VecDeque::from([from]);
    while let Some(u) = q.pop_front() {
        if u == to {
            break;
        }
        for &n in &wps[u].neighbors {
            if prev[n] == usize::MAX {
                prev[n] = u;
                q.push_back(n);
            }
        }
    }
    if prev[to] == usize::MAX {
        return to;
    }
    let mut cur = to;
    while prev[cur] != from {
        cur = prev[cur];
    }
    cur
}

pub struct IntentExecutor {
    pub intent: Option<Intent>,
    hop_wp: Option<usize>,
    patrol_goal: usize,
    last_pos: Option<Vec3>,
    stuck_ticks: u32,
    strafe_dir: f32,
    strafe_timer: f32,
    pub turn_rate_deg_per_sec: f32,
    pub fire_cone_deg: f32,
}

impl Default for IntentExecutor {
    fn default() -> Self {
        Self {
            intent: None,
            hop_wp: None,
            patrol_goal: 0,
            last_pos: None,
            stuck_ticks: 0,
            strafe_dir: 1.0,
            strafe_timer: 0.8,
            turn_rate_deg_per_sec: 360.0,
            fire_cone_deg: 4.0,
        }
    }
}

impl IntentExecutor {
    pub fn set(&mut self, intent: Intent) {
        if self.intent.map(|i| i.track) != Some(intent.track) {
            self.hop_wp = None;
        }
        self.intent = Some(intent);
    }

    fn steer_to(&self, sim: &Simulation, agent_id: usize, target: Vec3, act: &mut AgentAction) -> f32 {
        let me = &sim.agents[agent_id];
        let to = target - me.eye_pos();
        let horiz = (to.x * to.x + to.z * to.z).sqrt().max(1e-4);
        let dyaw = wrap_angle(to.x.atan2(to.z) - me.yaw).to_degrees();
        let dpitch = ((to.y / horiz).atan() - me.pitch).to_degrees();
        let cap = self.turn_rate_deg_per_sec * sim.dt;
        act.yaw_delta = dyaw.clamp(-cap, cap);
        act.pitch_delta = dpitch.clamp(-cap * 0.6, cap * 0.6);
        dyaw.abs().max(dpitch.abs())
    }

    fn nav_point(&mut self, sim: &Simulation, agent_id: usize, goal: Vec3) -> Vec3 {
        let me = &sim.agents[agent_id];
        let wps = &sim.map.waypoints;
        if wps.is_empty() {
            return goal;
        }
        let goal_wp = nearest_wp(sim, goal);
        let here = nearest_wp(sim, me.pos);
        let need_new = match self.hop_wp {
            None => true,
            Some(h) => me.pos.dist_xz(wps[h].pos) < 2.0 || self.stuck_ticks as f32 * sim.dt > 0.8,
        };
        if need_new {
            if self.stuck_ticks as f32 * sim.dt > 0.8 {
                self.stuck_ticks = 0;
                self.strafe_dir = -self.strafe_dir;
            }
            self.hop_wp = Some(if me.pos.dist_xz(wps[here].pos) > 2.5 { here } else { next_hop(sim, here, goal_wp) });
        }
        if me.pos.dist_xz(goal) < 6.0 || here == goal_wp {
            return goal;
        }
        let p = wps[self.hop_wp.unwrap_or(goal_wp)].pos;
        Vec3::new(p.x, me.eye_pos().y, p.z)
    }

    pub fn step(&mut self, sim: &Simulation, agent_id: usize, last_seen: Option<(Vec3, f32)>) -> AgentAction {
        let mut act = AgentAction::default();
        let Some(intent) = self.intent else {
            return act;
        };
        let me = &sim.agents[agent_id];
        if !me.alive {
            self.last_pos = None;
            self.hop_wp = None;
            return act;
        }
        if let Some(prev) = self.last_pos {
            if prev.dist_xz(me.pos) < 0.02 {
                self.stuck_ticks += 1;
            } else {
                self.stuck_ticks = 0;
            }
        }
        self.last_pos = Some(me.pos);
        self.strafe_timer -= sim.dt;
        if self.strafe_timer <= 0.0 {
            self.strafe_dir = -self.strafe_dir;
            self.strafe_timer = 0.9;
        }

        let seen = visible_enemy(sim, agent_id);
        let mut track = intent.track;
        if track == Track::Enemy && seen.is_none() {
            track = if last_seen.map(|(_, t)| sim.time - t < 6.0).unwrap_or(false) { Track::LastSeen } else { Track::Route };
        }
        if track == Track::LastSeen {
            match last_seen {
                Some((p, t)) if sim.time - t < 10.0 && me.pos.dist_xz(p) > 1.5 => {}
                _ => track = Track::Route,
            }
        }

        let mut aim_err = 180.0;
        let mut walk_target: Option<Vec3> = None;
        match track {
            Track::Enemy => {
                let tid = seen.unwrap();
                aim_err = self.steer_to(sim, agent_id, sim.agents[tid].head_center(), &mut act);
            }
            Track::LastSeen => {
                let (p, _) = last_seen.unwrap();
                let wp = self.nav_point(sim, agent_id, p);
                self.steer_to(sim, agent_id, Vec3::new(wp.x, me.eye_pos().y, wp.z), &mut act);
                walk_target = Some(wp);
            }
            Track::Route => {
                let goal = match minimap_enemy(sim, agent_id) {
                    Some(p) => p,
                    None => {
                        let wps = &sim.map.waypoints;
                        if !wps.is_empty() && me.pos.dist_xz(wps[self.patrol_goal % wps.len()].pos) < 3.0 {
                            self.patrol_goal = (self.patrol_goal * 7 + 5 + agent_id) % wps.len();
                        }
                        wps.get(self.patrol_goal % wps.len().max(1)).map(|w| w.pos).unwrap_or(me.pos)
                    }
                };
                let wp = self.nav_point(sim, agent_id, goal);
                self.steer_to(sim, agent_id, Vec3::new(wp.x, me.eye_pos().y, wp.z), &mut act);
                walk_target = Some(wp);
            }
            Track::ScanLeft | Track::ScanRight => {
                let dir = if track == Track::ScanLeft { -1.0 } else { 1.0 };
                act.yaw_delta = dir * 180.0 * sim.dt;
                act.pitch_delta = (-me.pitch.to_degrees()).clamp(-5.0, 5.0);
            }
            Track::Hold => {}
        }

        let fwd = forward_xz_from_yaw(me.yaw);
        let right = Vec3::new(fwd.z, 0.0, -fwd.x);
        match intent.move_mode {
            MoveMode::Advance => {
                act.move_forward = 1.0;
                if track == Track::Enemy {
                    act.move_forward = 0.3;
                    act.move_right = self.strafe_dir * 0.6;
                }
                if let Some(t) = walk_target {
                    let to = t - me.pos;
                    let fwd_c = to.x * fwd.x + to.z * fwd.z;
                    let right_c = to.x * right.x + to.z * right.z;
                    let n = (fwd_c * fwd_c + right_c * right_c).sqrt().max(1e-4);
                    act.move_forward = fwd_c / n;
                    act.move_right = right_c / n;
                }
            }
            MoveMode::StrafeLeft => {
                act.move_right = -1.0;
            }
            MoveMode::StrafeRight => {
                act.move_right = 1.0;
            }
            MoveMode::Back => {
                act.move_forward = -1.0;
            }
            MoveMode::Hold => {}
        }
        let ahead = me.pos + fwd * 1.1;
        if act.move_forward > 0.3 && sim.map.collides_circle(ahead.x, ahead.z, me.pos.y, 0.45) {
            act.move_right = self.strafe_dir;
            if self.stuck_ticks as f32 * sim.dt > 0.3 && me.grounded {
                act.jump = true;
            }
        }

        let can_fire = !me.weapon.is_reloading() && me.weapon.ammo > 0;
        act.shoot = intent.engage && track == Track::Enemy && aim_err < self.fire_cone_deg && can_fire;
        act.reload = (intent.reload && seen.is_none() && !me.weapon.is_reloading())
            || (me.weapon.ammo == 0 && !me.weapon.is_reloading());
        act
    }
}
