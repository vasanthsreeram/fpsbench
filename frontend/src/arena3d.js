// Plays a replay in 3D: reads the frames, moves the operators and the camera, and draws.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { makeMaterials } from './geo.js';
import { Operator, ViewModel, operatorMaterials } from './operators.js';
import { buildMap, LONG, makeSky, SUN, SUN_LONG } from './world.js';
import { Effects } from './effects.js';

const FALLBACK = [[48, 128, 255], [245, 158, 11], [34, 197, 94], [239, 68, 68], [168, 85, 247]];
const colorOf = (op, i) => op?.color || FALLBACK[i % FALLBACK.length];

/** The operator's own color, for the page. */
export const cssColor = (op, i) => `rgb(${(colorOf(op, i) || [200, 200, 200]).join(' ')})`;

const { lerp, clamp } = THREE.MathUtils;
const settle = (rate, dt) => 1 - Math.exp(-rate * dt);

/** Stretches of frames for which `test` holds, per agent, as [start, end) in seconds. */
function stretches(replay, test) {
  const out = replay.operators.map(() => []);
  replay.frames.forEach((f, i) => {
    f.agents.forEach((a, k) => {
      const list = out[k];
      const last = list[list.length - 1];
      if (!test(a)) return;
      if (last && last[1] === i) last[1] = i + 1;
      else list.push([i, i + 1]);
    });
  });
  return out.map((list) => list.map(([a, b]) => [a / replay.tick_rate, b / replay.tick_rate]));
}

const within = (list, t) => list.find(([a, b]) => t >= a && t < b);

