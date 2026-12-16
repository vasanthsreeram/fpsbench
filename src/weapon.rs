use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum WeaponKind {
    Vandal,
    Phantom,
    Operator,
    Sheriff,
    Spectre,
    Knife,
}

#[derive(Debug, Clone, Copy)]
pub struct WeaponSpec {
    pub kind: WeaponKind,
    pub name: &'static str,
    pub short_name: &'static str,
    pub body_damage: f32,
    pub headshot_damage: f32,
    pub fire_interval: f32,
    pub mag_size: u16,
    pub reserve_max: u16,
    pub reload_time: f32,
    pub base_spread_deg: f32,
    pub move_spread_deg: f32,
    pub recoil_pitch_deg: f32,
    pub recoil_spread_deg: f32,
    pub recoil_recovery: f32,
    pub crouch_spread_mult: f32,
    pub range_falloff_start: f32,
    pub range_falloff_mult: f32,
    pub run_speed: f32,
    pub accent_rgb: [u8; 3],
}

impl WeaponKind {
    pub const ALL: [WeaponKind; 6] = [
        WeaponKind::Vandal,
        WeaponKind::Phantom,
        WeaponKind::Operator,
        WeaponKind::Sheriff,
        WeaponKind::Spectre,
        WeaponKind::Knife,
    ];

    pub fn from_str_loose(s: &str) -> Option<Self> {
        let lower = s.trim().to_ascii_lowercase();
        match lower.as_str() {
            "vandal" | "1" | "rifle" => Some(Self::Vandal),
            "phantom" | "2" => Some(Self::Phantom),
            "operator" | "op" | "awp" | "sniper" | "3" => Some(Self::Operator),
            "sheriff" | "pistol" | "deagle" | "4" => Some(Self::Sheriff),
            "spectre" | "smg" | "5" => Some(Self::Spectre),
            "knife" | "melee" | "6" => Some(Self::Knife),
            _ => None,
        }
    }

