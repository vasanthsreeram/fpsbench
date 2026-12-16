use crate::agent::{AgentState, SilhouetteKind};
use crate::font::glyph_5x7;
use crate::map::{HavenMap, MaterialKind};
use crate::math::{forward_from_angles, forward_xz_from_yaw, right_from_yaw, Vec3};
use crate::sim::Simulation;
use crate::weapon::WeaponKind;

pub struct FrameBuffer {
    pub width: usize,
    pub height: usize,
    pub rgb: Vec<u8>,
    pub zbuf: Vec<f32>,
}

impl FrameBuffer {
    pub fn new(width: usize, height: usize) -> Self {
        Self {
            width,
            height,
            rgb: vec![0u8; width * height * 3],
            zbuf: vec![f32::INFINITY; width * height],
        }
    }

    pub fn encode_jpeg(&self, quality: u8) -> Vec<u8> {
        let mut out = Vec::with_capacity(self.width * self.height / 4);
        let encoder = jpeg_encoder::Encoder::new(&mut out, quality);
        let _ = encoder.encode(
            &self.rgb,
            self.width as u16,
            self.height as u16,
            jpeg_encoder::ColorType::Rgb,
        );
        out
    }

    pub fn encode_png(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(self.width * self.height);
        {
            let mut encoder = png::Encoder::new(&mut out, self.width as u32, self.height as u32);
            encoder.set_color(png::ColorType::Rgb);
            encoder.set_depth(png::BitDepth::Eight);
            encoder.set_compression(png::Compression::Fast);
            if let Ok(mut writer) = encoder.write_header() {
                let _ = writer.write_image_data(&self.rgb);
            }
        }
        out
    }

    #[inline]
    fn set_px(&mut self, x: i32, y: i32, c: [u8; 3]) {
        if x < 0 || y < 0 || x >= self.width as i32 || y >= self.height as i32 {
            return;
        }
        let idx = ((y as usize) * self.width + (x as usize)) * 3;
        self.rgb[idx] = c[0];
        self.rgb[idx + 1] = c[1];
        self.rgb[idx + 2] = c[2];
    }

    #[inline]
    fn blend_px(&mut self, x: i32, y: i32, c: [u8; 3], alpha: f32) {
        if x < 0 || y < 0 || x >= self.width as i32 || y >= self.height as i32 {
            return;
        }
        let idx = ((y as usize) * self.width + (x as usize)) * 3;
        let inv = 1.0 - alpha;
        self.rgb[idx] = (self.rgb[idx] as f32 * inv + c[0] as f32 * alpha) as u8;
        self.rgb[idx + 1] = (self.rgb[idx + 1] as f32 * inv + c[1] as f32 * alpha) as u8;
        self.rgb[idx + 2] = (self.rgb[idx + 2] as f32 * inv + c[2] as f32 * alpha) as u8;
    }

    fn fill_rect_alpha(&mut self, x0: i32, y0: i32, w: i32, h: i32, c: [u8; 3], alpha: f32) {
        let sx = x0.max(0);
        let sy = y0.max(0);
        let ex = (x0 + w).min(self.width as i32);
        let ey = (y0 + h).min(self.height as i32);
        if alpha >= 0.99 {
            for y in sy..ey {
                for x in sx..ex {
                    self.set_px(x, y, c);
                }
            }
        } else {
            for y in sy..ey {
                for x in sx..ex {
                    self.blend_px(x, y, c, alpha);
                }
            }
        }
    }

    fn stroke_rect(&mut self, x0: i32, y0: i32, w: i32, h: i32, c: [u8; 3]) {
        self.fill_rect_alpha(x0, y0, w, 1, c, 1.0);
        self.fill_rect_alpha(x0, y0 + h - 1, w, 1, c, 1.0);
        self.fill_rect_alpha(x0, y0, 1, h, c, 1.0);
        self.fill_rect_alpha(x0 + w - 1, y0, 1, h, c, 1.0);
    }

    fn draw_line(&mut self, x0: i32, y0: i32, x1: i32, y1: i32, c: [u8; 3]) {
        let mut x = x0;
        let mut y = y0;
        let dx = (x1 - x0).abs();
        let sx = if x0 < x1 { 1 } else { -1 };
        let dy = -(y1 - y0).abs();
        let sy = if y0 < y1 { 1 } else { -1 };
        let mut err = dx + dy;
        loop {
            self.set_px(x, y, c);
            if x == x1 && y == y1 {
                break;
            }
            let e2 = 2 * err;
            if e2 >= dy {
                err += dy;
                x += sx;
            }
            if e2 <= dx {
                err += dx;
                y += sy;
            }
        }
    }

    fn draw_circle_outline_clipped(
        &mut self,
        cx: i32,
        cy: i32,
        r: i32,
        c: [u8; 3],
        min_x: i32,
        min_y: i32,
        max_x: i32,
        max_y: i32,
    ) {
        let mut x = r;
        let mut y = 0;
        let mut err = 1 - x;
        let mut plot = |px: i32, py: i32| {
            if px >= min_x && px < max_x && py >= min_y && py < max_y {
                self.set_px(px, py, c);
            }
        };
        while x >= y {
            plot(cx + x, cy + y);
            plot(cx + y, cy + x);
            plot(cx - y, cy + x);
            plot(cx - x, cy + y);
            plot(cx - x, cy - y);
            plot(cx - y, cy - x);
            plot(cx + y, cy - x);
            plot(cx + x, cy - y);
            y += 1;
            if err < 0 {
                err += 2 * y + 1;
            } else {
                x -= 1;
                err += 2 * (y - x + 1);
            }
        }
    }

    fn draw_disc(&mut self, cx: i32, cy: i32, r: i32, c: [u8; 3], alpha: f32) {
        let r2 = r * r;
        for dy in -r..=r {
            for dx in -r..=r {
                if dx * dx + dy * dy <= r2 {
                    self.blend_px(cx + dx, cy + dy, c, alpha);
                }
            }
        }
    }

    fn draw_text(&mut self, x: i32, y: i32, text: &str, scale: i32, color: [u8; 3]) {
        let mut cx = x;
        for ch in text.chars() {
            let g = glyph_5x7(ch);
            for (row_idx, row_bits) in g.iter().enumerate() {
                for col in 0..5 {
                    if (row_bits & (1 << (4 - col))) != 0 {
                        for sy in 0..scale {
                            for sx in 0..scale {
                                self.set_px(
                                    cx + (col as i32) * scale + sx,
                                    y + (row_idx as i32) * scale + sy,
                                    color,
                                );
                            }
                        }
                    }
                }
            }
            cx += 6 * scale;
        }
    }
}

