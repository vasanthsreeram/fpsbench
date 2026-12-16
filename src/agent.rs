use crate::math::Vec3;
use crate::weapon::{WeaponKind, WeaponState};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum AbilityKind {
    Dash,
    Flash,
    Smoke,
    Heal,
    Recon,
}

impl AbilityKind {
    pub fn name(self) -> &'static str {
        match self {
            AbilityKind::Dash => "DASH",
            AbilityKind::Flash => "FLASH",
            AbilityKind::Smoke => "SMOKE",
            AbilityKind::Heal => "HEAL",
            AbilityKind::Recon => "RECON",
        }
    }

    pub fn cooldown(self) -> f32 {
        match self {
            AbilityKind::Dash => 8.0,
            AbilityKind::Flash => 10.0,
            AbilityKind::Smoke => 11.0,
            AbilityKind::Heal => 12.0,
            AbilityKind::Recon => 12.0,
        }
    }

    pub fn color(self) -> [u8; 3] {
        match self {
            AbilityKind::Dash => [56, 212, 240],
            AbilityKind::Flash => [252, 210, 64],
            AbilityKind::Smoke => [176, 112, 245],
            AbilityKind::Heal => [54, 218, 128],
            AbilityKind::Recon => [72, 168, 255],
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SilhouetteKind {
    Crest,
    Pauldrons,
    Antenna,
    Hood,
    Halo,
}

#[derive(Debug, Clone, Copy)]
pub struct AgentArchetype {
    pub name: &'static str,
    pub role: &'static str,
    pub primary_rgb: [u8; 3],
    pub accent_rgb: [u8; 3],
    pub visor_rgb: [u8; 3],
    pub silhouette: SilhouetteKind,
    pub abilities: [AbilityKind; 2],
    pub default_weapon: WeaponKind,
}

pub const ARCHETYPES: [AgentArchetype; 5] = [
    AgentArchetype {
        name: "VEX",
        role: "DUELIST",
        primary_rgb: [32, 204, 232],
        accent_rgb: [236, 248, 255],
        visor_rgb: [255, 245, 130],
        silhouette: SilhouetteKind::Crest,
        abilities: [AbilityKind::Dash, AbilityKind::Smoke],
        default_weapon: WeaponKind::Vandal,
    },
    AgentArchetype {
        name: "SOL",
        role: "INITIATOR",
        primary_rgb: [242, 154, 38],
        accent_rgb: [46, 38, 32],
        visor_rgb: [255, 235, 110],
        silhouette: SilhouetteKind::Pauldrons,
        abilities: [AbilityKind::Flash, AbilityKind::Heal],
        default_weapon: WeaponKind::Phantom,
    },
    AgentArchetype {
        name: "ECHO",
        role: "RECON",
        primary_rgb: [64, 132, 245],
        accent_rgb: [215, 228, 245],
        visor_rgb: [110, 248, 255],
        silhouette: SilhouetteKind::Antenna,
        abilities: [AbilityKind::Recon, AbilityKind::Dash],
        default_weapon: WeaponKind::Operator,
    },
    AgentArchetype {
        name: "VEIL",
        role: "CONTROLLER",
        primary_rgb: [164, 78, 236],
        accent_rgb: [36, 28, 52],
        visor_rgb: [255, 120, 220],
        silhouette: SilhouetteKind::Hood,
        abilities: [AbilityKind::Smoke, AbilityKind::Flash],
        default_weapon: WeaponKind::Spectre,
    },
    AgentArchetype {
        name: "AEGIS",
        role: "SENTINEL",
        primary_rgb: [34, 198, 126],
        accent_rgb: [238, 244, 236],
        visor_rgb: [200, 255, 145],
        silhouette: SilhouetteKind::Halo,
        abilities: [AbilityKind::Heal, AbilityKind::Recon],
        default_weapon: WeaponKind::Sheriff,
    },
];

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AgentStats {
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
}

#[derive(Debug, Clone)]
pub struct AgentState {
    pub id: usize,
    pub archetype: AgentArchetype,
    pub model_label: String,
    pub model_id: String,
    pub pos: Vec3,
    pub vel: Vec3,
    pub yaw: f32,
    pub pitch: f32,
    pub crouching: bool,
    pub walking: bool,
    pub grounded: bool,
    pub hp: f32,
    pub armor: f32,
    pub alive: bool,
    pub respawn_timer: f32,
    pub spawn_shield_timer: f32,
    pub weapon: WeaponState,
    pub ability_cooldowns: [f32; 2],
    pub flash_blind_timer: f32,
    pub heal_regen_timer: f32,
    pub dash_timer: f32,
    pub muzzle_flash_timer: f32,
    pub last_fired_time: f32,
    pub damage_vignette_timer: f32,
    pub hitmarker_timer: f32,
    pub hitmarker_headshot: bool,
    pub headshot_banner_timer: f32,
    pub death_flash_timer: f32,
    pub last_killer_name: Option<String>,
    pub last_killer_headshot: bool,
    pub stats: AgentStats,
}

impl AgentState {
    pub fn new(id: usize, archetype: AgentArchetype, spawn_pos: Vec3, spawn_yaw: f32) -> Self {
        Self {
            id,
            archetype,
            model_label: "Tactical Bot".to_string(),
            model_id: "bot".to_string(),
            pos: spawn_pos,
            vel: Vec3::ZERO,
            yaw: spawn_yaw,
            pitch: 0.0,
            crouching: false,
            walking: false,
            grounded: true,
            hp: 100.0,
            armor: 50.0,
            alive: true,
            respawn_timer: 0.0,
            spawn_shield_timer: 0.75,
            weapon: WeaponState::new(archetype.default_weapon),
            ability_cooldowns: [0.0, 0.0],
            flash_blind_timer: 0.0,
            heal_regen_timer: 0.0,
            dash_timer: 0.0,
            muzzle_flash_timer: 0.0,
            last_fired_time: -10.0,
            damage_vignette_timer: 0.0,
            hitmarker_timer: 0.0,
            hitmarker_headshot: false,
            headshot_banner_timer: 0.0,
            death_flash_timer: 0.0,
            last_killer_name: None,
            last_killer_headshot: false,
            stats: AgentStats::default(),
        }
    }

    pub fn eye_height(&self) -> f32 {
        if self.crouching {
            1.14
        } else {
            1.60
        }
    }

    pub fn eye_pos(&self) -> Vec3 {
        Vec3::new(self.pos.x, self.pos.y + self.eye_height(), self.pos.z)
    }

    pub fn head_center(&self) -> Vec3 {
        let h = if self.crouching { 1.18 } else { 1.64 };
        Vec3::new(self.pos.x, self.pos.y + h, self.pos.z)
    }

    pub fn head_radius(&self) -> f32 {
        0.22
    }

    pub fn body_bounds(&self) -> (Vec3, Vec3) {
        let top = if self.crouching { 1.00 } else { 1.44 };
        let r = 0.34;
        (
            Vec3::new(self.pos.x - r, self.pos.y, self.pos.z - r),
            Vec3::new(self.pos.x + r, self.pos.y + top, self.pos.z + r),
        )
    }

    pub fn speed_xz(&self) -> f32 {
        (self.vel.x * self.vel.x + self.vel.z * self.vel.z).sqrt()
    }
}
