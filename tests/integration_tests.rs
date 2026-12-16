use val_arena::controller::{parse_action_from_text, AgentController, BotController};
use val_arena::map::{HavenMap, ZoneId};
use val_arena::math::Vec3;
use val_arena::render::{FrameBuffer, Renderer};
use val_arena::sim::{AgentAction, Simulation};
use val_arena::weapon::WeaponKind;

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
    sim.agents[0].weapon = val_arena::weapon::WeaponState::new(WeaponKind::Vandal);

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