#[derive(Clone, Copy)]
struct WorldTri {
    v: [Vec3; 3],
    uv: [[f32; 2]; 3],
    color: [u8; 3],
    edge_tint: [u8; 3],
    edge_width: f32,
    cull_backface: bool,
}

#[derive(Clone, Copy)]
struct CamVert {
    p: Vec3,
    uv: [f32; 2],
}

pub struct Renderer {
    static_tris: Vec<WorldTri>,
    minimap_w: usize,
    minimap_h: usize,
    minimap_base: Vec<u8>,
}

impl Renderer {
    pub fn new(map: &HavenMap) -> Self {
        let mut static_tris = Vec::with_capacity(map.boxes.len() * 12);
        for b in &map.boxes {
            let edge_tint = match b.material {
                MaterialKind::Wall => scale_rgb(b.color, 0.72),
                MaterialKind::Crate => [96, 72, 44],
                MaterialKind::Radianite => [28, 86, 76],
                MaterialKind::AccentTrim => scale_rgb(b.color, 1.15),
                MaterialKind::Platform => [112, 78, 54],
            };
            let edge_w = match b.material {
                MaterialKind::Wall => 0.035,
                MaterialKind::AccentTrim => 0.0,
                _ => 0.065,
            };
            push_box_tris(&mut static_tris, b.min, b.max, b.color, edge_tint, edge_w);
        }

        let minimap_w = 108;
        let minimap_h = 94;
        let minimap_base = build_minimap_base(map, minimap_w, minimap_h);

        Self {
            static_tris,
            minimap_w,
            minimap_h,
            minimap_base,
        }
    }

    pub fn render_pov(&self, sim: &Simulation, observer_id: usize, fb: &mut FrameBuffer) {
        let obs = &sim.agents[observer_id];
        let eye = obs.eye_pos();
        let forward = forward_from_angles(obs.yaw, obs.pitch);
        let right = Vec3::new(0.0, 1.0, 0.0).cross(forward).normalized();
        let cam_up = forward.cross(right).normalized();

        let w = fb.width as f32;
        let fov_h = 96.0_f32.to_radians();
        let focal = (w * 0.5) / (fov_h * 0.5).tan();

        render_sky_and_floor(fb, &sim.map, eye, forward, right, cam_up, focal);

        for tri in &self.static_tris {
            raster_world_tri(fb, tri, eye, forward, right, cam_up, focal, true);
        }

        let mut dyn_tris = Vec::with_capacity(256);
        for other in &sim.agents {
            if other.id == observer_id || (!other.alive && other.death_flash_timer <= 0.0) {
                continue;
            }
            push_agent_tris(&mut dyn_tris, other);
        }

        for smoke in &sim.smokes {
            push_octa_sphere(&mut dyn_tris, smoke.center, smoke.radius, smoke.color);
        }

        for tri in &dyn_tris {
            raster_world_tri(fb, tri, eye, forward, right, cam_up, focal, true);
        }

        for tracer in &sim.tracers {
            draw_world_segment(
                fb,
                tracer.start,
                tracer.end,
                tracer.color,
                eye,
                forward,
                right,
                cam_up,
                focal,
            );
        }

        for recon in &sim.recons {
            let rad = recon.max_radius * (recon.age / recon.duration).clamp(0.05, 1.0);
            let segs = 20;
            for s in 0..segs {
                let a0 = (s as f32 / segs as f32) * std::f32::consts::TAU;
                let a1 = ((s + 1) as f32 / segs as f32) * std::f32::consts::TAU;
                let p0 = Vec3::new(recon.center.x + a0.cos() * rad, 0.35, recon.center.z + a0.sin() * rad);
                let p1 = Vec3::new(recon.center.x + a1.cos() * rad, 0.35, recon.center.z + a1.sin() * rad);
                draw_world_segment(fb, p0, p1, [72, 224, 255], eye, forward, right, cam_up, focal);
            }
        }

        if obs.alive {
            render_viewmodel(fb, obs, focal);
        }

        if obs.flash_blind_timer > 0.0 {
            let alpha = (obs.flash_blind_timer / 1.4).clamp(0.0, 0.94);
            fb.fill_rect_alpha(0, 0, fb.width as i32, fb.height as i32, [252, 250, 236], alpha);
        }

        if obs.damage_vignette_timer > 0.0 {
            let a = (obs.damage_vignette_timer / 0.35 * 0.45).clamp(0.0, 0.45);
            let bw = (fb.width / 16) as i32;
            let bh = (fb.height / 12) as i32;
            fb.fill_rect_alpha(0, 0, fb.width as i32, bh, [220, 38, 38], a);
            fb.fill_rect_alpha(0, fb.height as i32 - bh, fb.width as i32, bh, [220, 38, 38], a);
            fb.fill_rect_alpha(0, bh, bw, fb.height as i32 - 2 * bh, [220, 38, 38], a);
            fb.fill_rect_alpha(
                fb.width as i32 - bw,
                bh,
                bw,
                fb.height as i32 - 2 * bh,
                [220, 38, 38],
                a,
            );
        }

        self.render_hud(sim, observer_id, fb);
    }

