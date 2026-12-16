use crate::math::{ray_aabb, Vec3};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum ZoneId {
    ASite,
    ALong,
    AShort,
    ALink,
    BSite,
    Mid,
    CLink,
    Garage,
    CSite,
    CLong,
    DefenderSpawn,
    AttackerSpawn,
}

impl ZoneId {
    pub fn name(self) -> &'static str {
        match self {
            ZoneId::ASite => "A SITE",
            ZoneId::ALong => "A LONG",
            ZoneId::AShort => "A SHORT",
            ZoneId::ALink => "A LINK",
            ZoneId::BSite => "B SITE",
            ZoneId::Mid => "MID",
            ZoneId::CLink => "C LINK",
            ZoneId::Garage => "GARAGE",
            ZoneId::CSite => "C SITE",
            ZoneId::CLong => "C LONG",
            ZoneId::DefenderSpawn => "DEF SPAWN",
            ZoneId::AttackerSpawn => "ATK SPAWN",
        }
    }

    pub fn color(self) -> [u8; 3] {
        match self {
            ZoneId::ASite | ZoneId::ALong | ZoneId::AShort => [216, 118, 68],
            ZoneId::ALink => [186, 134, 96],
            ZoneId::BSite => [78, 138, 196],
            ZoneId::Mid => [204, 170, 92],
            ZoneId::CLink => [92, 152, 146],
            ZoneId::Garage => [166, 114, 72],
            ZoneId::CSite | ZoneId::CLong => [72, 166, 122],
            ZoneId::DefenderSpawn => [118, 132, 154],
            ZoneId::AttackerSpawn => [156, 126, 108],
        }
    }

    pub fn from_str_loose(s: &str) -> Option<Self> {
        let norm: String = s
            .chars()
            .filter(|c| c.is_ascii_alphanumeric())
            .map(|c| c.to_ascii_lowercase())
            .collect();
        match norm.as_str() {
            "asite" | "a" => Some(Self::ASite),
            "along" => Some(Self::ALong),
            "ashort" => Some(Self::AShort),
            "alink" => Some(Self::ALink),
            "bsite" | "b" => Some(Self::BSite),
            "mid" | "middle" => Some(Self::Mid),
            "clink" => Some(Self::CLink),
            "garage" => Some(Self::Garage),
            "csite" | "c" => Some(Self::CSite),
            "clong" => Some(Self::CLong),
            "defenderspawn" | "defspawn" => Some(Self::DefenderSpawn),
            "attackerspawn" | "atkspawn" => Some(Self::AttackerSpawn),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MaterialKind {
    Wall,
    Crate,
    Radianite,
    AccentTrim,
    Platform,
}

#[derive(Debug, Clone, Copy)]
pub struct WorldBox {
    pub min: Vec3,
    pub max: Vec3,
    pub color: [u8; 3],
    pub material: MaterialKind,
    pub solid: bool,
}

#[derive(Debug, Clone, Copy)]
pub struct SpawnPoint {
    pub pos: Vec3,
    pub yaw: f32,
    pub zone: ZoneId,
}

#[derive(Debug, Clone)]
pub struct Waypoint {
    pub pos: Vec3,
    pub zone: ZoneId,
    pub neighbors: Vec<usize>,
}

pub struct HavenMap {
    pub width: f32,
    pub depth: f32,
    pub boxes: Vec<WorldBox>,
    pub spawns: Vec<SpawnPoint>,
    pub waypoints: Vec<Waypoint>,
}

impl HavenMap {
    pub fn build() -> Self {
        let mut boxes = Vec::with_capacity(96);

        fn add_wall(
            boxes: &mut Vec<WorldBox>,
            x0: f32,
            z0: f32,
            x1: f32,
            z1: f32,
            h: f32,
            color: [u8; 3],
        ) {
            boxes.push(WorldBox {
                min: Vec3::new(x0, 0.0, z0),
                max: Vec3::new(x1, h, z1),
                color,
                material: MaterialKind::Wall,
                solid: true,
            });
        }

        fn add_trim(
            boxes: &mut Vec<WorldBox>,
            x0: f32,
            y0: f32,
            z0: f32,
            x1: f32,
            y1: f32,
            z1: f32,
            color: [u8; 3],
        ) {
            boxes.push(WorldBox {
                min: Vec3::new(x0, y0, z0),
                max: Vec3::new(x1, y1, z1),
                color,
                material: MaterialKind::AccentTrim,
                solid: false,
            });
        }

        fn add_crate(
            boxes: &mut Vec<WorldBox>,
            x0: f32,
            z0: f32,
            x1: f32,
            z1: f32,
            h: f32,
            radianite: bool,
        ) {
            let color = if radianite {
                [56, 154, 134]
            } else {
                [162, 128, 86]
            };
            boxes.push(WorldBox {
                min: Vec3::new(x0, 0.0, z0),
                max: Vec3::new(x1, h, z1),
                color,
                material: if radianite {
                    MaterialKind::Radianite
                } else {
                    MaterialKind::Crate
                },
                solid: true,
            });
        }

        let perimeter_col = [122, 124, 132];
        let a_wall = [188, 128, 92];
        let b_wall = [104, 134, 166];
        let c_wall = [102, 148, 122];
        let mid_wall = [184, 162, 118];
        let gar_wall = [148, 114, 86];

        add_wall(&mut boxes, 0.0, 0.0, 60.0, 1.5, 5.4, perimeter_col);
        add_wall(&mut boxes, 0.0, 50.5, 60.0, 52.0, 5.4, perimeter_col);
        add_wall(&mut boxes, 0.0, 1.5, 1.5, 50.5, 5.4, a_wall);
        add_wall(&mut boxes, 58.5, 1.5, 60.0, 50.5, 5.4, c_wall);

        add_wall(&mut boxes, 1.5, 8.2, 10.5, 9.5, 4.4, a_wall);
        add_wall(&mut boxes, 16.0, 8.2, 27.0, 9.5, 4.4, b_wall);
        add_wall(&mut boxes, 33.0, 8.2, 44.0, 9.5, 4.4, c_wall);
        add_wall(&mut boxes, 49.5, 8.2, 58.5, 9.5, 4.4, c_wall);

        add_wall(&mut boxes, 8.0, 23.0, 12.2, 39.0, 4.2, a_wall);

        add_wall(&mut boxes, 19.5, 9.5, 21.0, 13.5, 4.4, a_wall);
        add_wall(&mut boxes, 19.5, 19.5, 21.0, 39.0, 4.4, mid_wall);

        add_wall(&mut boxes, 21.0, 22.5, 27.0, 24.0, 4.2, b_wall);
        add_wall(&mut boxes, 33.0, 22.5, 39.0, 24.0, 4.2, b_wall);

        add_wall(&mut boxes, 39.0, 9.5, 40.5, 13.5, 4.4, c_wall);
        add_wall(&mut boxes, 39.0, 19.5, 40.5, 26.0, 4.4, gar_wall);
        add_wall(&mut boxes, 39.0, 32.5, 40.5, 39.0, 4.4, mid_wall);

        add_wall(&mut boxes, 40.5, 21.5, 42.2, 23.0, 4.2, gar_wall);
        add_wall(&mut boxes, 47.2, 21.5, 51.5, 23.0, 4.2, gar_wall);
        add_wall(&mut boxes, 48.0, 23.0, 51.5, 39.0, 4.2, c_wall);
        add_wall(&mut boxes, 40.5, 34.0, 42.2, 35.5, 4.0, gar_wall);
        add_wall(&mut boxes, 46.2, 34.0, 48.0, 35.5, 4.0, gar_wall);

        add_trim(&mut boxes, 1.52, 3.1, 9.6, 1.65, 3.6, 22.8, [238, 108, 52]);
        add_trim(&mut boxes, 10.5, 3.6, 8.15, 16.0, 4.4, 9.55, [238, 108, 52]);
        add_trim(&mut boxes, 27.0, 3.6, 22.45, 33.0, 4.2, 24.05, [62, 164, 236]);
        add_trim(&mut boxes, 27.0, 3.6, 8.15, 33.0, 4.4, 9.55, [62, 164, 236]);
        add_trim(&mut boxes, 44.0, 3.6, 8.15, 49.5, 4.4, 9.55, [56, 204, 134]);
        add_trim(&mut boxes, 58.35, 3.1, 9.6, 58.48, 3.6, 22.8, [56, 204, 134]);
        add_trim(&mut boxes, 42.2, 3.4, 21.45, 47.2, 4.2, 23.05, [224, 164, 68]);
        add_trim(&mut boxes, 19.45, 3.5, 13.5, 21.05, 4.4, 19.5, [226, 138, 72]);
        add_trim(&mut boxes, 38.95, 3.5, 13.5, 40.55, 4.4, 19.5, [72, 194, 162]);

        add_crate(&mut boxes, 8.2, 14.5, 11.0, 17.2, 2.25, true);
        add_crate(&mut boxes, 11.0, 15.2, 12.6, 16.8, 1.15, false);
        add_crate(&mut boxes, 3.4, 11.4, 5.6, 13.4, 1.85, false);
        add_crate(&mut boxes, 5.6, 30.0, 7.6, 32.0, 1.85, true);
        boxes.push(WorldBox {
            min: Vec3::new(15.8, 0.0, 9.8),
            max: Vec3::new(19.2, 0.65, 12.6),
            color: [164, 116, 84],
            material: MaterialKind::Platform,
            solid: true,
        });

        add_crate(&mut boxes, 28.4, 14.2, 31.6, 17.8, 2.85, true);
        add_crate(&mut boxes, 22.8, 11.0, 24.6, 12.8, 1.65, false);
        add_crate(&mut boxes, 35.4, 11.0, 37.2, 12.8, 1.65, false);

        add_crate(&mut boxes, 28.6, 30.2, 31.4, 32.4, 1.95, true);
        add_crate(&mut boxes, 23.2, 34.4, 25.0, 36.0, 1.15, false);
        add_crate(&mut boxes, 35.0, 34.4, 36.8, 36.2, 1.75, false);

        add_crate(&mut boxes, 43.4, 27.6, 45.2, 29.4, 2.1, false);

        add_crate(&mut boxes, 48.2, 14.0, 51.2, 16.8, 2.35, true);
        add_crate(&mut boxes, 46.2, 14.8, 48.2, 16.5, 1.15, false);
        add_crate(&mut boxes, 54.2, 11.2, 56.4, 13.2, 1.8, false);
        add_crate(&mut boxes, 52.0, 29.6, 54.0, 31.6, 1.85, true);

        add_crate(&mut boxes, 28.5, 3.8, 31.5, 5.6, 1.8, false);
        add_crate(&mut boxes, 28.5, 44.6, 31.5, 46.4, 1.8, false);

        let spawns = vec![
            SpawnPoint { pos: Vec3::new(5.0, 0.0, 19.0), yaw: 0.4, zone: ZoneId::ASite },
            SpawnPoint { pos: Vec3::new(14.0, 0.0, 11.8), yaw: 2.9, zone: ZoneId::ASite },
            SpawnPoint { pos: Vec3::new(4.5, 0.0, 36.5), yaw: 0.0, zone: ZoneId::ALong },
            SpawnPoint { pos: Vec3::new(15.5, 0.0, 31.0), yaw: 0.0, zone: ZoneId::AShort },
            SpawnPoint { pos: Vec3::new(25.0, 0.0, 17.5), yaw: 1.5, zone: ZoneId::BSite },
            SpawnPoint { pos: Vec3::new(35.0, 0.0, 17.5), yaw: -1.5, zone: ZoneId::BSite },
            SpawnPoint { pos: Vec3::new(25.5, 0.0, 27.5), yaw: 0.4, zone: ZoneId::Mid },
            SpawnPoint { pos: Vec3::new(34.5, 0.0, 28.0), yaw: -0.5, zone: ZoneId::Mid },
            SpawnPoint { pos: Vec3::new(44.5, 0.0, 25.0), yaw: 3.1, zone: ZoneId::Garage },
            SpawnPoint { pos: Vec3::new(44.5, 0.0, 12.2), yaw: 1.8, zone: ZoneId::CSite },
            SpawnPoint { pos: Vec3::new(55.5, 0.0, 18.5), yaw: -1.2, zone: ZoneId::CSite },
            SpawnPoint { pos: Vec3::new(55.2, 0.0, 36.5), yaw: 0.0, zone: ZoneId::CLong },
            SpawnPoint { pos: Vec3::new(22.0, 0.0, 5.0), yaw: 1.5, zone: ZoneId::DefenderSpawn },
            SpawnPoint { pos: Vec3::new(38.0, 0.0, 5.0), yaw: -1.5, zone: ZoneId::DefenderSpawn },
            SpawnPoint { pos: Vec3::new(15.0, 0.0, 45.0), yaw: 0.2, zone: ZoneId::AttackerSpawn },
            SpawnPoint { pos: Vec3::new(45.0, 0.0, 45.0), yaw: -0.2, zone: ZoneId::AttackerSpawn },
        ];

        let wp_coords: [(f32, f32, ZoneId, &[usize]); 20] = [
            (4.6, 18.0, ZoneId::ASite, &[1, 2, 3]),
            (14.2, 16.5, ZoneId::ASite, &[0, 3, 4, 5]),
            (4.6, 27.5, ZoneId::ALong, &[0, 6]),
            (15.5, 29.0, ZoneId::AShort, &[0, 1, 7]),
            (13.2, 5.0, ZoneId::DefenderSpawn, &[1, 8]),
            (20.2, 16.5, ZoneId::ALink, &[1, 9]),
            (4.8, 43.0, ZoneId::AttackerSpawn, &[2, 7]),
            (16.0, 43.0, ZoneId::AttackerSpawn, &[3, 6, 10]),
            (30.0, 5.0, ZoneId::DefenderSpawn, &[4, 9, 11, 12]),
            (25.0, 17.0, ZoneId::BSite, &[5, 8, 11, 13]),
            (30.0, 41.5, ZoneId::AttackerSpawn, &[7, 13, 14, 19]),
            (35.0, 17.0, ZoneId::BSite, &[8, 9, 13, 15]),
            (46.8, 5.0, ZoneId::DefenderSpawn, &[8, 16]),
            (30.0, 26.5, ZoneId::Mid, &[9, 10, 11, 14]),
            (37.5, 29.2, ZoneId::Mid, &[10, 13, 17]),
            (40.0, 16.5, ZoneId::CLink, &[11, 16]),
            (44.5, 16.5, ZoneId::CSite, &[12, 15, 17, 18]),
            (44.5, 25.0, ZoneId::Garage, &[14, 16, 19]),
            (55.2, 18.5, ZoneId::CSite, &[16, 19]),
            (55.0, 42.5, ZoneId::CLong, &[10, 17, 18]),
        ];

        let waypoints = wp_coords
            .iter()
            .map(|(x, z, zone, neigh)| Waypoint {
                pos: Vec3::new(*x, 0.0, *z),
                zone: *zone,
                neighbors: neigh.to_vec(),
            })
            .collect();

        Self {
            width: 60.0,
            depth: 52.0,
            boxes,
            spawns,
            waypoints,
        }
    }

    pub fn zone_at(&self, pos: Vec3) -> ZoneId {
        if pos.z < 8.5 {
            return ZoneId::DefenderSpawn;
        }
        if pos.z > 39.0 {
            return ZoneId::AttackerSpawn;
        }
        if pos.x < 19.5 {
            if pos.z < 23.0 {
                ZoneId::ASite
            } else if pos.x < 10.0 {
                ZoneId::ALong
            } else {
                ZoneId::AShort
            }
        } else if pos.x < 22.0 && pos.z < 22.0 {
            ZoneId::ALink
        } else if pos.x < 39.0 {
            if pos.z < 23.5 {
                ZoneId::BSite
            } else {
                ZoneId::Mid
            }
        } else if pos.x < 41.5 && pos.z < 21.0 {
            ZoneId::CLink
        } else if pos.z < 22.0 {
            ZoneId::CSite
        } else if pos.x < 50.0 {
            ZoneId::Garage
        } else {
            ZoneId::CLong
        }
    }

    pub fn raycast_walls(&self, origin: Vec3, dir: Vec3, max_t: f32) -> Option<f32> {
        let mut best: Option<f32> = None;
        let mut limit = max_t;
        for b in &self.boxes {
            if !b.solid {
                continue;
            }
            if let Some(t) = ray_aabb(origin, dir, b.min, b.max, limit) {
                limit = t;
                best = Some(t);
            }
        }
        best
    }

    pub fn has_line_of_sight(&self, a: Vec3, b: Vec3) -> bool {
        let diff = b - a;
        let dist = diff.length();
        if dist < 1e-4 {
            return true;
        }
        let dir = diff * (1.0 / dist);
        self.raycast_walls(a, dir, dist - 0.05).is_none()
    }

    pub fn collides_circle(&self, x: f32, z: f32, y: f32, radius: f32) -> bool {
        if x - radius < 0.0 || x + radius > self.width || z - radius < 0.0 || z + radius > self.depth {
            return true;
        }
        for b in &self.boxes {
            if !b.solid {
                continue;
            }
            if b.max.y <= y + 0.05 || b.min.y >= y + 1.75 {
                continue;
            }
            let cx = x.clamp(b.min.x, b.max.x);
            let cz = z.clamp(b.min.z, b.max.z);
            let dx = x - cx;
            let dz = z - cz;
            if dx * dx + dz * dz < radius * radius {
                return true;
            }
        }
        false
    }

    pub fn move_and_slide(&self, pos: Vec3, delta_xz: Vec3, radius: f32) -> Vec3 {
        let mut cur = pos;
        let try_x = cur.x + delta_xz.x;
        if !self.collides_circle(try_x, cur.z, cur.y, radius) {
            cur.x = try_x;
        } else if !self.collides_circle(try_x, cur.z, cur.y + 0.72, radius) && cur.y < 0.7 {
            cur.x = try_x;
            cur.y = cur.y.max(0.65);
        }

        let try_z = cur.z + delta_xz.z;
        if !self.collides_circle(cur.x, try_z, cur.y, radius) {
            cur.z = try_z;
        } else if !self.collides_circle(cur.x, try_z, cur.y + 0.72, radius) && cur.y < 0.7 {
            cur.z = try_z;
            cur.y = cur.y.max(0.65);
        }

        cur
    }

    pub fn ground_height_at(&self, x: f32, z: f32, cur_y: f32, radius: f32) -> f32 {
        if cur_y >= 0.55 && self.is_on_platform(x, z, radius) {
            0.65
        } else {
            0.0
        }
    }

    pub fn is_on_platform(&self, x: f32, z: f32, radius: f32) -> bool {
        for b in &self.boxes {
            if b.material != MaterialKind::Platform {
                continue;
            }
            if x + radius > b.min.x
                && x - radius < b.max.x
                && z + radius > b.min.z
                && z - radius < b.max.z
            {
                return true;
            }
        }
        false
    }
}
