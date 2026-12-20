use std::io::{Read, Write};
use std::net::TcpStream;
use std::thread;
use std::time::{Duration, Instant};
use fpsbench::controller::{parse_action_from_text, AgentController, BotController};
use fpsbench::map::{HavenMap, ZoneId};
use fpsbench::math::Vec3;
use fpsbench::recorder::SpectatorHub;
use fpsbench::render::{FrameBuffer, Renderer};
use fpsbench::sim::{AgentAction, Simulation};
use fpsbench::two_brain::{
    parse_and_apply_s2_patch, PeekStyle, S1HarnessConfig, S2Backend, S2Settings, TacticalContext,
    TwoBrainController,
};
use fpsbench::weapon::WeaponKind;

#[test]
fn haven_map_zones_and_spawns_valid() {
    let map = HavenMap::build();
    assert_eq!(map.zone_at(Vec3::new(10.0, 0.0, 16.0)), ZoneId::ASite);
    assert_eq!(map.zone_at(Vec3::new(30.0, 0.0, 16.0)), ZoneId::BSite);
    assert_eq!(map.zone_at(Vec3::new(49.0, 0.0, 16.0)), ZoneId::CSite);
    assert_eq!(map.zone_at(Vec3::new(30.0, 0.0, 30.0)), ZoneId::Mid);
    assert_eq!(map.zone_at(Vec3::new(44.0, 0.0, 26.0)), ZoneId::Garage);
    assert_eq!(map.zone_at(Vec3::new(4.5, 0.0, 30.0)), ZoneId::ALong);
    assert_eq!(map.zone_at(Vec3::new(55.0, 0.0, 30.0)), ZoneId::CLong);

    for (idx, sp) in map.spawns.iter().enumerate() {
        assert!(
            !map.collides_circle(sp.pos.x, sp.pos.z, sp.pos.y, 0.42),
            "spawn {} collides with geometry",
            idx
        );
    }
}

#[test]
fn headshot_and_body_hitbox_damage() {
    let mut sim = Simulation::new(2, 60.0, 20, 7);
    sim.agents[0].pos = Vec3::new(5.0, 0.0, 18.0);
    sim.agents[0].yaw = 0.0;
    sim.agents[0].pitch = 0.0;
    sim.agents[0].spawn_shield_timer = 0.0;
    sim.agents[0].weapon = fpsbench::weapon::WeaponState::new(WeaponKind::Vandal);

    sim.agents[1].pos = Vec3::new(5.0, 0.0, 24.0);
    sim.agents[1].yaw = std::f32::consts::PI;
    sim.agents[1].pitch = 0.0;
    sim.agents[1].spawn_shield_timer = 0.0;

    let to_body = Vec3::new(5.0, 1.0, 24.0) - sim.agents[0].eye_pos();
    let horiz_b = (to_body.x * to_body.x + to_body.z * to_body.z).sqrt();
    sim.agents[0].yaw = to_body.x.atan2(to_body.z);
    sim.agents[0].pitch = (to_body.y / horiz_b).atan();

    let body_act = AgentAction {
        shoot: true,
        crouch: false,
        ..AgentAction::default()
    };
    let body_log = sim.step(&[body_act, AgentAction::default()]);
    assert!(body_log.new_kills.is_empty());
    assert!(sim.agents[1].alive);
    assert!(sim.agents[1].hp + sim.agents[1].armor < 150.0);

    for _ in 0..10 {
        let _ = sim.step(&[AgentAction::default(), AgentAction::default()]);
    }

    let to_head = sim.agents[1].head_center() - sim.agents[0].eye_pos();
    let horiz = (to_head.x * to_head.x + to_head.z * to_head.z).sqrt();
    sim.agents[0].yaw = to_head.x.atan2(to_head.z);
    sim.agents[0].pitch = (to_head.y / horiz).atan();

    let shoot_act = AgentAction {
        shoot: true,
        crouch: false,
        ..AgentAction::default()
    };
    let log = sim.step(&[shoot_act, AgentAction::default()]);
    assert_eq!(log.new_kills.len(), 1);
    assert!(log.new_kills[0].headshot);
    assert_eq!(sim.agents[0].stats.headshots, 1);
    assert_eq!(sim.agents[0].stats.kills, 1);
    assert!(!sim.agents[1].alive);
}