    fn render_hud(&self, sim: &Simulation, observer_id: usize, fb: &mut FrameBuffer) {
        let obs = &sim.agents[observer_id];
        let w = fb.width as i32;
        let h = fb.height as i32;
        let ink = [15, 18, 24];
        let border = [56, 66, 84];

        self.draw_minimap(sim, observer_id, fb, 8, 8);

        let sb = sim.scoreboard();
        let rank = sb.iter().position(|r| r.id == observer_id).unwrap_or(0) + 1;
        let rem = sim.remaining_time();
        let mins = (rem as u32) / 60;
        let secs = (rem as u32) % 60;
        let zone = sim.map.zone_at(obs.pos);

        let hdr_x = 124;
        let hdr_w = (w - 160 - hdr_x - 8).clamp(160, 224);
        fb.fill_rect_alpha(hdr_x, 8, hdr_w, 26, ink, 0.88);
        fb.stroke_rect(hdr_x, 8, hdr_w, 26, border);
        let top_line = format!(
            "{:02}:{:02} #{} K:{} D:{} HS:{}",
            mins, secs, rank, obs.stats.kills, obs.stats.deaths, obs.stats.headshots
        );
        fb.draw_text(hdr_x + 7, 13, &top_line, 1, [240, 244, 248]);
        let zc = zone.color();
        fb.fill_rect_alpha(hdr_x + 7, 23, 6, 6, zc, 1.0);
        fb.draw_text(hdr_x + 16, 23, zone.name(), 1, zc);
        if let Some(lead) = sb.first() {
            let lead_txt = format!("1ST {} {}", lead.name, lead.kills);
            let lx = hdr_x + hdr_w - (lead_txt.len() as i32) * 6 - 6;
            if lx > hdr_x + 82 {
                fb.draw_text(lx, 23, &lead_txt, 1, [245, 198, 72]);
            }
        }

        let kf_count = sim.killfeed.len().min(4);
        let kf_w = 152;
        let kf_x = w - kf_w - 8;
        for (idx, ev) in sim.killfeed.iter().rev().take(kf_count).enumerate() {
            let y = 8 + (idx as i32) * 16;
            let row_border = if ev.headshot { [245, 184, 52] } else { border };
            fb.fill_rect_alpha(kf_x, y, kf_w, 14, ink, 0.84);
            fb.stroke_rect(kf_x, y, kf_w, 14, row_border);
            let hs_tag = if ev.headshot { " HS" } else { "" };
            let txt = format!(
                "{} {}{} > {}",
                ev.killer_name,
                ev.weapon.spec().short_name,
                hs_tag,
                ev.victim_name
            );
            let col = if ev.headshot {
                [252, 214, 92]
            } else {
                [226, 232, 240]
            };
            fb.draw_text(kf_x + 5, y + 4, &txt, 1, col);
        }

        if obs.alive {
            let cx = w / 2;
            let cy = h / 2;
            let spread = obs
                .weapon
                .current_spread_deg(obs.speed_xz(), obs.crouching, !obs.grounded);
            let gap = (3.0 + spread * 2.2).clamp(3.0, 18.0) as i32;
            let len = 6;
            let xcol = [56, 248, 178];
            let dark = [12, 16, 22];

            fb.fill_rect_alpha(cx - gap - len - 1, cy - 1, len + 2, 3, dark, 0.85);
            fb.fill_rect_alpha(cx + gap - 1, cy - 1, len + 2, 3, dark, 0.85);
            fb.fill_rect_alpha(cx - 1, cy - gap - len - 1, 3, len + 2, dark, 0.85);
            fb.fill_rect_alpha(cx - 1, cy + gap - 1, 3, len + 2, dark, 0.85);

            fb.fill_rect_alpha(cx - gap - len, cy, len, 1, xcol, 1.0);
            fb.fill_rect_alpha(cx + gap + 1, cy, len, 1, xcol, 1.0);
            fb.fill_rect_alpha(cx, cy - gap - len, 1, len, xcol, 1.0);
            fb.fill_rect_alpha(cx, cy + gap + 1, 1, len, xcol, 1.0);
            fb.set_px(cx, cy, [255, 255, 255]);

            if obs.hitmarker_timer > 0.0 {
                let hc = if obs.hitmarker_headshot {
                    [255, 76, 68]
                } else {
                    [255, 255, 255]
                };
                let d = if obs.hitmarker_headshot { 9 } else { 6 };
                fb.draw_line(cx - d, cy - d, cx - 3, cy - 3, hc);
                fb.draw_line(cx + d, cy - d, cx + 3, cy - 3, hc);
                fb.draw_line(cx - d, cy + d, cx - 3, cy + 3, hc);
                fb.draw_line(cx + d, cy + d, cx + 3, cy + 3, hc);
            }

            if obs.headshot_banner_timer > 0.0 {
                let bw = 78;
                let bx = cx - bw / 2;
                let by = cy + 20;
                fb.fill_rect_alpha(bx, by, bw, 15, [48, 22, 16], 0.92);
                fb.stroke_rect(bx, by, bw, 15, [250, 194, 48]);
                fb.draw_text(bx + 15, by + 4, "HEADSHOT", 1, [255, 214, 72]);
            }
        } else {
            let bw = 240;
            let bh = 38;
            let bx = (w - bw) / 2;
            let by = (h - bh) / 2;
            fb.fill_rect_alpha(bx, by, bw, bh, [28, 14, 18], 0.92);
            fb.stroke_rect(bx, by, bw, bh, [239, 68, 68]);
            let killer = obs.last_killer_name.as_deref().unwrap_or("ENEMY");
            let hs = if obs.last_killer_headshot { " [HS]" } else { "" };
            let l1 = format!("ELIMINATED BY {}{}", killer, hs);
            let l2 = format!("RESPAWNING IN {:.1}S", obs.respawn_timer.max(0.0));
            fb.draw_text(bx + 12, by + 8, &l1, 1, [252, 165, 165]);
            fb.draw_text(bx + 12, by + 22, &l2, 1, [240, 244, 248]);
        }

        let bl_w = 176;
        let bl_h = 46;
        let bl_y = h - bl_h - 8;
        fb.fill_rect_alpha(8, bl_y, bl_w, bl_h, ink, 0.90);
        fb.stroke_rect(8, bl_y, bl_w, bl_h, obs.archetype.primary_rgb);
        fb.fill_rect_alpha(14, bl_y + 6, 8, 8, obs.archetype.primary_rgb, 1.0);
        let short_model: String = obs.model_label.chars().take(18).collect();
        let id_line = format!("{} - {}", obs.archetype.name, short_model.to_ascii_uppercase());
        fb.draw_text(26, bl_y + 6, &id_line, 1, [244, 247, 250]);
        let cost_line = format!(
            "${:.4} {}T",
            obs.stats.cost_usd, obs.stats.total_tokens
        );
        fb.draw_text(14, bl_y + 16, &cost_line, 1, [110, 231, 183]);

        let hp_pct = (obs.hp / 100.0).clamp(0.0, 1.0);
        let hp_col = if obs.hp > 50.0 {
            [34, 197, 94]
        } else if obs.hp > 25.0 {
            [245, 158, 11]
        } else {
            [239, 68, 68]
        };
        fb.draw_text(14, bl_y + 26, &format!("HP {:3}", obs.hp.ceil() as i32), 1, [232, 238, 244]);
        fb.fill_rect_alpha(54, bl_y + 27, 120, 5, [34, 40, 52], 1.0);
        fb.fill_rect_alpha(54, bl_y + 27, (120.0 * hp_pct) as i32, 5, hp_col, 1.0);

        let sh_pct = (obs.armor / 50.0).clamp(0.0, 1.0);
        fb.draw_text(14, bl_y + 36, &format!("AR {:3}", obs.armor.ceil() as i32), 1, [160, 212, 248]);
        fb.fill_rect_alpha(54, bl_y + 37, 120, 5, [34, 40, 52], 1.0);
        fb.fill_rect_alpha(54, bl_y + 37, (120.0 * sh_pct) as i32, 5, [56, 189, 248], 1.0);

        if sim.abilities_enabled {
            let ab_total_w = 158;
            let ab_x = (w - ab_total_w) / 2;
            let ab_y = h - 34;
            for slot in 0..2 {
                let bx = ab_x + (slot as i32) * 82;
                let kind = obs.archetype.abilities[slot];
                let cd = obs.ability_cooldowns[slot];
                let ready = cd <= 0.01;
                let bcol = if ready { kind.color() } else { border };
                fb.fill_rect_alpha(bx, ab_y, 76, 26, ink, 0.88);
                fb.stroke_rect(bx, ab_y, 76, 26, bcol);
                let label = format!("[{}] {}", slot + 1, kind.name());
                fb.draw_text(bx + 5, ab_y + 5, &label, 1, if ready { [248, 250, 252] } else { [148, 158, 174] });
                let status = if ready {
                    "READY".to_string()
                } else {
                    format!("{:.0}S", cd.ceil())
                };
                fb.draw_text(bx + 5, ab_y + 15, &status, 1, if ready { kind.color() } else { [180, 120, 120] });
            }
        } else {
            let dm_w = 148;
            let dm_x = (w - dm_w) / 2;
            let dm_y = h - 30;
            fb.fill_rect_alpha(dm_x, dm_y, dm_w, 22, ink, 0.88);
            fb.stroke_rect(dm_x, dm_y, dm_w, 22, border);
            let mv_tag = if !obs.grounded {
                "AIR"
            } else if obs.crouching {
                "CROUCH"
            } else if obs.walking {
                "WALK"
            } else {
                "RUN"
            };
            let dm_txt = format!("DM GUNPLAY | {}", mv_tag);
            fb.draw_text(dm_x + 8, dm_y + 7, &dm_txt, 1, [245, 200, 72]);
        }

        let br_w = 136;
        let br_h = 40;
        let br_x = w - br_w - 8;
        let br_y = h - br_h - 8;
        let spec = obs.weapon.kind.spec();
        fb.fill_rect_alpha(br_x, br_y, br_w, br_h, ink, 0.88);
        fb.stroke_rect(br_x, br_y, br_w, br_h, border);
        fb.draw_text(br_x + 8, br_y + 6, spec.name, 1, spec.accent_rgb);
        if obs.crouching {
            fb.draw_text(br_x + br_w - 42, br_y + 6, "CROUCH", 1, [245, 200, 72]);
        }
        if obs.weapon.is_reloading() {
            let pct = 1.0 - (obs.weapon.reload_timer / spec.reload_time).clamp(0.0, 1.0);
            fb.draw_text(br_x + 8, br_y + 18, "RELOADING", 1, [245, 198, 68]);
            fb.fill_rect_alpha(br_x + 8, br_y + 29, br_w - 16, 5, [34, 40, 52], 1.0);
            fb.fill_rect_alpha(
                br_x + 8,
                br_y + 29,
                ((br_w - 16) as f32 * pct) as i32,
                5,
                [245, 198, 68],
                1.0,
            );
        } else {
            let ammo_txt = format!("{:02} / {:02}", obs.weapon.ammo, obs.weapon.reserve);
            let acol = if obs.weapon.ammo <= (spec.mag_size / 4).max(1) {
                [248, 113, 113]
            } else {
                [244, 248, 252]
            };
            fb.draw_text(br_x + 8, br_y + 20, &ammo_txt, 2, acol);
        }
    }

