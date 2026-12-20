use crate::agent::{AbilityKind, AgentState, ARCHETYPES};
use crate::map::{HavenMap, ZoneId};
use crate::math::{
    forward_from_angles, forward_xz_from_yaw, ray_aabb, ray_sphere, right_from_yaw, wrap_angle,
    Rng, Vec3,
};
use crate::weapon::{WeaponKind, WeaponState};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AgentAction {
    #[serde(default)]
    pub move_forward: f32,
    #[serde(default)]
    pub move_right: f32,
    #[serde(default)]
    pub yaw_delta: f32,
    #[serde(default)]
    pub pitch_delta: f32,
    #[serde(default)]
    pub shoot: bool,
    #[serde(default)]
    pub reload: bool,
    #[serde(default)]
    pub switch_weapon: Option<String>,
    #[serde(default)]
    pub cast_ability: Option<u8>,
    #[serde(default)]
    pub crouch: bool,
    #[serde(default)]
    pub walk: bool,
    #[serde(default)]
    pub jump: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KillEvent {
    pub tick: u64,
    pub time: f32,
    pub killer_id: usize,
    pub killer_name: String,
    pub victim_id: usize,
    pub victim_name: String,
    pub weapon: WeaponKind,
    pub headshot: bool,
    pub zone: ZoneId,
}

#[derive(Debug, Clone)]
pub struct Tracer {
    pub start: Vec3,
    pub end: Vec3,
    pub color: [u8; 3],
    pub ttl: f32,
}

#[derive(Debug, Clone)]
pub struct SmokeCloud {
    pub owner_id: usize,
    pub center: Vec3,
    pub radius: f32,
    pub color: [u8; 3],
    pub ttl: f32,
}

#[derive(Debug, Clone)]
pub struct ReconPulse {
    pub owner_id: usize,
    pub center: Vec3,
    pub max_radius: f32,
    pub age: f32,
    pub duration: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScoreboardRow {
    pub id: usize,
    pub name: String,
    pub role: String,
    pub model_label: String,
    pub model_id: String,
    pub primary_rgb: [u8; 3],
    pub kills: u32,
    pub deaths: u32,
    pub headshots: u32,
    pub shots_fired: u32,
    pub hits: u32,
    pub damage_dealt: f32,
    pub abilities_used: u32,
    pub prompt_tokens: u64,
    pub completion_tokens: u64,
    pub total_tokens: u64,
    pub cost_usd: f64,
    pub avg_latency_ms: u64,
    pub alive: bool,
    pub grounded: bool,
    pub pos: [f32; 3],
    pub yaw: f32,
    pub pitch: f32,
    pub hp: f32,
    pub armor: f32,
    pub weapon: WeaponKind,
    pub zone: ZoneId,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TickEventLog {
    pub tick: u64,
    pub time: f32,
    pub agents: Vec<AgentSnapshot>,
    pub new_kills: Vec<KillEvent>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentSnapshot {
    pub id: usize,
    pub name: String,
    pub alive: bool,
    pub pos: [f32; 3],
    pub yaw: f32,
    pub pitch: f32,
    pub hp: f32,
    pub armor: f32,
    pub weapon: WeaponKind,
    pub ammo: u16,
    pub zone: ZoneId,
    pub kills: u32,
    pub deaths: u32,
    pub headshots: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub enum DifficultyPreset {
    #[default]
    Standard,
    Accessible,
}

pub struct Simulation {
    pub map: HavenMap,
    pub agents: Vec<AgentState>,
    pub tracers: Vec<Tracer>,
    pub smokes: Vec<SmokeCloud>,
    pub recons: Vec<ReconPulse>,
    pub killfeed: Vec<KillEvent>,
    pub tick: u64,
    pub time: f32,
    pub duration: f32,
    pub dt: f32,
    pub abilities_enabled: bool,
    pub forced_weapon: Option<WeaponKind>,
    pub preset: DifficultyPreset,
    pub rng: Rng,
}

impl Simulation {
    pub fn new(num_agents: usize, duration: f32, tick_rate: u32, seed: u64) -> Self {
        let map = HavenMap::build();
        let mut rng = Rng::new(seed);
        let count = num_agents.clamp(2, 5);
        let mut used_spawns = Vec::new();
        let mut agents = Vec::with_capacity(count);

        for i in 0..count {
            let mut best_idx = rng.range_usize(map.spawns.len());
            for _ in 0..24 {
                let cand = rng.range_usize(map.spawns.len());
                if !used_spawns.contains(&cand) {
                    best_idx = cand;
                    break;
                }
            }
            used_spawns.push(best_idx);
            let sp = map.spawns[best_idx];
            agents.push(AgentState::new(i, ARCHETYPES[i % ARCHETYPES.len()], sp.pos, sp.yaw));
        }

        Self {
            map,
            agents,
            tracers: Vec::new(),
            smokes: Vec::new(),
            recons: Vec::new(),
            killfeed: Vec::new(),
            tick: 0,
            time: 0.0,
            duration,
            dt: 1.0 / (tick_rate.max(5) as f32),
            abilities_enabled: false,
            forced_weapon: None,
            preset: DifficultyPreset::Standard,
            rng,
        }
    }

    pub fn set_preset(&mut self, preset: DifficultyPreset) {
        self.preset = preset;
    }

    pub fn set_forced_weapon(&mut self, kind: WeaponKind) {
        self.forced_weapon = Some(kind);
        for a in &mut self.agents {
            a.weapon = WeaponState::new(kind);
        }
    }

    pub fn is_finished(&self) -> bool {
        self.time >= self.duration
    }

    pub fn remaining_time(&self) -> f32 {
        (self.duration - self.time).max(0.0)
    }

    pub fn is_blocked_by_smoke(&self, a: Vec3, b: Vec3) -> bool {
        let diff = b - a;
        let dist = diff.length();
        if dist < 1e-4 {
            return false;
        }
        let dir = diff * (1.0 / dist);
        for s in &self.smokes {
            if ray_sphere(a, dir, s.center, s.radius * 0.92, dist).is_some() {
                return true;
            }
        }
        false
    }

    pub fn can_see(&self, observer_id: usize, target_id: usize) -> bool {
        if observer_id == target_id {
            return false;
        }
        let obs = &self.agents[observer_id];
        let tgt = &self.agents[target_id];
        if !obs.alive || !tgt.alive {
            return false;
        }
        let a = obs.eye_pos();
        let b = tgt.head_center();
        if !self.map.has_line_of_sight(a, b) {
            return false;
        }
        !self.is_blocked_by_smoke(a, b)
    }

    pub fn is_revealed_on_minimap(&self, observer_id: usize, target_id: usize) -> bool {
        if observer_id == target_id {
            return false;
        }
        let tgt = &self.agents[target_id];
        if !tgt.alive {
            return false;
        }
        if self.can_see(observer_id, target_id) {
            return true;
        }
        if self.time - tgt.last_fired_time <= 1.6 {
            return true;
        }
        for r in &self.recons {
            if r.owner_id == observer_id {
                let rad = r.max_radius * (r.age / r.duration).clamp(0.1, 1.0);
                if tgt.pos.dist_xz(r.center) <= rad {
                    return true;
                }
            }
        }
        false
    }

    pub fn step(&mut self, actions: &[AgentAction]) -> TickEventLog {
        let dt = self.dt;
        self.tick += 1;
        self.time += dt;

        self.tracers.retain_mut(|t| {
            t.ttl -= dt;
            t.ttl > 0.0
        });
        self.smokes.retain_mut(|s| {
            s.ttl -= dt;
            s.ttl > 0.0
        });
        self.recons.retain_mut(|r| {
            r.age += dt;
            r.age < r.duration
        });

        let mut new_kills = Vec::new();
        let agent_count = self.agents.len();

        for i in 0..agent_count {
            let act = actions.get(i).cloned().unwrap_or_default();
            self.update_agent_timers(i, dt);

            if !self.agents[i].alive {
                self.agents[i].respawn_timer -= dt;
                if self.agents[i].respawn_timer <= 0.0 {
                    self.respawn_agent(i);
                }
                continue;
            }

            self.apply_agent_movement(i, &act, dt);
            self.apply_weapon_switch_and_reload(i, &act, dt);
            if self.abilities_enabled {
                if let Some(slot) = act.cast_ability {
                    self.cast_ability(i, slot);
                }
            }
            if act.shoot {
                if let Some(kill) = self.try_fire(i) {
                    new_kills.push(kill);
                }
            }
        }

        for k in &new_kills {
            self.killfeed.push(k.clone());
        }
        if self.killfeed.len() > 24 {
            let drain = self.killfeed.len() - 24;
            self.killfeed.drain(0..drain);
        }

        let snapshots = self
            .agents
            .iter()
            .map(|a| AgentSnapshot {
                id: a.id,
                name: a.archetype.name.to_string(),
                alive: a.alive,
                pos: [a.pos.x, a.pos.y, a.pos.z],
                yaw: a.yaw,
                pitch: a.pitch,
                hp: a.hp,
                armor: a.armor,
                weapon: a.weapon.kind,
                ammo: a.weapon.ammo,
                zone: self.map.zone_at(a.pos),
                kills: a.stats.kills,
                deaths: a.stats.deaths,
                headshots: a.stats.headshots,
            })
            .collect();

        TickEventLog {
            tick: self.tick,
            time: self.time,
            agents: snapshots,
            new_kills,
        }
    }

    fn update_agent_timers(&mut self, i: usize, dt: f32) {
        let a = &mut self.agents[i];
        for cd in &mut a.ability_cooldowns {
            *cd = (*cd - dt).max(0.0);
        }
        a.flash_blind_timer = (a.flash_blind_timer - dt).max(0.0);
        a.spawn_shield_timer = (a.spawn_shield_timer - dt).max(0.0);
        a.dash_timer = (a.dash_timer - dt).max(0.0);
        a.muzzle_flash_timer = (a.muzzle_flash_timer - dt).max(0.0);
        a.damage_vignette_timer = (a.damage_vignette_timer - dt).max(0.0);
        a.hitmarker_timer = (a.hitmarker_timer - dt).max(0.0);
        a.headshot_banner_timer = (a.headshot_banner_timer - dt).max(0.0);
        a.death_flash_timer = (a.death_flash_timer - dt).max(0.0);
        a.weapon.fire_cooldown = (a.weapon.fire_cooldown - dt).max(0.0);
        a.weapon.recoil_kick_visual = (a.weapon.recoil_kick_visual - dt * 6.0).max(0.0);

        let spec = a.weapon.kind.spec();
        a.weapon.recoil_heat = (a.weapon.recoil_heat - spec.recoil_recovery * dt).max(0.0);

        if a.heal_regen_timer > 0.0 && a.alive {
            a.heal_regen_timer = (a.heal_regen_timer - dt).max(0.0);
            a.hp = (a.hp + 18.0 * dt).min(100.0);
        }
    }

    fn apply_agent_movement(&mut self, i: usize, act: &AgentAction, dt: f32) {
        let a = &mut self.agents[i];
        let yaw_delta_rad = act.yaw_delta.clamp(-45.0, 45.0).to_radians();
        let pitch_delta_rad = act.pitch_delta.clamp(-30.0, 30.0).to_radians();
        a.yaw = wrap_angle(a.yaw + yaw_delta_rad);
        a.pitch = (a.pitch + pitch_delta_rad).clamp(-0.78, 0.78);
        if self.preset == DifficultyPreset::Accessible && act.pitch_delta.abs() < 0.01 {
            a.pitch *= (1.0 - dt * 2.5).max(0.0);
        }
        a.crouching = act.crouch && a.grounded;
        a.walking = act.walk && !a.crouching && a.grounded;

        let fwd = forward_xz_from_yaw(a.yaw);
        let right = right_from_yaw(a.yaw);
        let mut wish = fwd * act.move_forward.clamp(-1.0, 1.0) + right * act.move_right.clamp(-1.0, 1.0);
        let wlen = wish.length();
        if wlen > 1.0 {
            wish = wish * (1.0 / wlen);
        }

        let weapon_run = a.weapon.kind.spec().run_speed;
        let base_speed = if a.crouching {
            2.65
        } else if a.walking {
            3.0
        } else {
            weapon_run
        };

        let horiz_vel = Vec3::new(a.vel.x, 0.0, a.vel.z);
        let desired_horiz = if a.dash_timer > 0.0 {
            horiz_vel
        } else {
            wish * base_speed
        };
        let accel = if a.grounded { 14.0 } else { 2.8 };
        let next_horiz = horiz_vel.lerp(desired_horiz, (dt * accel).clamp(0.0, 1.0));

        let mut vy = a.vel.y;
        if act.jump && a.grounded {
            vy = 6.2;
            a.grounded = false;
            a.crouching = false;
        }
        if !a.grounded {
            vy -= 18.5 * dt;
        }

        a.vel = Vec3::new(next_horiz.x, vy, next_horiz.z);
        let delta_xz = Vec3::new(a.vel.x * dt, 0.0, a.vel.z * dt);
        let mut new_pos = self.map.move_and_slide(a.pos, delta_xz, 0.42);
        new_pos.y += a.vel.y * dt;

        let floor_y = self.map.ground_height_at(new_pos.x, new_pos.z, new_pos.y, 0.42);
        if new_pos.y <= floor_y {
            new_pos.y = floor_y;
            a.vel.y = 0.0;
            a.grounded = true;
        } else {
            a.grounded = false;
        }
        a.pos = new_pos;
    }

    fn apply_weapon_switch_and_reload(&mut self, i: usize, act: &AgentAction, dt: f32) {
        let a = &mut self.agents[i];
        if self.forced_weapon.is_none() {
            if let Some(ref wname) = act.switch_weapon {
                if let Some(kind) = WeaponKind::from_str_loose(wname) {
                    if kind != a.weapon.kind {
                        a.weapon = WeaponState::new(kind);
                        a.weapon.fire_cooldown = 0.25;
                    }
                }
            }
        }

        let spec = a.weapon.kind.spec();
        if a.weapon.reload_timer > 0.0 {
            a.weapon.reload_timer -= dt;
            if a.weapon.reload_timer <= 0.0 {
                a.weapon.reload_timer = 0.0;
                let need = spec.mag_size.saturating_sub(a.weapon.ammo);
                let take = need.min(a.weapon.reserve);
                a.weapon.ammo += take;
                a.weapon.reserve -= take;
                if a.weapon.reserve == 0 {
                    a.weapon.reserve = spec.reserve_max;
                }
            }
        } else if (act.reload || a.weapon.ammo == 0) && a.weapon.ammo < spec.mag_size {
            a.weapon.reload_timer = spec.reload_time;
        }
    }

    fn cast_ability(&mut self, i: usize, slot_1_based: u8) {
        let slot_idx = match slot_1_based {
            1 => 0,
            2 => 1,
            _ => return,
        };
        if self.agents[i].ability_cooldowns[slot_idx] > 0.0 {
            return;
        }
        let kind = self.agents[i].archetype.abilities[slot_idx];
        self.agents[i].ability_cooldowns[slot_idx] = kind.cooldown();
        self.agents[i].stats.abilities_used += 1;

        match kind {
            AbilityKind::Dash => {
                let yaw = self.agents[i].yaw;
                let dir = if self.agents[i].vel.length() > 1.0 {
                    Vec3::new(self.agents[i].vel.x, 0.0, self.agents[i].vel.z).normalized()
                } else {
                    forward_xz_from_yaw(yaw)
                };
                self.agents[i].vel = dir * 14.5;
                self.agents[i].dash_timer = 0.26;
            }
            AbilityKind::Heal => {
                self.agents[i].hp = (self.agents[i].hp + 25.0).min(100.0);
                self.agents[i].heal_regen_timer = 2.5;
            }
            AbilityKind::Smoke => {
                let eye = self.agents[i].eye_pos();
                let dir = forward_from_angles(self.agents[i].yaw, self.agents[i].pitch);
                let wall_t = self.map.raycast_walls(eye, dir, 13.0).unwrap_or(13.0);
                let dist = (wall_t - 1.2).clamp(2.5, 11.5);
                let mut center = eye + dir * dist;
                center.y = 1.65;
                let color = self.agents[i].archetype.primary_rgb;
                self.smokes.push(SmokeCloud {
                    owner_id: i,
                    center,
                    radius: 3.1,
                    color,
                    ttl: 7.5,
                });
            }
            AbilityKind::Recon => {
                let eye = self.agents[i].eye_pos();
                let dir = forward_from_angles(self.agents[i].yaw, self.agents[i].pitch);
                let wall_t = self.map.raycast_walls(eye, dir, 16.0).unwrap_or(16.0);
                let center = eye + dir * (wall_t - 0.8).max(2.0);
                self.recons.push(ReconPulse {
                    owner_id: i,
                    center,
                    max_radius: 22.0,
                    age: 0.0,
                    duration: 3.2,
                });
            }
            AbilityKind::Flash => {
                let eye = self.agents[i].eye_pos();
                let dir = forward_from_angles(self.agents[i].yaw, self.agents[i].pitch);
                let wall_t = self.map.raycast_walls(eye, dir, 10.0).unwrap_or(10.0);
                let pop = eye + dir * (wall_t - 0.8).clamp(2.0, 9.0);
                for j in 0..self.agents.len() {
                    if j == i || !self.agents[j].alive {
                        continue;
                    }
                    let tgt_eye = self.agents[j].eye_pos();
                    let to_pop = pop - tgt_eye;
                    let dist = to_pop.length();
                    if dist > 20.0 {
                        continue;
                    }
                    if !self.map.has_line_of_sight(tgt_eye, pop) {
                        continue;
                    }
                    let tgt_fwd = forward_from_angles(self.agents[j].yaw, self.agents[j].pitch);
                    let facing = tgt_fwd.dot(to_pop.normalized());
                    if facing > 0.25 {
                        let dur = (2.1 * facing * (1.0 - dist / 24.0)).clamp(0.45, 2.0);
                        self.agents[j].flash_blind_timer = self.agents[j].flash_blind_timer.max(dur);
                    }
                }
            }
        }
    }

    fn try_fire(&mut self, shooter_id: usize) -> Option<KillEvent> {
        let (eye, yaw, pitch, speed, crouching, weapon_kind, spread_deg) = {
            let a = &mut self.agents[shooter_id];
            if a.weapon.fire_cooldown > 0.0 || a.weapon.is_reloading() || a.weapon.ammo == 0 {
                return None;
            }
            let spec = a.weapon.kind.spec();
            let spread = a.weapon.current_spread_deg(a.speed_xz(), a.crouching, !a.grounded);
            if a.weapon.kind != WeaponKind::Knife {
                a.weapon.ammo -= 1;
            }
            a.weapon.fire_cooldown = spec.fire_interval;
            a.weapon.recoil_heat = (a.weapon.recoil_heat + 1.0).min(5.0);
            a.weapon.recoil_kick_visual = 1.0;
            a.muzzle_flash_timer = 0.06;
            a.last_fired_time = self.time;
            a.stats.shots_fired += 1;
            (
                a.eye_pos(),
                a.yaw,
                a.pitch,
                a.speed_xz(),
                a.crouching,
                a.weapon.kind,
                spread,
            )
        };

        let _ = (speed, crouching);
        let spec = weapon_kind.spec();
        let accessible = self.preset == DifficultyPreset::Accessible;
        let effective_spread = if accessible { spread_deg * 0.45 } else { spread_deg };
        let spread_rad = effective_spread.to_radians();
        let jitter_yaw = self.rng.range_f32(-spread_rad, spread_rad);
        let jitter_pitch = self.rng.range_f32(-spread_rad, spread_rad);
        let mut shot_dir = forward_from_angles(yaw + jitter_yaw, pitch + jitter_pitch);

        if accessible {
            let base_dir = forward_from_angles(yaw, pitch);
            let mut best_dot = 12.0f32.to_radians().cos();
            let mut best_dir: Option<Vec3> = None;
            for j in 0..self.agents.len() {
                if j == shooter_id || !self.agents[j].alive {
                    continue;
                }
                if !self.can_see(shooter_id, j) {
                    continue;
                }
                let head = self.agents[j].head_center();
                let upper_body = Vec3::new(head.x, head.y - 0.30, head.z);
                let to_target = (upper_body - eye).normalized();
                let dot = base_dir.dot(to_target);
                if dot > best_dot {
                    best_dot = dot;
                    best_dir = Some(to_target);
                }
            }
            if let Some(assist_dir) = best_dir {
                shot_dir = shot_dir.lerp(assist_dir, 0.90).normalized();
            }
        }

        let recoil_mult = if accessible { 0.20 } else { 0.45 };
        self.agents[shooter_id].pitch =
            (self.agents[shooter_id].pitch + spec.recoil_pitch_deg.to_radians() * recoil_mult)
                .clamp(-0.78, 0.78);

        let max_range = if weapon_kind == WeaponKind::Knife { 2.4 } else { 85.0 };
        let wall_t = self.map.raycast_walls(eye, shot_dir, max_range).unwrap_or(max_range);

        let hitbox_scale = if accessible { 1.25 } else { 1.0 };
        let mut hit_target: Option<(usize, f32, bool)> = None;
        for j in 0..self.agents.len() {
            if j == shooter_id || !self.agents[j].alive {
                continue;
            }
            let limit = hit_target.map(|(_, t, _)| t).unwrap_or(wall_t);
            let head_hit = ray_sphere(
                eye,
                shot_dir,
                self.agents[j].head_center(),
                self.agents[j].head_radius() * hitbox_scale,
                limit,
            );
            let (mut bmin, mut bmax) = self.agents[j].body_bounds();
            if accessible {
                let pad = 0.08;
                bmin = Vec3::new(bmin.x - pad, bmin.y, bmin.z - pad);
                bmax = Vec3::new(bmax.x + pad, bmax.y + pad, bmax.z + pad);
            }
            let body_hit = ray_aabb(eye, shot_dir, bmin, bmax, limit);

            match (head_hit, body_hit) {
                (Some(ht), Some(bt)) => {
                    if ht <= bt + 0.12 {
                        hit_target = Some((j, ht, true));
                    } else {
                        hit_target = Some((j, bt, false));
                    }
                }
                (Some(ht), None) => {
                    hit_target = Some((j, ht, true));
                }
                (None, Some(bt)) => {
                    hit_target = Some((j, bt, false));
                }
                (None, None) => {}
            }
        }

        let end_dist = hit_target.map(|(_, t, _)| t).unwrap_or(wall_t);
        let tracer_start = eye + shot_dir * 0.65 - Vec3::new(0.0, 0.08, 0.0);
        let tracer_end = eye + shot_dir * end_dist;
        let tracer_col = if hit_target.map(|(_, _, hs)| hs).unwrap_or(false) {
            [255, 224, 72]
        } else {
            spec.accent_rgb
        };
        self.tracers.push(Tracer {
            start: tracer_start,
            end: tracer_end,
            color: tracer_col,
            ttl: 0.12,
        });

        let (victim_id, dist, is_headshot) = hit_target?;

        if self.agents[victim_id].spawn_shield_timer > 0.0 {
            return None;
        }

        let mut dmg = if is_headshot {
            spec.headshot_damage
        } else {
            spec.body_damage
        };
        if dist > spec.range_falloff_start {
            dmg *= spec.range_falloff_mult;
        }

        self.agents[shooter_id].stats.hits += 1;
        self.agents[shooter_id].stats.damage_dealt += dmg;
        self.agents[shooter_id].hitmarker_timer = if is_headshot { 0.35 } else { 0.18 };
        self.agents[shooter_id].hitmarker_headshot = is_headshot;
        if is_headshot {
            self.agents[shooter_id].headshot_banner_timer = 0.85;
        }

        let victim = &mut self.agents[victim_id];
        victim.damage_vignette_timer = 0.35;
        let armor_absorb = (dmg * 0.66).min(victim.armor);
        victim.armor -= armor_absorb;
        let hp_dmg = dmg - armor_absorb;
        victim.hp -= hp_dmg;

        if victim.hp <= 0.0 {
            victim.hp = 0.0;
            victim.alive = false;
            victim.respawn_timer = 1.8;
            victim.death_flash_timer = 0.22;
            victim.stats.deaths += 1;
            let killer_name = self.agents[shooter_id].archetype.name.to_string();
            let victim_name = self.agents[victim_id].archetype.name.to_string();
            let zone = self.map.zone_at(self.agents[victim_id].pos);
            self.agents[victim_id].last_killer_name = Some(killer_name.clone());
            self.agents[victim_id].last_killer_headshot = is_headshot;

            self.agents[shooter_id].stats.kills += 1;
            if is_headshot {
                self.agents[shooter_id].stats.headshots += 1;
            }
            self.agents[shooter_id].hp = (self.agents[shooter_id].hp + 25.0).min(100.0);
            self.agents[shooter_id].weapon.ammo = self.agents[shooter_id].weapon.kind.spec().mag_size;

            return Some(KillEvent {
                tick: self.tick,
                time: self.time,
                killer_id: shooter_id,
                killer_name,
                victim_id,
                victim_name,
                weapon: weapon_kind,
                headshot: is_headshot,
                zone,
            });
        }

        None
    }

    pub fn respawn_agent(&mut self, i: usize) {
        let mut best_score = f32::NEG_INFINITY;
        let mut best_idx = 0;

        for (idx, sp) in self.map.spawns.iter().enumerate() {
            let mut min_dist = 999.0_f32;
            let mut visible_penalty = 0.0_f32;
            for (j, other) in self.agents.iter().enumerate() {
                if j == i || !other.alive {
                    continue;
                }
                let d = sp.pos.dist_xz(other.pos);
                min_dist = min_dist.min(d);
                if self
                    .map
                    .has_line_of_sight(other.eye_pos(), Vec3::new(sp.pos.x, 1.5, sp.pos.z))
                {
                    visible_penalty += 18.0;
                }
            }
            let jitter = self.rng.range_f32(0.0, 4.5);
            let score = min_dist - visible_penalty + jitter;
            if score > best_score {
                best_score = score;
                best_idx = idx;
            }
        }

        let sp = self.map.spawns[best_idx];
        let a = &mut self.agents[i];
        a.pos = sp.pos;
        a.vel = Vec3::ZERO;
        a.yaw = sp.yaw;
        a.pitch = 0.0;
        a.crouching = false;
        a.walking = false;
        a.grounded = true;
        a.hp = 100.0;
        a.armor = 50.0;
        a.alive = true;
        a.respawn_timer = 0.0;
        a.spawn_shield_timer = 0.75;
        a.flash_blind_timer = 0.0;
        a.heal_regen_timer = 0.0;
        a.dash_timer = 0.0;
        a.weapon.refill();
    }

    pub fn scoreboard(&self) -> Vec<ScoreboardRow> {
        let mut rows: Vec<ScoreboardRow> = self
            .agents
            .iter()
            .map(|a| ScoreboardRow {
                id: a.id,
                name: a.archetype.name.to_string(),
                role: a.archetype.role.to_string(),
                model_label: a.model_label.clone(),
                model_id: a.model_id.clone(),
                primary_rgb: a.archetype.primary_rgb,
                kills: a.stats.kills,
                deaths: a.stats.deaths,
                headshots: a.stats.headshots,
                shots_fired: a.stats.shots_fired,
                hits: a.stats.hits,
                damage_dealt: a.stats.damage_dealt,
                abilities_used: a.stats.abilities_used,
                prompt_tokens: a.stats.prompt_tokens,
                completion_tokens: a.stats.completion_tokens,
                total_tokens: a.stats.total_tokens,
                cost_usd: a.stats.cost_usd,
                avg_latency_ms: a.stats.avg_latency_ms,
                alive: a.alive,
                grounded: a.grounded,
                pos: [a.pos.x, a.pos.y, a.pos.z],
                yaw: a.yaw,
                pitch: a.pitch,
                hp: a.hp,
                armor: a.armor,
                weapon: a.weapon.kind,
                zone: self.map.zone_at(a.pos),
            })
            .collect();
        rows.sort_by(|a, b| {
            b.kills
                .cmp(&a.kills)
                .then_with(|| a.deaths.cmp(&b.deaths))
                .then_with(|| b.headshots.cmp(&a.headshots))
                .then_with(|| a.id.cmp(&b.id))
        });
        rows
    }
}