#[test]
fn wall_blocks_bullets_and_los() {
    let mut sim = Simulation::new(2, 60.0, 20, 11);
    sim.agents[0].pos = Vec3::new(16.0, 0.0, 28.0);
    sim.agents[1].pos = Vec3::new(26.0, 0.0, 28.0);
    sim.agents[0].spawn_shield_timer = 0.0;
    sim.agents[1].spawn_shield_timer = 0.0;
    assert!(!sim.can_see(0, 1));

    sim.agents[0].yaw = std::f32::consts::FRAC_PI_2;
    sim.agents[0].pitch = 0.0;
    let act = AgentAction {
        shoot: true,
        ..AgentAction::default()
    };
    let log = sim.step(&[act, AgentAction::default()]);
    assert!(log.new_kills.is_empty());
    assert_eq!(sim.agents[1].hp, 100.0);
}

#[test]
fn abilities_and_weapon_switch_work() {
    let mut sim = Simulation::new(5, 60.0, 20, 19);
    sim.abilities_enabled = true;
    for a in &mut sim.agents {
        a.spawn_shield_timer = 0.0;
    }
    let start_pos = sim.agents[0].pos;
    let mut actions = vec![AgentAction::default(); 5];
    actions[0].cast_ability = Some(1);
    actions[0].switch_weapon = Some("Phantom".to_string());
    actions[3].cast_ability = Some(1);
    let _ = sim.step(&actions);
    let _ = sim.step(&vec![AgentAction::default(); 5]);

    assert_eq!(sim.agents[0].weapon.kind, WeaponKind::Phantom);
    assert!(sim.agents[0].pos.dist_xz(start_pos) > 0.3);
    assert!(!sim.smokes.is_empty());
}

#[test]
fn action_parser_handles_fenced_and_loose_json() {
    let raw = "```json\n{\"move_forward\": \"W\", \"move_right\": -0.5, \"yaw_delta\": 12.5, \"pitch_delta\": -2, \"shoot\": true, \"cast_ability\": \"1\", \"switch_weapon\": \"Operator\"}\n```";
    let act = parse_action_from_text(raw).expect("valid action");
    assert_eq!(act.move_forward, 1.0);
    assert_eq!(act.move_right, -0.5);
    assert_eq!(act.yaw_delta, 12.5);
    assert_eq!(act.pitch_delta, -2.0);
    assert!(act.shoot);
    assert_eq!(act.cast_ability, Some(1));
    assert_eq!(act.switch_weapon.as_deref(), Some("Operator"));
}

#[test]
fn bot_deathmatch_produces_kills_headshots_and_valid_povs() {
    let mut sim = Simulation::new(5, 18.0, 20, 42);
    let renderer = Renderer::new(&sim.map);
    let mut bots: Vec<BotController> = (0..5)
        .map(|i| BotController::new(42 + i as u64 * 997, (i * 4) % 20))
        .collect();

    while !sim.is_finished() {
        let actions: Vec<AgentAction> = (0..5).map(|i| bots[i].decide(&sim, i, None)).collect();
        let _ = sim.step(&actions);
    }

    let sb = sim.scoreboard();
    let total_kills: u32 = sb.iter().map(|r| r.kills).sum();
    let total_hs: u32 = sb.iter().map(|r| r.headshots).sum();
    assert!(total_kills >= 3, "expected >=3 kills, got {}", total_kills);
    assert!(total_hs >= 1, "expected >=1 headshot, got {}", total_hs);

    let mut fb = FrameBuffer::new(320, 180);
    renderer.render_pov(&sim, 0, &mut fb);
    let jpg = fb.encode_jpeg(72);
    let png = fb.encode_png();
    assert!(jpg.len() > 1000);
    assert!(png.len() > 1000);
}