    fn draw_minimap(&self, sim: &Simulation, observer_id: usize, fb: &mut FrameBuffer, ox: i32, oy: i32) {
        let mw = self.minimap_w;
        let mh = self.minimap_h;

        for y in 0..mh {
            for x in 0..mw {
                let sidx = (y * mw + x) * 3;
                let c = [
                    self.minimap_base[sidx],
                    self.minimap_base[sidx + 1],
                    self.minimap_base[sidx + 2],
                ];
                fb.blend_px(ox + x as i32, oy + y as i32, c, 0.90);
            }
        }
        fb.stroke_rect(ox - 1, oy - 1, mw as i32 + 2, mh as i32 + 2, [74, 88, 112]);

        let to_px = |p: Vec3| -> (i32, i32) {
            let mx = ox + ((p.x / sim.map.width) * (mw as f32 - 2.0)) as i32 + 1;
            let my = oy + ((p.z / sim.map.depth) * (mh as f32 - 2.0)) as i32 + 1;
            (mx, my)
        };

        for s in &sim.smokes {
            let (sx, sy) = to_px(s.center);
            let r = ((s.radius / sim.map.width) * mw as f32).max(2.0) as i32;
            fb.draw_disc(sx, sy, r, s.color, 0.65);
        }

        for r in &sim.recons {
            if r.owner_id == observer_id {
                let (rx, ry) = to_px(r.center);
                let rad = ((r.max_radius * (r.age / r.duration)) / sim.map.width * mw as f32) as i32;
                fb.draw_circle_outline_clipped(
                    rx,
                    ry,
                    rad.clamp(2, 42),
                    [72, 220, 255],
                    ox,
                    oy,
                    ox + mw as i32,
                    oy + mh as i32,
                );
            }
        }

        for other in &sim.agents {
            if other.id == observer_id || !other.alive {
                continue;
            }
            if sim.is_revealed_on_minimap(observer_id, other.id) {
                let (ex, ey) = to_px(other.pos);
                fb.fill_rect_alpha(ex - 2, ey - 2, 5, 5, [255, 255, 255], 1.0);
                fb.fill_rect_alpha(ex - 1, ey - 1, 3, 3, [239, 68, 68], 1.0);
            }
        }

        let obs = &sim.agents[observer_id];
        let (px, py) = to_px(obs.pos);
        let fwd = forward_xz_from_yaw(obs.yaw);
        let left_ang = obs.yaw - 0.55;
        let right_ang = obs.yaw + 0.55;
        let lf = forward_xz_from_yaw(left_ang);
        let rf = forward_xz_from_yaw(right_ang);
        fb.draw_line(
            px,
            py,
            px + (lf.x * 11.0) as i32,
            py + (lf.z * 11.0) as i32,
            [250, 224, 92],
        );
        fb.draw_line(
            px,
            py,
            px + (rf.x * 11.0) as i32,
            py + (rf.z * 11.0) as i32,
            [250, 224, 92],
        );
        fb.draw_line(
            px,
            py,
            px + (fwd.x * 9.0) as i32,
            py + (fwd.z * 9.0) as i32,
            [255, 255, 255],
        );
        fb.fill_rect_alpha(px - 2, py - 2, 5, 5, [255, 255, 255], 1.0);
        fb.fill_rect_alpha(px - 1, py - 1, 3, 3, obs.archetype.primary_rgb, 1.0);

        fb.draw_text(ox + 14, oy + 24, "A", 1, [252, 166, 114]);
        fb.draw_text(ox + 51, oy + 24, "B", 1, [126, 198, 252]);
        fb.draw_text(ox + 88, oy + 24, "C", 1, [120, 232, 174]);
        fb.draw_text(ox + 50, oy + 54, "M", 1, [242, 212, 126]);
        fb.draw_text(ox + 75, oy + 46, "G", 1, [222, 164, 114]);
    }
}