export function createArenaEngine(canvas, container, callbacks) {
  const query = new URLSearchParams(location.search);
  const forced = query.has('q') ? clamp(Number(query.get('q')) || 0, 0, 2) : null;
  const small = matchMedia('(pointer: coarse)').matches || (navigator.hardwareConcurrency || 8) <= 4;
  let quality = forced ?? (small ? 1 : 2);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: quality === 0, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2('#b9b3ad', 0.0048);
  const sky = makeSky();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const skyScene = new THREE.Scene();
  skyScene.add(sky);
  scene.environment = pmrem.fromScene(skyScene, 0, 1, 1000).texture;
  scene.environmentIntensity = 0.42;
  scene.add(sky);
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.02, 900);
  scene.add(camera);
  const orbit = new OrbitControls(camera, canvas);
  orbit.enableDamping = true;
  orbit.dampingFactor = 0.08;
  orbit.maxPolarAngle = Math.PI * 0.49;
  orbit.minDistance = 2;
  orbit.maxDistance = 95;
  orbit.enabled = false;

  scene.add(new THREE.HemisphereLight('#e4e6ea', '#7a6a5a', 1.1));
  const sun = new THREE.DirectionalLight('#ffdfb3', 3.1);
  sun.castShadow = true;
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 3;
  scene.add(sun, sun.target);

  const base = operatorMaterials(makeMaterials());
  const effects = new Effects(scene);
  let mapGroup = null;
  let operators = [];
  let views = [];
  let composer = null;

  const st = {
    replay: null,
    playing: true,
    speed: 1,
    killSlowMo: true,
    zoom: 1,
    time: 0,
    camMode: 'orbit',
    selected: 0,
    director: 0,
    directorHold: 0,
    lastTs: 0,
    shotAt: 0,
    killAt: 0,
    look: new THREE.Vector3(),
    snap: true,
    raf: 0,
    frozen: null,
    aside: false // Drawing a picture on the side, that is not the game
  };
  const info = { dead: [], reload: [], shots: [] };

  /* ---------- quality ---------- */

  function makeComposer() {
    composer?.dispose();
    composer = null;
    if (quality === 0) return;
    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: quality === 2 ? 4 : 2 });
    composer = new EffectComposer(renderer, target);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.42, 0.55, 1.25);
    const full = bloom.setSize.bind(bloom);
    // Half size looks the same and costs a quarter.
    bloom.setSize = (w, h) => full(Math.ceil(w / 2), Math.ceil(h / 2));
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
  }

  function applyQuality() {
    makeComposer();
    sun.shadow.mapSize.setScalar([1024, 2048, 4096][quality]);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
    if (st.replay) rebuildMap();
    resize();
  }

  // Steps down when the device can't keep up, and never back up: jumping between looks is worse.
  const pace = { sum: 0, n: 0, slow: 0 };
  function watchPace(ms) {
    if (forced !== null || quality === 0 || document.hidden || ms > 400) return;
    pace.sum += ms;
    if (++pace.n < 60) return;
    pace.slow = pace.sum / pace.n > 20 ? pace.slow + 1 : 0;
    pace.sum = pace.n = 0;
    if (pace.slow >= 2) {
      pace.slow = 0;
      quality--;
      applyQuality();
    }
  }

  function resize() {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h) return;
    // A limit on the pixels, whatever the screen.
    const limit = Math.sqrt([0.9e6, 1.7e6, 2.4e6][quality] / (w * h));
    const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.max(0.6, limit));
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    composer?.setPixelRatio(ratio);
    composer?.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  /* ---------- loading ---------- */

  function release(group) {
    group.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry.dispose();
    });
    scene.remove(group);
  }

  function rebuildMap() {
    if (mapGroup) {
      mapGroup.traverse((o) => {
        for (const k of ['map', 'emissiveMap']) o.material?.[k]?.dispose();
        o.material?.dispose();
      });
      release(mapGroup);
    }
    const { map } = st.replay;
    mapGroup = buildMap(map, quality);
    scene.add(mapGroup);
    const cx = map.width / 2;
    const cz = map.depth / 2;
    const long = map.name === LONG;
    // On the long range only the far end matters: that is where people run.
    const mid = long ? map.depth - 26 : cz;
    sun.position.copy(long ? SUN_LONG : SUN).add(new THREE.Vector3(cx, 0, mid));
    sun.target.position.set(cx, 0, mid);
    const c = sun.shadow.camera;
    const r = long ? 38 : Math.hypot(map.width, map.depth) / 2 + 1;
    Object.assign(c, { left: -r, right: r, top: r * 0.82, bottom: -r * 0.82, near: 5, far: 130 });
    c.updateProjectionMatrix();
  }

  function buildOperators() {
    for (const o of operators) release(o.root);
    for (const v of views) if (v) camera.remove(v.group);
    views = [];
    operators = st.replay.operators.map((op, i) => {
      const o = new Operator({ ...op, color: colorOf(op, i) }, i, base, st.replay.map.name === LONG && i > 0);
      const color = new THREE.Color().setRGB(...colorOf(op, i).map((x) => x / 255), THREE.SRGBColorSpace);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.4, 0.46, 40).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(1.5), transparent: true, opacity: 0.85, depthWrite: false })
      );
      const arrow = new THREE.Mesh(new THREE.CircleGeometry(0.1, 3).rotateZ(-Math.PI / 2).rotateX(-Math.PI / 2), ring.material);
      arrow.position.z = 0.58;
      const mark = new THREE.Group();
      mark.add(ring, arrow);
      mark.position.y = 0.03;
      o.root.add(mark);
      o.mark = mark;
      o.color = color;
      o.alive = true;
      scene.add(o.root);
      return o;
    });
  }

  function viewOf(i) {
    if (!views[i]) {
      views[i] = new ViewModel(operators[i], base);
      camera.add(views[i].group);
    }
    return views[i];
  }

  /* ---------- camera ---------- */

  /** How far along a line the first wall is, from 0 to 1. */
  function firstWall(from, to, pad) {
    let best = 1;
    for (const b of st.replay.map.boxes) {
      let near = 0;
      let far = 1;
      const o = [from.x, from.y, from.z];
      const d = [to.x - from.x, to.y - from.y, to.z - from.z];
      for (let k = 0; k < 3 && near <= far; k++) {
        const lo = b.min[k] - pad - o[k];
        const hi = b.max[k] + pad - o[k];
        if (Math.abs(d[k]) < 1e-7) {
          if (lo > 0 || hi < 0) near = 2;
        } else {
          const a = lo / d[k];
          const c = hi / d[k];
          near = Math.max(near, Math.min(a, c));
          far = Math.min(far, Math.max(a, c));
        }
      }
      if (near <= far && near > 0 && near < best) best = near;
    }
    return best;
  }

  function setCameraMode(mode, preserveView = false) {
    st.camMode = mode;
    st.snap = true;
    orbit.enabled = mode === 'orbit';
    if (mode !== 'orbit' || !st.replay) return;
    const { width, depth } = st.replay.map;
    if (preserveView) {
      const d = camera.getWorldDirection(new THREE.Vector3());
      orbit.target.copy(camera.position).addScaledVector(d, 10);
    } else {
      // Narrow screens need more distance to show the whole arena.
      const back = clamp(1.5 / camera.aspect, 1, 2);
      if (st.replay.map.name === LONG) {
        // From the side of the steps that people run on.
        camera.position.set(width / 2 - 26 * back, 14 + 6 * back, depth - 50 - 22 * back);
        orbit.target.set(width / 2, 5, depth - 28);
      } else {
        camera.position.set(width / 2 + 19 * back, 27 * back, depth / 2 + 35 * back);
        orbit.target.set(width / 2, 0, depth / 2 + 1);
      }
    }
    orbit.update();
  }

  const want = new THREE.Vector3();
  const head = new THREE.Vector3();
  const ahead = new THREE.Vector3();
  const TOP = new THREE.Vector3();

  function lens(fov, near = 0.05) {
    if (Math.abs(camera.fov - fov) < 0.01 && camera.near === near) return;
    camera.fov = fov;
    camera.near = near;
    camera.updateProjectionMatrix();
  }

  function moveCamera(dt, id, a) {
    for (const v of views) if (v) v.group.visible = false;
    const long = st.replay.map.name === LONG;
    scene.fog.density = st.camMode === 'topdown' || long ? 0 : 0.0048;
    if (st.frozen) {
      lens(st.frozen.fov || 40);
      camera.position.set(...st.frozen.from);
      camera.lookAt(...st.frozen.to);
      return;
    }
    const { width, depth } = st.replay.map;
    if (st.camMode === 'orbit') {
      lens(50, 0.3);
      orbit.update();
      return;
    }
    if (st.camMode === 'topdown') {
      lens(20, 40);
      const tall = Math.max(depth + 3, (width + 3) / camera.aspect);
      TOP.set(width / 2, tall / 2 / Math.tan((10 * Math.PI) / 180) + 4, depth / 2 + 0.01);
      camera.position.copy(TOP);
      camera.lookAt(width / 2, 0, depth / 2);
      return;
    }
    const o = operators[id];
    const pos = o.root.position;
    const yaw = o.root.rotation.y;
    ahead.set(Math.sin(yaw) * Math.cos(a.pitch), Math.sin(a.pitch), Math.cos(yaw) * Math.cos(a.pitch));

    if (st.camMode === 'pov') {
      // As wide as the pictures the models get: 96 degrees across.
      const wide = clamp((2 * Math.atan(Math.tan((48 * Math.PI) / 180) / camera.aspect) * 180) / Math.PI, 40, 88);
      lens((2 * Math.atan(Math.tan((wide * Math.PI) / 360) / st.zoom) * 180) / Math.PI, long && st.zoom > 1.5 ? 0.5 : 0.02); // Far things need the finer depth.
      const down = a.dead >= 0 ? clamp(a.dead / 0.5, 0, 1) ** 2 : 0;
      const eye = lerp(lerp(1.6, 1.14, o.crouch), 0.22, down);
      camera.position.set(pos.x, pos.y + eye, pos.z);
      camera.lookAt(want.copy(camera.position).addScaledVector(ahead, 10));
      if (down) camera.rotateZ(down * 1.1);
      else {
        const v = viewOf(id);
        v.group.visible = st.zoom < 1.5; // Through a sight there is no gun in the way.
        v.update(a.weapon, { speed: a.speed, reloading: a.reloading, time: st.time }, dt * (st.playing ? st.speed : 0));
      }
      return;
    }

    // Director: over the shoulder, kept out of walls.
    lens(58);
    head.set(pos.x, pos.y + lerp(1.55, 1.2, o.crouch), pos.z);
    want.copy(head).addScaledVector(ahead, -2.9).add(ORTHO.set(-Math.cos(yaw) * 0.85, 0.55, Math.sin(yaw) * 0.85));
    want.lerpVectors(head, want, Math.max(0.16, firstWall(head, want, 0.18) - 0.03));
    ahead.multiplyScalar(9).add(head);
    if (st.snap || camera.position.distanceTo(want) > 12) {
      camera.position.copy(want);
      st.look.copy(ahead);
      st.snap = false;
    } else {
      camera.position.lerp(want, settle(8, dt));
      st.look.lerp(ahead, settle(7, dt));
    }
    camera.lookAt(st.look);
  }
  const ORTHO = new THREE.Vector3();

  function pickDirector(agents, dt) {
    st.directorHold -= dt;
    // The closest kill in time whose killer still stands
    let kill = null;
    for (const k of st.replay.kills) {
      const off = k.time - st.time;
      if (off > 0.9 || off < -1.2 || !agents[k.killer_id]?.alive) continue;
      if (!kill || Math.abs(off) < Math.abs(kill.time - st.time)) kill = k;
    }
    if (kill) {
      if (st.director !== kill.killer_id) st.snap = true;
      st.director = kill.killer_id;
      st.directorHold = 2.2;
      return;
    }
    const cur = agents[st.director];
    if (cur?.alive && st.directorHold > 0) return;
    const busy = agents.find((x) => x.alive && x.id !== st.director && ['ENGAGE', 'TRACK'].includes(x.intent)) || (cur?.alive ? cur : agents.find((x) => x.alive));
    if (busy) {
      if (busy.id !== st.director) st.snap = true;
      st.director = busy.id;
      st.directorHold = 3;
    }
  }

  /* ---------- a picture on the side ---------- */

  let studio = null;
  /** Draws what a model saw at a look, as frontend/scripts/view_server.mjs did, and leaves the game as it was. The spots
   *  are places in the game: x, y, z, the way a target faces, and x, y, z a second later. Gives a new canvas. */
  function picture({ yaw, pitch, zoom, spots, time }) {
    const [w, h] = [768, 432];
    if (!studio || studio.quality !== quality) {
      studio?.free();
      const small = new EffectComposer(renderer, new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: [0, 2, 4][quality] }));
      small.renderToScreen = false;
      small.addPass(new RenderPass(scene, camera));
      if (quality) {
        const bloom = new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.42, 0.55, 1.25);
        small.addPass(bloom);
        bloom.setSize(w / 2, h / 2);
      }
      const last = new OutputPass();
      last.renderToScreen = false;
      const flat = new THREE.WebGLRenderTarget(w, h);
      studio = { quality, small, last, flat, free() { small.passes.forEach((p) => p.dispose()); small.dispose(); last.dispose(); flat.dispose(); } };
    }
    const real = st.replay;
    const W = real.map.width;
    const model = real.frames[Math.min(real.frames.length - 1, Math.max(0, Math.ceil(time * real.tick_rate)))];
    // The view swaps left and right, so everything goes in mirrored.
    const frames = [0, 1].map((k) => {
      const f = structuredClone(model);
      Object.assign(f.agents[0], { yaw: (-yaw * Math.PI) / 180, pitch: (pitch * Math.PI) / 180, reloading: false, alive: true });
      spots.forEach((s, i) => Object.assign(f.agents[i + 1], { alive: true, yaw: -s[3], pos: k ? [W - s[4], s[5], s[6]] : [W - s[0], s[1], s[2]] }));
      return f;
    });
    const before = { ...st };
    const { shots } = info;
    const shown = effects.group.children.filter((o) => o !== effects.light && o.visible);
    const light = effects.light.intensity;
    const looked = { position: camera.position.clone(), quaternion: camera.quaternion.clone(), fov: camera.fov, near: camera.near, aspect: camera.aspect };
    const kicks = operators.map((o) => o.kick);
    const sway = views[0]?.kick;
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
    try {
      Object.assign(st, { replay: { ...real, frames, shots: [], kills: [] }, time: 0, zoom, camMode: 'pov', selected: 0, frozen: null, playing: false, aside: true, shotAt: 0, killAt: 0 });
      info.shots = operators.map(() => []);
      for (const o of shown) o.visible = false;
      effects.light.intensity = 0;
      for (const o of operators) { o.fresh = true; o.kick = 0; }
      if (views[0]) views[0].kick = 0;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      step(0);
      step(0);
      studio.small.render(0);
      studio.last.render(renderer, studio.flat, studio.small.readBuffer);
      const upside = new Uint8Array(w * h * 4);
      renderer.readRenderTargetPixels(studio.flat, 0, 0, w, h, upside);
      const pixels = new ImageData(w, h);
      for (let y = 0; y < h; y++) pixels.data.set(upside.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
      for (let i = 3; i < pixels.data.length; i += 4) pixels.data[i] = 255;
      canvas.getContext('2d').putImageData(pixels, 0, 0);
    } finally {
      renderer.setRenderTarget(null);
      Object.assign(st, before);
      info.shots = shots;
      for (const o of shown) o.visible = true;
      effects.light.intensity = light;
      operators.forEach((o, i) => { o.fresh = true; o.kick = kicks[i]; o.shotI = 0; });
      if (views[0]) views[0].kick = sway ?? 0;
      camera.position.copy(looked.position);
      camera.quaternion.copy(looked.quaternion);
      Object.assign(camera, { fov: looked.fov, near: looked.near, aspect: looked.aspect });
      camera.updateProjectionMatrix();
    }
    return canvas;
  }

  /* ---------- playing ---------- */

  const tip = new THREE.Vector3();
  const goal = new THREE.Vector3();
  const label = new THREE.Vector3();
  const now = [];
  const labels = [];

  function rewind() {
    const { shots, kills } = st.replay;
    st.shotAt = shots.findIndex((s) => s.time > st.time);
    if (st.shotAt < 0) st.shotAt = shots.length;
    st.killAt = kills.findIndex((k) => k.time > st.time);
    if (st.killAt < 0) st.killAt = kills.length;
    for (const o of operators) o.fresh = true;
    st.snap = true;
  }

  // On the long range the bullet can be followed: it needs up to a second. It leaves below the eye and gets to the crosshair.
  const bullet = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 4.2, 1.4) }));
  const streak = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0, 0.5), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 3, 1), transparent: true, opacity: 0.55, depthWrite: false }));
  bullet.visible = streak.visible = false;
  scene.add(bullet, streak);
  const tail = new THREE.Vector3();
  function placeBullet(r, t) {
    const shot = r.bullet && !st.aside ? r.shots.findLast((s) => s.time <= t) : null;
    const gone = shot ? (t - shot.time) * r.bullet : -1;
    const long = shot ? Math.hypot(...shot.end.map((x, i) => x - shot.start[i])) : 0;
    bullet.visible = streak.visible = !!shot && gone > 1 && gone < long;
    if (!bullet.visible) return;
    const at = (way, to) => {
      const k = Math.max(0, way) / long;
      to.set(...shot.start.map((x, i) => x + (shot.end[i] - x) * k));
      to.y -= 0.9 * (1 - k) ** 2;
      return to;
    };
    at(gone, bullet.position);
    // Always a few pixels, however far away.
    const size = (bullet.position.distanceTo(camera.position) * Math.tan((camera.fov * Math.PI) / 360) * 2) / Math.max(1, container.clientHeight);
    bullet.scale.setScalar(size * 3.5);
    streak.position.copy(bullet.position);
    streak.lookAt(at(gone - 9, tail));
    streak.scale.set(size * 3, size * 3, bullet.position.distanceTo(tail));
  }

  function fire(shot, agents) {
    const o = operators[shot.shooter_id];
    if (!o) return;
    goal.set(...shot.end);
    const own = st.camMode === 'pov' && shot.shooter_id === st.selected && views[st.selected]?.group.visible;
    if (own) views[st.selected].muzzle(tip);
    else o.muzzle(tip);
    o.kick = 1;
    if (own) views[st.selected].kick = 1;
    if (o.weapon.melee) return;
    const hit = agents.some((a) => a.alive && a.id !== shot.shooter_id && Math.hypot(a.pos[0] - goal.x, a.pos[2] - goal.z) < 0.75 && goal.y < a.pos[1] + 2);
    effects.flash(tip, own ? 0.1 : 0.4);
    if (st.replay.bullet) return; // This one flies, see `placeBullet`.
    // From one's own eyes the bullet would fill the screen, so it starts a little ahead.
    if (own) tip.lerp(goal, Math.min(0.5, 2.5 / tip.distanceTo(goal)));
    effects.shot(tip, goal, o.color, hit);
  }

  function step(dt) {
    const r = st.replay;
    if (!r?.frames.length) return;
    let slow = false;
    if (st.playing) {
      slow = st.killSlowMo && r.kills.some((k) => st.time >= k.time - 0.3 && st.time <= k.time + 0.6);
      const moved = dt * st.speed * (slow ? 0.25 : 1);
      st.time += moved;
      if (st.time >= r.duration) {
        st.time = 0;
        rewind();
      }
    }
    const matchDt = st.playing ? dt * st.speed * (slow ? 0.25 : 1) : 0;
    const t = st.time;
    const exact = Math.max(0, t * r.tick_rate);
    const i0 = Math.min(r.frames.length - 1, Math.floor(exact));
    const i1 = Math.min(r.frames.length - 1, i0 + 1);
    const f = clamp(exact - i0, 0, 1);
    const f0 = r.frames[i0];
    const f1 = r.frames[i1];

    f0.agents.forEach((a, i) => {
      const o = operators[i];
      const b = f1.agents[i];
      const together = a.alive === b.alive && Math.hypot(b.pos[0] - a.pos[0], b.pos[2] - a.pos[2]) < 1.5;
      const k = together ? f : 0;
      let turn = b.yaw - a.yaw;
      turn -= Math.round(turn / (Math.PI * 2)) * Math.PI * 2;
      const yaw = a.yaw + turn * k;
      const y = lerp(a.pos[1], b.pos[1], k);
      o.root.position.set(lerp(a.pos[0], b.pos[0], k), y, lerp(a.pos[2], b.pos[2], k));
      o.root.rotation.y = yaw;
      const vx = together && a.alive ? (b.pos[0] - a.pos[0]) * r.tick_rate : 0;
      const vz = together && a.alive ? (b.pos[2] - a.pos[2]) * r.tick_rate : 0;
      const grave = a.alive ? null : within(info.dead[i], t);
      const load = a.reloading ? within(info.reload[i], t) : null;
      const s = (now[i] ||= {});
      s.dead = grave ? t - grave[0] : -1;
      s.reloading = load ? clamp((t - load[0]) / Math.max(0.3, load[1] - load[0]), 0.001, 1) : 0;
      s.pitch = lerp(a.pitch, b.pitch, k);
      s.speed = Math.hypot(vx, vz);
      s.weapon = a.weapon;
      const self = st.camMode === 'pov' && i === st.selected && !st.frozen;
      if (a.alive && !o.alive && !o.fresh && !self) effects.spawn(o.root.position, o.color);
      o.alive = a.alive;
      o.useWeapon(a.weapon);
      const shotsNear = info.shots[i];
      while (o.shotI > 0 && shotsNear[o.shotI - 1] > t - 0.7) o.shotI--;
      while (o.shotI < shotsNear.length && shotsNear[o.shotI] < t - 0.7) o.shotI++;
      const firing = shotsNear[o.shotI] !== undefined && shotsNear[o.shotI] < t + 0.3;
      o.pose({
        forward: vx * Math.sin(yaw) + vz * Math.cos(yaw),
        right: vx * Math.cos(yaw) - vz * Math.sin(yaw),
        crouching: a.crouching,
        pitch: s.pitch,
        aiming: firing || a.intent === 'ENGAGE' || a.intent === 'TRACK',
        reloading: s.reloading,
        air: y > 0.08 && Math.abs(b.pos[1] - a.pos[1]) > 0.004,
        dead: s.dead,
        time: t
      }, o.fresh ? 1 : matchDt);
      o.fresh = false;
      o.root.visible = !self && s.dead < 1.85;
      o.mark.visible = a.alive;
      o.mark.scale.setScalar(st.frozen ? 1 : st.camMode === 'topdown' ? 2.1 : st.camMode === 'orbit' ? 1.5 : 1);
    });

    while (st.shotAt < r.shots.length && r.shots[st.shotAt].time <= t) fire(r.shots[st.shotAt++], f0.agents);
    while (st.killAt < r.kills.length && r.kills[st.killAt].time <= t) {
      const kill = r.kills[st.killAt++];
      const victim = operators[kill.victim_id];
      if (victim) effects.burst(victim.root.position, operators[kill.killer_id].color, kill.headshot);
      callbacks.onKill?.(kill);
    }
    effects.update(st.playing ? matchDt : 0);

    pickDirector(f0.agents, dt);
    const focus = st.camMode === 'director' ? st.director : st.selected;
    moveCamera(dt, focus, now[focus]);
    camera.updateMatrixWorld();
    placeBullet(r, t);

    const w = container.clientWidth;
    const h = container.clientHeight;
    f0.agents.forEach((a, i) => {
      const l = (labels[i] ||= {});
      const p = operators[i].root.position;
      label.set(p.x, p.y + lerp(1.98, 1.52, operators[i].crouch), p.z);
      l.behind = st.camMode !== 'topdown' && firstWall(camera.position, label, 0) < 1;
      label.project(camera);
      l.show = a.alive && !(st.camMode === 'pov' && i === st.selected) && label.z < 1 && Math.abs(label.x) < 1.05 && Math.abs(label.y) < 1.05;
      l.x = (label.x * 0.5 + 0.5) * w;
      l.y = (0.5 - label.y * 0.5) * h - (st.camMode === 'topdown' ? 16 : 0);
      l.hp = a.hp;
    });
    if (!st.aside) callbacks.onFrame?.({ time: t, duration: r.duration, slowMo: slow, focusId: focus, frame: f0, labels });
  }

  function draw() {
    if (composer) composer.render();
    else renderer.render(scene, camera);
  }

  function animate(ts) {
    st.raf = requestAnimationFrame(animate);
    const ms = ts - (st.lastTs || ts);
    st.lastTs = ts;
    if (!st.replay) return;
    watchPace(ms);
    step(Math.min(0.05, ms / 1000));
    draw();
  }

  const watcher = new ResizeObserver(resize);
  watcher.observe(container);
  applyQuality();
  st.raf = requestAnimationFrame(animate);

  const engine = {
    loadReplay(data) {
      st.replay = data;
      st.time = 0;
      st.selected = Math.min(st.selected, data.operators.length - 1);
      st.director = 0;
      info.dead = stretches(data, (a) => !a.alive);
      info.reload = stretches(data, (a) => a.reloading);
      info.shots = data.operators.map((_, i) => data.shots.filter((s) => s.shooter_id === i).map((s) => s.time));
      now.length = 0;
      labels.length = 0;
      effects.clear();
      rebuildMap();
      buildOperators();
      for (const o of operators) o.shotI = 0;
      resize();
      rewind();
      setCameraMode(st.camMode);
    },
    setPlaying(v) { st.playing = v; },
    setSpeed(v) { st.speed = v; },
    setZoom(v) { st.zoom = v; },
    setKillSlowMo(v) { st.killSlowMo = v; },
    setCameraMode,
    setSelectedAgent(id) { st.selected = id; },
    seek(t) {
      st.time = t;
      effects.clear();
      if (st.replay) rewind();
    },
    resize,
    picture,
    dispose() {
      studio?.free();
      cancelAnimationFrame(st.raf);
      watcher.disconnect();
      composer?.dispose();
      renderer.dispose();
    }
  };
  // For looking closely and measuring: ?debug
  if (query.has('debug')) window.arena = { engine, st, renderer, operators: () => operators, quality: () => quality, step, draw };
  return engine;
}