#[test]
fn s2_patch_parser_clamps_and_diffs_safely() {
    let base_cfg = S1HarnessConfig::default();
    let base_ctx = TacticalContext::default();
    let raw = "```json\n{\"aggression\": 2.5, \"preferred_range\": 1.0, \"strafe_cadence\": 0.1, \"burst_vs_tap_dist\": 99.0, \"peek_style\": \"Hold\", \"retreat_hp\": 120.0, \"preaim_sensitivity\": 9.0, \"aim_head_bias\": 0.99, \"zone_preference\": \"Mid\", \"weapon_choice\": \"Phantom\", \"active_directive\": \"HOLD_MID_TAP\", \"focus_enemy\": \"sol\", \"avoid_zone\": \"A Long\", \"rationale\": \"Lock mid with Phantom\"}\n```";
    let (cfg, ctx, diffs) = parse_and_apply_s2_patch(&base_cfg, &base_ctx, raw).expect("valid patch");
    assert_eq!(cfg.aggression, 1.0);
    assert_eq!(cfg.preferred_range, 5.0);
    assert_eq!(cfg.strafe_cadence, 0.25);
    assert_eq!(cfg.burst_vs_tap_dist, 30.0);
    assert_eq!(cfg.peek_style, PeekStyle::Hold);
    assert_eq!(cfg.retreat_hp, 85.0);
    assert_eq!(cfg.preaim_sensitivity, 1.5);
    assert_eq!(cfg.aim_head_bias, 0.98);
    assert_eq!(cfg.zone_preference, Some(ZoneId::Mid));
    assert_eq!(cfg.weapon_choice, Some(WeaponKind::Phantom));
    assert_eq!(ctx.active_directive, "HOLD_MID_TAP");
    assert_eq!(ctx.focus_enemy.as_deref(), Some("SOL"));
    assert_eq!(ctx.avoid_zone, Some(ZoneId::ALong));
    assert_eq!(ctx.rationale, "Lock mid with Phantom");
    assert!(diffs.len() >= 10);

    let reset_raw = "{\"zone_preference\": null, \"weapon_choice\": \"none\", \"avoid_zone\": null, \"peek_style\": \"invalid_style\"}";
    let (cfg2, ctx2, _) = parse_and_apply_s2_patch(&cfg, &ctx, reset_raw).expect("reset patch");
    assert_eq!(cfg2.zone_preference, None);
    assert_eq!(cfg2.weapon_choice, None);
    assert_eq!(ctx2.avoid_zone, None);
    assert_eq!(cfg2.peek_style, PeekStyle::Hold);
}

#[test]
fn two_brain_async_hotswap_and_nonblocking_s1() {
    let mut sim = Simulation::new(5, 22.0, 20, 101);
    let mock_json = "{\"aggression\": 0.85, \"peek_style\": \"Crouch\", \"weapon_choice\": \"Phantom\", \"zone_preference\": \"Mid\", \"active_directive\": \"PUSH_MID_PHANTOM\", \"rationale\": \"Switch to Phantom and contest Mid\"}".to_string();
    let mut tb = TwoBrainController::new(
        0,
        101 + 7919,
        0,
        S1HarnessConfig::default(),
        S2Settings {
            backend: S2Backend::Mock {
                responses: vec![mock_json],
                delay_ms: 80,
            },
            interval_secs: 6.0,
            min_cooldown_secs: 3.0,
            memory_window: 6,
            log_path: None,
            verbose: false,
        },
    );
    let mut bots: Vec<BotController> = (1..5)
        .map(|i| BotController::new(101 + (i as u64 + 1) * 7919, (i * 4) % 20))
        .collect();

    let mut total_s1_decide_us = 0u128;
    let mut s1_ticks = 0u128;
    while !sim.is_finished() {
        let t0 = Instant::now();
        let a0 = tb.decide(&sim, 0, None);
        total_s1_decide_us += t0.elapsed().as_micros();
        s1_ticks += 1;
        let mut actions = Vec::with_capacity(5);
        actions.push(a0);
        for (idx, b) in bots.iter_mut().enumerate() {
            actions.push(b.decide(&sim, idx + 1, None));
        }
        let _ = sim.step(&actions);
        if sim.tick % 40 == 0 {
            thread::sleep(Duration::from_millis(95));
        }
    }
    tb.finish_controller();

    let view = tb.two_brain_view().expect("two_brain_view");
    assert!(view.stats.valid_reconfigs >= 1, "expected >=1 valid reconfig");
    assert!(view.version >= 1, "expected version >= 1");
    assert_eq!(view.config.peek_style, PeekStyle::Crouch);
    assert_eq!(view.config.weapon_choice, Some(WeaponKind::Phantom));
    assert_eq!(view.context.active_directive, "PUSH_MID_PHANTOM");
    assert!(!view.recent_decisions.is_empty());
    let avg_s1_us = total_s1_decide_us / s1_ticks.max(1);
    assert!(
        avg_s1_us < 1_000,
        "S1 decide() average stalled: {}us",
        avg_s1_us
    );
}