fn build_minimap_base(map: &HavenMap, mw: usize, mh: usize) -> Vec<u8> {
    let mut buf = vec![0u8; mw * mh * 3];
    for y in 0..mh {
        let wz = (y as f32 + 0.5) / (mh as f32) * map.depth;
        for x in 0..mw {
            let wx = (x as f32 + 0.5) / (mw as f32) * map.width;
            let zone = map.zone_at(Vec3::new(wx, 0.0, wz));
            let zc = zone.color();
            let mut c = [
                (18 + zc[0] as u16 / 6) as u8,
                (22 + zc[1] as u16 / 6) as u8,
                (28 + zc[2] as u16 / 6) as u8,
            ];
            for b in &map.boxes {
                if !b.solid {
                    continue;
                }
                if wx >= b.min.x && wx <= b.max.x && wz >= b.min.z && wz <= b.max.z {
                    c = match b.material {
                        MaterialKind::Wall => [102, 114, 134],
                        MaterialKind::Radianite => [66, 174, 152],
                        MaterialKind::Crate => [156, 128, 92],
                        MaterialKind::Platform => [138, 102, 78],
                        MaterialKind::AccentTrim => c,
                    };
                    break;
                }
            }
            let idx = (y * mw + x) * 3;
            buf[idx] = c[0];
            buf[idx + 1] = c[1];
            buf[idx + 2] = c[2];
        }
    }
    buf
}

fn render_sky_and_floor(
    fb: &mut FrameBuffer,
    map: &HavenMap,
    eye: Vec3,
    forward: Vec3,
    right: Vec3,
    cam_up: Vec3,
    focal: f32,
) {
    let w = fb.width;
    let h = fb.height;
    let half_w = w as f32 * 0.5;
    let half_h = h as f32 * 0.5;
    let inv_f = 1.0 / focal;

    for y in 0..h {
        let ny = (half_h - (y as f32 + 0.5)) * inv_f;
        let row_base = forward + cam_up * ny;
        let left_dir = row_base - right * (half_w * inv_f);
        let step_dir = right * inv_f;
        let sky_t = ((y as f32) / (h as f32)).clamp(0.0, 1.0);
        let sky_r = (58.0 + 178.0 * sky_t) as u8;
        let sky_g = (118.0 + 104.0 * sky_t) as u8;
        let sky_b = (196.0 + 28.0 * sky_t) as u8;

        let mut dir = left_dir;
        let row_idx = y * w;
        for x in 0..w {
            let idx = row_idx + x;
            let pidx = idx * 3;
            if dir.y < -1e-4 && eye.y > 0.01 {
                let t = -eye.y / dir.y;
                if t > 0.1 && t < 95.0 {
                    let wx = eye.x + dir.x * t;
                    let wz = eye.z + dir.z * t;
                    let zc = map.zone_at(Vec3::new(wx, 0.0, wz)).color();
                    let gx = (wx * 0.5).floor() as i32;
                    let gz = (wz * 0.5).floor() as i32;
                    let checker = if ((gx + gz) & 1) == 0 { 1.0 } else { 0.92 };
                    let frac_x = (wx * 0.5).fract().abs();
                    let frac_z = (wz * 0.5).fract().abs();
                    let grout = if frac_x < 0.04 || frac_z < 0.04 { 0.82 } else { 1.0 };
                    let shade = checker * grout;
                    let base_r = (76.0 + zc[0] as f32 * 0.24) * shade;
                    let base_g = (78.0 + zc[1] as f32 * 0.24) * shade;
                    let base_b = (82.0 + zc[2] as f32 * 0.24) * shade;
                    let fog = (t / 68.0).clamp(0.0, 0.72);
                    fb.rgb[pidx] = (base_r * (1.0 - fog) + 178.0 * fog) as u8;
                    fb.rgb[pidx + 1] = (base_g * (1.0 - fog) + 196.0 * fog) as u8;
                    fb.rgb[pidx + 2] = (base_b * (1.0 - fog) + 214.0 * fog) as u8;
                    fb.zbuf[idx] = t;
                    dir += step_dir;
                    continue;
                }
            }
            fb.rgb[pidx] = sky_r;
            fb.rgb[pidx + 1] = sky_g;
            fb.rgb[pidx + 2] = sky_b;
            fb.zbuf[idx] = f32::INFINITY;
            dir += step_dir;
        }
    }
}

fn push_box_tris(
    out: &mut Vec<WorldTri>,
    min: Vec3,
    max: Vec3,
    base: [u8; 3],
    edge_tint: [u8; 3],
    edge_width: f32,
) {
    let p000 = Vec3::new(min.x, min.y, min.z);
    let p100 = Vec3::new(max.x, min.y, min.z);
    let p110 = Vec3::new(max.x, max.y, min.z);
    let p010 = Vec3::new(min.x, max.y, min.z);
    let p001 = Vec3::new(min.x, min.y, max.z);
    let p101 = Vec3::new(max.x, min.y, max.z);
    let p111 = Vec3::new(max.x, max.y, max.z);
    let p011 = Vec3::new(min.x, max.y, max.z);

    let faces: [([Vec3; 4], f32); 6] = [
        ([p001, p101, p111, p011], 0.96),
        ([p100, p000, p010, p110], 0.78),
        ([p000, p001, p011, p010], 0.86),
        ([p101, p100, p110, p111], 0.92),
        ([p011, p111, p110, p010], 1.08),
        ([p000, p100, p101, p001], 0.62),
    ];

    for (q, shade) in faces {
        let col = scale_rgb(base, shade);
        let et = scale_rgb(edge_tint, shade);
        out.push(WorldTri {
            v: [q[0], q[1], q[2]],
            uv: [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0]],
            color: col,
            edge_tint: et,
            edge_width,
            cull_backface: true,
        });
        out.push(WorldTri {
            v: [q[0], q[2], q[3]],
            uv: [[0.0, 0.0], [1.0, 1.0], [0.0, 1.0]],
            color: col,
            edge_tint: et,
            edge_width,
            cull_backface: true,
        });
    }
}