    pub fn spec(self) -> WeaponSpec {
        match self {
            WeaponKind::Vandal => WeaponSpec {
                kind: self,
                name: "VANDAL",
                short_name: "VND",
                body_damage: 40.0,
                headshot_damage: 160.0,
                fire_interval: 0.105,
                mag_size: 25,
                reserve_max: 75,
                reload_time: 2.3,
                base_spread_deg: 0.25,
                move_spread_deg: 3.4,
                recoil_pitch_deg: 1.35,
                recoil_spread_deg: 0.85,
                recoil_recovery: 4.5,
                crouch_spread_mult: 0.65,
                range_falloff_start: 50.0,
                range_falloff_mult: 1.0,
                run_speed: 5.4,
                accent_rgb: [232, 114, 74],
            },
            WeaponKind::Phantom => WeaponSpec {
                kind: self,
                name: "PHANTOM",
                short_name: "PHN",
                body_damage: 39.0,
                headshot_damage: 156.0,
                fire_interval: 0.092,
                mag_size: 30,
                reserve_max: 90,
                reload_time: 2.3,
                base_spread_deg: 0.20,
                move_spread_deg: 2.8,
                recoil_pitch_deg: 1.05,
                recoil_spread_deg: 0.65,
                recoil_recovery: 5.2,
                crouch_spread_mult: 0.60,
                range_falloff_start: 18.0,
                range_falloff_mult: 0.88,
                run_speed: 5.4,
                accent_rgb: [74, 178, 232],
            },
            WeaponKind::Operator => WeaponSpec {
                kind: self,
                name: "OPERATOR",
                short_name: "OP",
                body_damage: 150.0,
                headshot_damage: 255.0,
                fire_interval: 1.25,
                mag_size: 5,
                reserve_max: 15,
                reload_time: 3.2,
                base_spread_deg: 0.08,
                move_spread_deg: 5.2,
                recoil_pitch_deg: 3.2,
                recoil_spread_deg: 1.6,
                recoil_recovery: 3.2,
                crouch_spread_mult: 0.50,
                range_falloff_start: 80.0,
                range_falloff_mult: 1.0,
                run_speed: 5.13,
                accent_rgb: [242, 198, 65],
            },
            WeaponKind::Sheriff => WeaponSpec {
                kind: self,
                name: "SHERIFF",
                short_name: "SHF",
                body_damage: 55.0,
                headshot_damage: 159.0,
                fire_interval: 0.26,
                mag_size: 6,
                reserve_max: 24,
                reload_time: 2.1,
                base_spread_deg: 0.22,
                move_spread_deg: 2.4,
                recoil_pitch_deg: 2.2,
                recoil_spread_deg: 1.25,
                recoil_recovery: 5.0,
                crouch_spread_mult: 0.70,
                range_falloff_start: 28.0,
                range_falloff_mult: 0.91,
                run_speed: 5.73,
                accent_rgb: [198, 206, 220],
            },
            WeaponKind::Spectre => WeaponSpec {
                kind: self,
                name: "SPECTRE",
                short_name: "SPC",
                body_damage: 26.0,
                headshot_damage: 78.0,
                fire_interval: 0.075,
                mag_size: 30,
                reserve_max: 90,
                reload_time: 2.0,
                base_spread_deg: 0.45,
                move_spread_deg: 1.35,
                recoil_pitch_deg: 0.65,
                recoil_spread_deg: 0.48,
                recoil_recovery: 6.5,
                crouch_spread_mult: 0.72,
                range_falloff_start: 20.0,
                range_falloff_mult: 0.85,
                run_speed: 5.73,
                accent_rgb: [124, 214, 152],
            },
            WeaponKind::Knife => WeaponSpec {
                kind: self,
                name: "KNIFE",
                short_name: "KNF",
                body_damage: 50.0,
                headshot_damage: 100.0,
                fire_interval: 0.45,
                mag_size: 1,
                reserve_max: 1,
                reload_time: 0.1,
                base_spread_deg: 0.0,
                move_spread_deg: 0.0,
                recoil_pitch_deg: 0.0,
                recoil_spread_deg: 0.0,
                recoil_recovery: 10.0,
                crouch_spread_mult: 1.0,
                range_falloff_start: 2.4,
                range_falloff_mult: 0.0,
                run_speed: 6.73,
                accent_rgb: [220, 230, 244],
            },
        }
    }
}

#[derive(Debug, Clone)]
pub struct WeaponState {
    pub kind: WeaponKind,
    pub ammo: u16,
    pub reserve: u16,
    pub fire_cooldown: f32,
    pub reload_timer: f32,
    pub recoil_heat: f32,
    pub recoil_kick_visual: f32,
}

impl WeaponState {
    pub fn new(kind: WeaponKind) -> Self {
        let spec = kind.spec();
        Self {
            kind,
            ammo: spec.mag_size,
            reserve: spec.reserve_max,
            fire_cooldown: 0.0,
            reload_timer: 0.0,
            recoil_heat: 0.0,
            recoil_kick_visual: 0.0,
        }
    }

    pub fn refill(&mut self) {
        let spec = self.kind.spec();
        self.ammo = spec.mag_size;
        self.reserve = spec.reserve_max;
        self.fire_cooldown = 0.0;
        self.reload_timer = 0.0;
        self.recoil_heat = 0.0;
        self.recoil_kick_visual = 0.0;
    }

    pub fn is_reloading(&self) -> bool {
        self.reload_timer > 0.0
    }

    pub fn current_spread_deg(&self, speed: f32, crouching: bool, airborne: bool) -> f32 {
        let spec = self.kind.spec();
        let move_factor = if speed <= 3.1 {
            (speed / 5.4) * 0.35
        } else {
            (speed / 5.4).clamp(0.0, 1.35)
        };
        let mut spread = spec.base_spread_deg
            + spec.move_spread_deg * move_factor
            + spec.recoil_spread_deg * self.recoil_heat;
        if crouching {
            spread *= spec.crouch_spread_mult;
        }
        if airborne {
            spread += 5.5;
        }
        spread
    }
}