#[test]
fn spectator_api_state_exposes_two_brain_view() {
    let sim = Simulation::new(2, 30.0, 20, 77);
    let tb = TwoBrainController::new(
        0,
        77,
        0,
        S1HarnessConfig::default(),
        S2Settings::default(),
    );
    let view = tb.two_brain_view().expect("two_brain_view");
    let hub = SpectatorHub::new(2);
    hub.set_map(&sim.map);
    hub.publish_state(&sim, 60.0, &[view]);

    let port = hub.spawn_http_server(0).expect("bind spectator port");
    thread::sleep(Duration::from_millis(30));

    let mut stream = TcpStream::connect(("127.0.0.1", port)).expect("connect");
    stream
        .write_all(b"GET /api/state HTTP/1.1\r\nHost: localhost\r\n\r\n")
        .expect("write req");
    let mut resp = String::new();
    stream.read_to_string(&mut resp).expect("read resp");
    let body = resp.split("\r\n\r\n").nth(1).unwrap_or("");
    let json: serde_json::Value = serde_json::from_str(body).expect("valid state json");
    let tb_arr = json["two_brain"].as_array().expect("two_brain array");
    assert_eq!(tb_arr.len(), 1);
    assert_eq!(tb_arr[0]["context"]["active_directive"], "BALANCED_ROAM");
    assert!(tb_arr[0]["config"]["aggression"].as_f64().is_some());
    assert_eq!(json["abilities_enabled"], false);

    let mut map_stream = TcpStream::connect(("127.0.0.1", port)).expect("connect map");
    map_stream
        .write_all(b"GET /api/map HTTP/1.1\r\nHost: localhost\r\n\r\n")
        .expect("write map req");
    let mut map_resp = String::new();
    map_stream.read_to_string(&mut map_resp).expect("read map resp");
    let map_body = map_resp.split("\r\n\r\n").nth(1).unwrap_or("");
    let map_json: serde_json::Value = serde_json::from_str(map_body).expect("valid map json");
    assert!(map_json["boxes"].as_array().map(|a| a.len() > 20).unwrap_or(false));
    hub.mark_finished();
}

#[test]
fn deathmatch_disables_abilities_and_supports_jumping_and_speeds() {
    let mut sim = Simulation::new(2, 60.0, 20, 55);
    assert!(!sim.abilities_enabled);
    sim.agents[0].pos = Vec3::new(30.0, 0.0, 28.0);
    sim.agents[0].yaw = 0.0;

    let mut act = AgentAction::default();
    act.cast_ability = Some(1);
    act.jump = true;
    act.move_forward = 1.0;
    let _ = sim.step(&[act, AgentAction::default()]);
    assert_eq!(sim.agents[0].stats.abilities_used, 0);
    assert!(sim.smokes.is_empty());
    assert!(!sim.agents[0].grounded);
    assert!(sim.agents[0].pos.y > 0.1);

    let spread_air = sim.agents[0].weapon.current_spread_deg(2.0, false, true);
    let spread_ground = sim.agents[0].weapon.current_spread_deg(2.0, false, false);
    assert!(spread_air > spread_ground + 4.0);

    for _ in 0..20 {
        let _ = sim.step(&[AgentAction::default(), AgentAction::default()]);
    }
    assert!(sim.agents[0].grounded);
    assert!(WeaponKind::Knife.spec().run_speed > WeaponKind::Vandal.spec().run_speed);
}

#[test]
fn accessible_preset_aim_assist_and_discrete_actions() {
    let act = parse_action_from_text(r#"{"move":"forward","aim":"slight_left","shoot":true}"#)
        .expect("parse accessible json");
    assert_eq!(act.move_forward, 1.0);
    assert_eq!(act.yaw_delta, -7.0);
    assert!(act.shoot);

    let mut sim = Simulation::new(2, 60.0, 20, 99);
    sim.set_preset(fpsbench::sim::DifficultyPreset::Accessible);
    sim.agents[0].pos = Vec3::new(5.0, 0.0, 18.0);
    sim.agents[0].spawn_shield_timer = 0.0;
    sim.agents[1].pos = Vec3::new(5.0, 0.0, 24.0);
    sim.agents[1].spawn_shield_timer = 0.0;
    sim.agents[0].yaw = 6.0f32.to_radians();
    sim.agents[0].pitch = 0.0;

    let mut fire = AgentAction::default();
    fire.shoot = true;
    let _ = sim.step(&[fire, AgentAction::default()]);
    assert!(sim.agents[0].stats.hits >= 1, "accessible aim assist should land slightly off-axis shot");

    let hud = fpsbench::controller::build_accessible_hud_prompt(&sim, 0);
    assert!(hud.contains("enemy_visible=true"));
    assert!(hud.contains("HUD:"));
}