fn push_oriented_box(
    out: &mut Vec<WorldTri>,
    center: Vec3,
    half: Vec3,
    yaw: f32,
    color: [u8; 3],
    edge_tint: [u8; 3],
    edge_w: f32,
) {
    let fwd = forward_xz_from_yaw(yaw);
    let right = right_from_yaw(yaw);
    let up = Vec3::new(0.0, 1.0, 0.0);

    let pt = |sx: f32, sy: f32, sz: f32| {
        center + right * (sx * half.x) + up * (sy * half.y) + fwd * (sz * half.z)
    };

    let p000 = pt(-1.0, -1.0, -1.0);
    let p100 = pt(1.0, -1.0, -1.0);
    let p110 = pt(1.0, 1.0, -1.0);
    let p010 = pt(-1.0, 1.0, -1.0);
    let p001 = pt(-1.0, -1.0, 1.0);
    let p101 = pt(1.0, -1.0, 1.0);
    let p111 = pt(1.0, 1.0, 1.0);
    let p011 = pt(-1.0, 1.0, 1.0);

    let faces: [([Vec3; 4], f32); 6] = [
        ([p001, p101, p111, p011], 1.02),
        ([p100, p000, p010, p110], 0.80),
        ([p000, p001, p011, p010], 0.90),
        ([p101, p100, p110, p111], 0.94),
        ([p011, p111, p110, p010], 1.08),
        ([p000, p100, p101, p001], 0.68),
    ];

    for (q, shade) in faces {
        let col = scale_rgb(color, shade);
        let et = scale_rgb(edge_tint, shade);
        out.push(WorldTri {
            v: [q[0], q[1], q[2]],
            uv: [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0]],
            color: col,
            edge_tint: et,
            edge_width: edge_w,
            cull_backface: true,
        });
        out.push(WorldTri {
            v: [q[0], q[2], q[3]],
            uv: [[0.0, 0.0], [1.0, 1.0], [0.0, 1.0]],
            color: col,
            edge_tint: et,
            edge_width: edge_w,
            cull_backface: true,
        });
    }
}

fn push_agent_tris(out: &mut Vec<WorldTri>, agent: &AgentState) {
    let p = agent.pos;
    let yaw = agent.yaw;
    let dying = !agent.alive;
    let primary = if dying { [255, 86, 72] } else { agent.archetype.primary_rgb };
    let accent = if dying { [255, 224, 96] } else { agent.archetype.accent_rgb };
    let visor = if dying { [255, 255, 220] } else { agent.archetype.visor_rgb };
    let enemy_rim = if dying { [255, 220, 64] } else { [248, 68, 68] };

    let leg_h = if agent.crouching { 0.42 } else { 0.68 };
    let torso_h = if agent.crouching { 0.56 } else { 0.72 };
    let leg_y = p.y + leg_h * 0.5;
    let torso_y = p.y + leg_h + torso_h * 0.5;
    let head_c = agent.head_center();

    let right = right_from_yaw(yaw);
    let fwd = forward_xz_from_yaw(yaw);

    push_oriented_box(
        out,
        Vec3::new(p.x, leg_y, p.z) - right * 0.14,
        Vec3::new(0.11, leg_h * 0.5, 0.13),
        yaw,
        [36, 40, 50],
        enemy_rim,
        0.08,
    );
    push_oriented_box(
        out,
        Vec3::new(p.x, leg_y, p.z) + right * 0.14,
        Vec3::new(0.11, leg_h * 0.5, 0.13),
        yaw,
        [36, 40, 50],
        enemy_rim,
        0.08,
    );

    push_oriented_box(
        out,
        Vec3::new(p.x, torso_y, p.z),
        Vec3::new(0.28, torso_h * 0.5, 0.18),
        yaw,
        primary,
        enemy_rim,
        0.09,
    );

    push_oriented_box(
        out,
        Vec3::new(p.x, torso_y + 0.04, p.z) + fwd * 0.14,
        Vec3::new(0.18, torso_h * 0.30, 0.07),
        yaw,
        accent,
        enemy_rim,
        0.06,
    );

    push_oriented_box(
        out,
        head_c,
        Vec3::new(0.19, 0.20, 0.19),
        yaw,
        [244, 240, 232],
        [255, 62, 62],
        0.12,
    );
    push_oriented_box(
        out,
        head_c + fwd * 0.17 + Vec3::new(0.0, 0.02, 0.0),
        Vec3::new(0.15, 0.06, 0.05),
        yaw,
        visor,
        visor,
        0.0,
    );

    let gun_pos = Vec3::new(p.x, torso_y + 0.10, p.z) + right * 0.28 + fwd * 0.36;
    push_oriented_box(
        out,
        gun_pos,
        Vec3::new(0.06, 0.07, 0.34),
        yaw,
        [32, 36, 44],
        agent.weapon.kind.spec().accent_rgb,
        0.14,
    );

    match agent.archetype.silhouette {
        SilhouetteKind::Crest => {
            push_oriented_box(
                out,
                head_c + Vec3::new(0.0, 0.26, 0.0) - fwd * 0.04,
                Vec3::new(0.05, 0.14, 0.18),
                yaw,
                primary,
                accent,
                0.08,
            );
        }
        SilhouetteKind::Pauldrons => {
            push_oriented_box(
                out,
                Vec3::new(p.x, torso_y + torso_h * 0.34, p.z) - right * 0.36,
                Vec3::new(0.14, 0.13, 0.20),
                yaw,
                primary,
                enemy_rim,
                0.08,
            );
            push_oriented_box(
                out,
                Vec3::new(p.x, torso_y + torso_h * 0.34, p.z) + right * 0.36,
                Vec3::new(0.14, 0.13, 0.20),
                yaw,
                primary,
                enemy_rim,
                0.08,
            );
        }
        SilhouetteKind::Antenna => {
            push_oriented_box(
                out,
                Vec3::new(p.x, torso_y + torso_h * 0.65, p.z) - right * 0.20 - fwd * 0.14,
                Vec3::new(0.03, 0.34, 0.03),
                yaw,
                [110, 232, 255],
                accent,
                0.0,
            );
        }
        SilhouetteKind::Hood => {
            push_oriented_box(
                out,
                head_c + Vec3::new(0.0, 0.08, 0.0) - fwd * 0.07,
                Vec3::new(0.25, 0.24, 0.20),
                yaw,
                primary,
                accent,
                0.08,
            );
        }
        SilhouetteKind::Halo => {
            push_oriented_box(
                out,
                head_c + Vec3::new(0.0, 0.30, 0.0),
                Vec3::new(0.24, 0.04, 0.24),
                yaw,
                [110, 252, 182],
                accent,
                0.0,
            );
        }
    }
}

fn push_octa_sphere(out: &mut Vec<WorldTri>, c: Vec3, r: f32, col: [u8; 3]) {
    let px = c + Vec3::new(r, 0.0, 0.0);
    let nx = c - Vec3::new(r, 0.0, 0.0);
    let py = c + Vec3::new(0.0, r, 0.0);
    let ny = c - Vec3::new(0.0, r, 0.0);
    let pz = c + Vec3::new(0.0, 0.0, r);
    let nz = c - Vec3::new(0.0, 0.0, r);

    let faces = [
        ([py, pz, px], 1.06),
        ([py, px, nz], 0.96),
        ([py, nz, nx], 0.88),
        ([py, nx, pz], 0.98),
        ([ny, px, pz], 0.78),
        ([ny, nz, px], 0.70),
        ([ny, nx, nz], 0.64),
        ([ny, pz, nx], 0.72),
    ];
    let dark = scale_rgb(col, 0.72);
    for (v, s) in faces {
        out.push(WorldTri {
            v,
            uv: [[0.5, 0.0], [0.0, 1.0], [1.0, 1.0]],
            color: scale_rgb(col, s),
            edge_tint: scale_rgb(dark, s),
            edge_width: 0.04,
            cull_backface: false,
        });
    }
}

fn render_viewmodel(fb: &mut FrameBuffer, obs: &AgentState, focal: f32) {
    let spec = obs.weapon.kind.spec();
    let kick = obs.weapon.recoil_kick_visual;
    let reload_dip = if obs.weapon.is_reloading() { 0.16 } else { 0.0 };
    let body_len = match obs.weapon.kind {
        WeaponKind::Operator => 0.78,
        WeaponKind::Phantom => 0.64,
        WeaponKind::Vandal => 0.58,
        WeaponKind::Spectre => 0.48,
        WeaponKind::Sheriff => 0.36,
        WeaponKind::Knife => 0.28,
    };

    let base_x = 0.25;
    let base_y = -0.22 - reload_dip + kick * 0.03;
    let base_z = 0.42 - kick * 0.08;

    let mut tris = Vec::with_capacity(36);
    push_box_tris(
        &mut tris,
        Vec3::new(base_x - 0.045, base_y - 0.045, base_z),
        Vec3::new(base_x + 0.045, base_y + 0.045, base_z + body_len),
        [34, 40, 50],
        spec.accent_rgb,
        0.10,
    );
    push_box_tris(
        &mut tris,
        Vec3::new(base_x - 0.032, base_y + 0.045, base_z + 0.08),
        Vec3::new(base_x + 0.032, base_y + 0.072, base_z + body_len * 0.68),
        spec.accent_rgb,
        [24, 28, 36],
        0.08,
    );
    if obs.weapon.kind == WeaponKind::Operator {
        push_box_tris(
            &mut tris,
            Vec3::new(base_x - 0.028, base_y + 0.072, base_z + 0.12),
            Vec3::new(base_x + 0.028, base_y + 0.125, base_z + 0.42),
            [24, 28, 36],
            [242, 198, 65],
            0.08,
        );
    }

    for tri in &tris {
        raster_cam_tri(fb, tri, focal, false);
    }

    if obs.muzzle_flash_timer > 0.0 {
        let mz = base_z + body_len + 0.05;
        let sx = (fb.width as f32 * 0.5 + (base_x / mz) * focal) as i32;
        let sy = (fb.height as f32 * 0.5 - ((base_y + 0.02) / mz) * focal) as i32;
        fb.draw_disc(sx, sy, 14, [255, 224, 96], 0.85);
        fb.draw_disc(sx, sy, 7, [255, 255, 232], 0.95);
    }
}

fn draw_world_segment(
    fb: &mut FrameBuffer,
    a: Vec3,
    b: Vec3,
    color: [u8; 3],
    eye: Vec3,
    forward: Vec3,
    right: Vec3,
    cam_up: Vec3,
    focal: f32,
) {
    let mut ca = to_cam(a, eye, forward, right, cam_up);
    let mut cb = to_cam(b, eye, forward, right, cam_up);
    let z_near = 0.18;
    if ca.z < z_near && cb.z < z_near {
        return;
    }
    if ca.z < z_near {
        let t = (z_near - ca.z) / (cb.z - ca.z);
        ca = ca.lerp(cb, t);
    } else if cb.z < z_near {
        let t = (z_near - cb.z) / (ca.z - cb.z);
        cb = cb.lerp(ca, t);
    }
    let hw = fb.width as f32 * 0.5;
    let hh = fb.height as f32 * 0.5;
    let x0 = (hw + (ca.x / ca.z) * focal) as i32;
    let y0 = (hh - (ca.y / ca.z) * focal) as i32;
    let x1 = (hw + (cb.x / cb.z) * focal) as i32;
    let y1 = (hh - (cb.y / cb.z) * focal) as i32;
    let steps = (x1 - x0).abs().max((y1 - y0).abs()).clamp(1, 320);
    for s in 0..=steps {
        let t = s as f32 / steps as f32;
        let x = x0 + ((x1 - x0) as f32 * t) as i32;
        let y = y0 + ((y1 - y0) as f32 * t) as i32;
        if x < 0 || y < 0 || x >= fb.width as i32 || y >= fb.height as i32 {
            continue;
        }
        let z = ca.z + (cb.z - ca.z) * t;
        let idx = (y as usize) * fb.width + (x as usize);
        if z < fb.zbuf[idx] + 0.05 {
            fb.set_px(x, y, color);
        }
    }
}

#[inline]
fn to_cam(p: Vec3, eye: Vec3, forward: Vec3, right: Vec3, cam_up: Vec3) -> Vec3 {
    let rel = p - eye;
    Vec3::new(rel.dot(right), rel.dot(cam_up), rel.dot(forward))
}

fn raster_world_tri(
    fb: &mut FrameBuffer,
    tri: &WorldTri,
    eye: Vec3,
    forward: Vec3,
    right: Vec3,
    cam_up: Vec3,
    focal: f32,
    use_zbuf: bool,
) {
    if tri.cull_backface {
        let n = (tri.v[1] - tri.v[0]).cross(tri.v[2] - tri.v[0]);
        if n.dot(eye - tri.v[0]) <= 0.0 {
            return;
        }
    }
    let cv = [
        CamVert {
            p: to_cam(tri.v[0], eye, forward, right, cam_up),
            uv: tri.uv[0],
        },
        CamVert {
            p: to_cam(tri.v[1], eye, forward, right, cam_up),
            uv: tri.uv[1],
        },
        CamVert {
            p: to_cam(tri.v[2], eye, forward, right, cam_up),
            uv: tri.uv[2],
        },
    ];
    if cv[0].p.z < 0.16 && cv[1].p.z < 0.16 && cv[2].p.z < 0.16 {
        return;
    }
    raster_clipped(fb, cv, tri.color, tri.edge_tint, tri.edge_width, focal, use_zbuf);
}

fn raster_cam_tri(fb: &mut FrameBuffer, tri: &WorldTri, focal: f32, use_zbuf: bool) {
    let cv = [
        CamVert {
            p: tri.v[0],
            uv: tri.uv[0],
        },
        CamVert {
            p: tri.v[1],
            uv: tri.uv[1],
        },
        CamVert {
            p: tri.v[2],
            uv: tri.uv[2],
        },
    ];
    raster_clipped(fb, cv, tri.color, tri.edge_tint, tri.edge_width, focal, use_zbuf);
}

fn raster_clipped(
    fb: &mut FrameBuffer,
    verts: [CamVert; 3],
    color: [u8; 3],
    edge_tint: [u8; 3],
    edge_width: f32,
    focal: f32,
    use_zbuf: bool,
) {
    let z_near = 0.16;
    let mut inside = [verts[0]; 4];
    let mut n_in = 0;

    for i in 0..3 {
        let a = verts[i];
        let b = verts[(i + 1) % 3];
        let a_in = a.p.z >= z_near;
        let b_in = b.p.z >= z_near;
        if a_in {
            inside[n_in] = a;
            n_in += 1;
        }
        if a_in != b_in {
            let t = (z_near - a.p.z) / (b.p.z - a.p.z);
            inside[n_in] = CamVert {
                p: a.p.lerp(b.p, t),
                uv: [
                    a.uv[0] + (b.uv[0] - a.uv[0]) * t,
                    a.uv[1] + (b.uv[1] - a.uv[1]) * t,
                ],
            };
            n_in += 1;
        }
    }

    if n_in < 3 {
        return;
    }

    raster_screen_tri(
        fb,
        [inside[0], inside[1], inside[2]],
        color,
        edge_tint,
        edge_width,
        focal,
        use_zbuf,
    );
    if n_in == 4 {
        raster_screen_tri(
            fb,
            [inside[0], inside[2], inside[3]],
            color,
            edge_tint,
            edge_width,
            focal,
            use_zbuf,
        );
    }
}

fn raster_screen_tri(
    fb: &mut FrameBuffer,
    v: [CamVert; 3],
    color: [u8; 3],
    edge_tint: [u8; 3],
    edge_width: f32,
    focal: f32,
    use_zbuf: bool,
) {
    let w = fb.width as f32;
    let h = fb.height as f32;
    let hw = w * 0.5;
    let hh = h * 0.5;

    let iz0 = 1.0 / v[0].p.z;
    let iz1 = 1.0 / v[1].p.z;
    let iz2 = 1.0 / v[2].p.z;

    let sx0 = hw + v[0].p.x * iz0 * focal;
    let sy0 = hh - v[0].p.y * iz0 * focal;
    let sx1 = hw + v[1].p.x * iz1 * focal;
    let sy1 = hh - v[1].p.y * iz1 * focal;
    let sx2 = hw + v[2].p.x * iz2 * focal;
    let sy2 = hh - v[2].p.y * iz2 * focal;

    let area = (sx1 - sx0) * (sy2 - sy0) - (sy1 - sy0) * (sx2 - sx0);
    if area.abs() < 0.25 {
        return;
    }

    let min_x = sx0.min(sx1).min(sx2).floor().max(0.0) as i32;
    let max_x = sx0.max(sx1).max(sx2).ceil().min(w - 1.0) as i32;
    let min_y = sy0.min(sy1).min(sy2).floor().max(0.0) as i32;
    let max_y = sy0.max(sy1).max(sy2).ceil().min(h - 1.0) as i32;
    if min_x > max_x || min_y > max_y {
        return;
    }

    let inv_area = 1.0 / area;
    let u0z = v[0].uv[0] * iz0;
    let u1z = v[1].uv[0] * iz1;
    let u2z = v[2].uv[0] * iz2;
    let v0z = v[0].uv[1] * iz0;
    let v1z = v[1].uv[1] * iz1;
    let v2z = v[2].uv[1] * iz2;

    let check_edges = edge_width > 0.001;
    let hi_e = 1.0 - edge_width;

    let dw0_dx = (sy1 - sy2) * inv_area;
    let dw0_dy = (sx2 - sx1) * inv_area;
    let dw1_dx = (sy2 - sy0) * inv_area;
    let dw1_dy = (sx0 - sx2) * inv_area;

    let start_fx = min_x as f32 + 0.5;
    let start_fy = min_y as f32 + 0.5;
    let mut row_w0 = ((sx1 - start_fx) * (sy2 - start_fy) - (sy1 - start_fy) * (sx2 - start_fx)) * inv_area;
    let mut row_w1 = ((sx2 - start_fx) * (sy0 - start_fy) - (sy2 - start_fy) * (sx0 - start_fx)) * inv_area;

    for py in min_y..=max_y {
        let row_idx = (py as usize) * fb.width;
        let mut w0 = row_w0;
        let mut w1 = row_w1;
        for px in min_x..=max_x {
            let w2 = 1.0 - w0 - w1;
            if w0 >= -1e-4 && w1 >= -1e-4 && w2 >= -1e-4 {
                let inv_z = w0 * iz0 + w1 * iz1 + w2 * iz2;
                if inv_z > 1e-6 {
                    let z = 1.0 / inv_z;
                    let idx = row_idx + (px as usize);
                    if !use_zbuf || z < fb.zbuf[idx] {
                        if use_zbuf {
                            fb.zbuf[idx] = z;
                        }
                        let mut c = color;
                        if check_edges {
                            let uu = (w0 * u0z + w1 * u1z + w2 * u2z) * z;
                            let vv = (w0 * v0z + w1 * v1z + w2 * v2z) * z;
                            if uu < edge_width || uu > hi_e || vv < edge_width || vv > hi_e {
                                c = edge_tint;
                            }
                        }
                        let pidx = idx * 3;
                        if use_zbuf {
                            let fog = (z / 68.0).clamp(0.0, 0.72);
                            let inv_f = 1.0 - fog;
                            fb.rgb[pidx] = (c[0] as f32 * inv_f + 178.0 * fog) as u8;
                            fb.rgb[pidx + 1] = (c[1] as f32 * inv_f + 196.0 * fog) as u8;
                            fb.rgb[pidx + 2] = (c[2] as f32 * inv_f + 214.0 * fog) as u8;
                        } else {
                            fb.rgb[pidx] = c[0];
                            fb.rgb[pidx + 1] = c[1];
                            fb.rgb[pidx + 2] = c[2];
                        }
                    }
                }
            }
            w0 += dw0_dx;
            w1 += dw1_dx;
        }
        row_w0 += dw0_dy;
        row_w1 += dw1_dy;
    }
}

#[inline]
fn scale_rgb(c: [u8; 3], s: f32) -> [u8; 3] {
    [
        (c[0] as f32 * s).clamp(0.0, 255.0) as u8,
        (c[1] as f32 * s).clamp(0.0, 255.0) as u8,
        (c[2] as f32 * s).clamp(0.0, 255.0) as u8,
    ]
}
