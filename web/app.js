import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const INTENT_COLORS = {
  ENGAGE: '#ef4444',
  TRACK: '#f59e0b',
  ABILITY: '#a855f7',
  RELOAD: '#eab308',
  ROTATE: '#1cb0f6',
  HOLD: '#94a3b8',
  DEAD: '#64748b'
};

const state = {
  replay: null,
  replayUrl: null,
  replayBytes: 0,
  playing: true,
  speed: 1,
  killSlowMo: true,
  time: 0,
  camMode: 'director',
  selectedAgent: 0,
  directorAgent: 0,
  directorHold: 0,
  lastTimestamp: 0,
  activeTracers: [],
  activeKillFx: [],
  killBannerTimer: 0,
  camLookTarget: new THREE.Vector3()
};

const canvas = document.getElementById('arena-canvas');
const container = document.getElementById('viewport-container');
const overlayLabels = document.getElementById('overlay-labels');
const minimapCanvas = document.getElementById('minimap-canvas');
const minimapCtx = minimapCanvas.getContext('2d');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0f172a);
scene.fog = new THREE.FogExp2(0x0f172a, 0.0042);

const camera = new THREE.PerspectiveCamera(65, 16 / 9, 0.08, 240);
const orbit = new OrbitControls(camera, canvas);
orbit.enableDamping = true;
orbit.dampingFactor = 0.08;
orbit.maxPolarAngle = Math.PI * 0.48;
orbit.enabled = false;

const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 1.15);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xfff7ed, 2.0);
sunLight.position.set(28, 48, 22);
sunLight.castShadow = true;
sunLight.shadow.mapSize.width = 2048;
sunLight.shadow.mapSize.height = 2048;
sunLight.shadow.camera.near = 5;
sunLight.shadow.camera.far = 140;
sunLight.shadow.camera.left = -45;
sunLight.shadow.camera.right = 45;
sunLight.shadow.camera.top = 45;
sunLight.shadow.camera.bottom = -45;
sunLight.shadow.bias = -0.0004;
scene.add(sunLight);

const fillLight = new THREE.DirectionalLight(0x60a5fa, 0.6);
fillLight.position.set(-28, 26, -22);
scene.add(fillLight);

const mapGroup = new THREE.Group();
scene.add(mapGroup);

const agentGroup = new THREE.Group();
scene.add(agentGroup);

const tracerGroup = new THREE.Group();
scene.add(tracerGroup);

const fxGroup = new THREE.Group();
scene.add(fxGroup);

const agentMeshes = [];
const agentTagEls = [];
const opCardEls = [];

function rgbToHex(rgb) {
  return (rgb[0] << 16) | (rgb[1] << 8) | rgb[2];
}

function rgbToCss(rgb) {
  return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
}

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`;
}

function formatLatency(us) {
  if (us >= 10000) return `${Math.round(us / 1000)} ms`;
  if (us >= 1000) return `${(us / 1000).toFixed(2)} ms`;
  if (us > 0) return `${(us / 1000).toFixed(3)} ms`;
  return '<0.01 ms';
}

function resize() {
  const w = container.clientWidth;
  const h = container.clientHeight;
  if (w > 0 && h > 0) {
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
}

window.addEventListener('resize', resize);

function createFloorTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#1b2436';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#27344d';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 252, 252);
  ctx.strokeStyle = '#222d42';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(128, 0);
  ctx.lineTo(128, 256);
  ctx.moveTo(0, 128);
  ctx.lineTo(256, 128);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(28, 28);
  return tex;
}

function buildMap(mapData) {
  while (mapGroup.children.length) mapGroup.remove(mapGroup.children[0]);

  const floorW = mapData.width + 24;
  const floorD = mapData.depth + 24;
  const floorGeo = new THREE.PlaneGeometry(floorW, floorD);
  const floorMat = new THREE.MeshStandardMaterial({
    map: createFloorTexture(),
    roughness: 0.78,
    metalness: 0.14
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(mapData.width * 0.5, 0, mapData.depth * 0.5);
  floor.receiveShadow = true;
  mapGroup.add(floor);

  for (const b of mapData.boxes) {
    const sx = Math.max(0.05, b.max[0] - b.min[0]);
    const sy = Math.max(0.05, b.max[1] - b.min[1]);
    const sz = Math.max(0.05, b.max[2] - b.min[2]);
    const geo = new THREE.BoxGeometry(sx, sy, sz);

    let roughness = 0.72;
    let metalness = 0.12;
    let emissive = 0x000000;
    let emissiveIntensity = 0;

    if (b.material === 'crate') {
      roughness = 0.58;
      metalness = 0.28;
    } else if (b.material === 'energy_crate') {
      roughness = 0.35;
      metalness = 0.45;
      emissive = rgbToHex(b.color);
      emissiveIntensity = 0.22;
    } else if (b.material === 'trim') {
      roughness = 0.4;
      metalness = 0.4;
    }

    const mat = new THREE.MeshStandardMaterial({
      color: rgbToHex(b.color),
      roughness,
      metalness,
      emissive,
      emissiveIntensity
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(
      (b.min[0] + b.max[0]) * 0.5,
      (b.min[1] + b.max[1]) * 0.5,
      (b.min[2] + b.max[2]) * 0.5
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mapGroup.add(mesh);

    if (b.material === 'crate' || b.material === 'energy_crate') {
      const edges = new THREE.EdgesGeometry(geo);
      const line = new THREE.LineSegments(
        edges,
        new THREE.LineBasicMaterial({ color: 0x3b4a68, transparent: true, opacity: 0.45 })
      );
      line.position.copy(mesh.position);
      mapGroup.add(line);
    }
  }
}

function buildOperators(operators) {
  while (agentGroup.children.length) agentGroup.remove(agentGroup.children[0]);
  agentMeshes.length = 0;
  overlayLabels.innerHTML = '';
  agentTagEls.length = 0;

  const opList = document.getElementById('operator-list');
  opList.innerHTML = '';
  opCardEls.length = 0;

  for (const op of operators) {
    const root = new THREE.Group();
    const bodyColor = rgbToHex(op.color);
    const accentColor = rgbToHex(op.accent);

    const armorMat = new THREE.MeshStandardMaterial({
      color: bodyColor,
      roughness: 0.42,
      metalness: 0.25
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x1b2230,
      roughness: 0.65,
      metalness: 0.35
    });
    const visorMat = new THREE.MeshStandardMaterial({
      color: accentColor,
      emissive: bodyColor,
      emissiveIntensity: 0.7,
      roughness: 0.2,
      metalness: 0.6
    });

    const legs = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.5, 6, 12), darkMat);
    legs.position.y = 0.48;
    legs.castShadow = true;
    root.add(legs);

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.62, 0.34), armorMat);
    torso.position.y = 1.12;
    torso.castShadow = true;
    root.add(torso);

    const leftPad = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.32), darkMat);
    leftPad.position.set(-0.36, 1.32, 0);
    leftPad.castShadow = true;
    root.add(leftPad);

    const rightPad = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.32), darkMat);
    rightPad.position.set(0.36, 1.32, 0);
    rightPad.castShadow = true;
    root.add(rightPad);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 14), darkMat);
    head.position.y = 1.62;
    head.castShadow = true;
    root.add(head);

    const helmetCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.25, 0.26, 0.14, 16),
      new THREE.MeshStandardMaterial({
        color: bodyColor,
        emissive: bodyColor,
        emissiveIntensity: 0.35,
        roughness: 0.3,
        metalness: 0.25
      })
    );
    helmetCap.position.y = 1.76;
    root.add(helmetCap);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.1, 0.12), visorMat);
    visor.position.set(0, 1.64, 0.17);
    root.add(visor);

    const weaponGroup = new THREE.Group();
    weaponGroup.position.set(0.28, 1.24, 0.35);
    const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.68), darkMat);
    barrel.position.z = 0.2;
    weaponGroup.add(barrel);
    const muzzle = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0 })
    );
    muzzle.position.z = 0.58;
    weaponGroup.add(muzzle);
    root.add(weaponGroup);

    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(0.68, 24),
      new THREE.MeshBasicMaterial({ color: bodyColor, side: THREE.DoubleSide, transparent: true, opacity: 0.34 })
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.03;
    root.add(disc);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.62, 0.78, 24),
      new THREE.MeshBasicMaterial({ color: bodyColor, side: THREE.DoubleSide, transparent: true, opacity: 0.92 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.05;
    root.add(ring);

    const coneGeo = new THREE.ConeGeometry(0.42, 0.85, 3);
    coneGeo.rotateX(Math.PI / 2);
    const dirArrow = new THREE.Mesh(
      coneGeo,
      new THREE.MeshBasicMaterial({ color: accentColor, transparent: true, opacity: 0.9 })
    );
    dirArrow.position.set(0, 0.08, 1.05);
    root.add(dirArrow);

    agentGroup.add(root);
    agentMeshes.push({ root, weaponGroup, muzzle, ring, disc, dirArrow });

    const tag = document.createElement('div');
    tag.className = 'agent-tag';
    tag.innerHTML = `
      <span class="tag-dot" style="background:${rgbToCss(op.color)}"></span>
      <span>${op.name}</span>
      <span class="tag-intent">HOLD</span>
      <span class="tag-speed">0ms</span>
    `;
    overlayLabels.appendChild(tag);
    agentTagEls.push(tag);

    const card = document.createElement('button');
    card.className = 'op-card';
    card.innerHTML = `
      <img class="op-avatar" src="${op.portrait}" alt="${op.name}" />
      <div class="op-card-body">
        <div class="op-card-top">
          <span class="op-card-name" style="color:${rgbToCss(op.color)}">${op.name}</span>
          <span class="op-card-kd mono">0 / 0</span>
        </div>
        <div class="op-card-mid">
          <span class="op-intent-badge">HOLD</span>
          <span class="op-speed-text mono">0.00 ms</span>
        </div>
        <div class="op-hp-track"><div class="op-hp-fill"></div></div>
      </div>
    `;
    card.addEventListener('click', () => {
      state.selectedAgent = op.id;
      setCameraMode('pov');
    });
    opList.appendChild(card);
    opCardEls.push(card);
  }
}

const keysPressed = new Set();

function setCameraMode(mode, preserveView = false) {
  state.camMode = mode;
  orbit.enabled = mode === 'orbit';
  document.querySelectorAll('[data-cam]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.cam === mode);
  });
  const badge = document.getElementById('cam-badge');
  if (mode === 'director') {
    badge.textContent = 'DIRECTOR CAM';
  } else if (mode === 'pov') {
    const op = state.replay?.operators[state.selectedAgent];
    badge.textContent = `POV · ${op ? op.name : ''}`;
  } else if (mode === 'topdown') {
    badge.textContent = 'TOP-DOWN CAM';
    if (state.replay) {
      const cx = state.replay.map.width * 0.5;
      const cz = state.replay.map.depth * 0.5;
      camera.position.set(cx, 54, cz + 0.01);
      camera.lookAt(cx, 0, cz);
    }
  } else {
    badge.textContent = '3D ORBIT CAM';
    if (preserveView) {
      const lookDir = new THREE.Vector3();
      camera.getWorldDirection(lookDir);
      orbit.target.copy(camera.position).addScaledVector(lookDir, 10);
      orbit.update();
    } else if (state.replay) {
      const cx = state.replay.map.width * 0.5;
      const cz = state.replay.map.depth * 0.5;
      camera.position.set(cx + 22, 28, cz + 26);
      orbit.target.set(cx, 1.5, cz);
      orbit.update();
    }
  }
}

function buildTimelineMarkers(replay) {
  const wrap = document.getElementById('timeline-markers');
  wrap.innerHTML = '';
  const dur = Math.max(0.001, replay.duration);
  for (const k of replay.kills) {
    const el = document.createElement('div');
    el.className = 'kill-marker';
    el.style.left = `${(k.time / dur) * 100}%`;
    el.title = `${formatTime(k.time)} ${k.killer_name} -> ${k.victim_name} (${k.weapon})`;
    wrap.appendChild(el);
  }
}

function renderAnalytics(replay) {
  const totalKills = replay.kills.length;
  const totalHeadshots = replay.kills.filter((k) => k.headshot).length;
  const hsPct = totalKills ? ((totalHeadshots / totalKills) * 100).toFixed(1) : '0.0';
  const totalShots = replay.shots.length;
  const avgLat = replay.analytics.length
    ? (replay.analytics.reduce((s, a) => s + a.mean_latency_ms, 0) / replay.analytics.length).toFixed(2)
    : '0.00';
  const sizeKb = (state.replayBytes / 1024).toFixed(0);
  const estMp4Mb = Math.max(12, Math.round(replay.duration * 2.1));

  document.getElementById('replay-size-pill').textContent = `${sizeKb} KB STATE vs ~${estMp4Mb} MB MP4`;

  const kpiGrid = document.getElementById('kpi-grid');
  kpiGrid.innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label">TOTAL KILLS</div>
      <div class="kpi-value mono">${totalKills}</div>
      <div class="kpi-sub">${totalHeadshots} headshots (${hsPct}%)</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">RECORDED SHOTS</div>
      <div class="kpi-value mono">${totalShots}</div>
      <div class="kpi-sub">${replay.frames.length} ticks @ ${replay.tick_rate} Hz</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">AVG DECISION SPEED</div>
      <div class="kpi-value mono" style="color:var(--emerald)">${avgLat} ms</div>
      <div class="kpi-sub">Per-tick observe-decide-act</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">REPLAY STORAGE</div>
      <div class="kpi-value mono" style="color:var(--sky)">${sizeKb} KB</div>
      <div class="kpi-sub">~${Math.round((estMp4Mb * 1024) / Math.max(1, state.replayBytes / 1024))}x smaller than 1080p60 MP4</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">MATCH DURATION</div>
      <div class="kpi-value mono">${replay.duration.toFixed(1)}s</div>
      <div class="kpi-sub">Seed ${replay.seed} · 5 Operators</div>
    </div>
  `;

  const tbody = document.querySelector('#scoreboard-table tbody');
  tbody.innerHTML = '';
  const sorted = [...replay.analytics].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
  for (const row of sorted) {
    const op = replay.operators[row.id];
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>
        <div class="op-cell">
          <img src="${op.portrait}" alt="${row.name}" />
          <div>
            <div style="color:${rgbToCss(op.color)}">${row.name}</div>
            <div style="font-size:11px;color:var(--text-muted)">${row.role}</div>
          </div>
        </div>
      </td>
      <td class="mono">${row.model}</td>
      <td class="mono">${row.kills} / ${row.deaths}</td>
      <td class="mono">${row.kd.toFixed(2)}</td>
      <td class="mono">${row.hs_pct.toFixed(1)}%</td>
      <td class="mono">${row.accuracy_pct.toFixed(1)}%</td>
      <td class="mono">${row.damage_dealt}</td>
      <td class="mono" style="color:var(--emerald)">${row.mean_latency_ms.toFixed(3)} ms</td>
      <td class="mono">${row.p95_latency_ms.toFixed(3)} ms</td>
    `;
    tbody.appendChild(tr);
  }

  const intentBars = document.getElementById('intent-bars');
  intentBars.innerHTML = '';
  const order = ['ENGAGE', 'TRACK', 'ROTATE', 'HOLD', 'RELOAD', 'ABILITY', 'DEAD'];
  for (const row of sorted) {
    const op = replay.operators[row.id];
    const total = Object.values(row.intent_counts).reduce((a, b) => a + b, 0) || 1;
    const segments = order
      .map((k) => {
        const count = row.intent_counts[k] || 0;
        const pct = (count / total) * 100;
        if (pct < 0.5) return '';
        return `<div style="width:${pct}%;background:${INTENT_COLORS[k]}" title="${k}: ${pct.toFixed(1)}%"></div>`;
      })
      .join('');
    const engagePct = (((row.intent_counts.ENGAGE || 0) / total) * 100).toFixed(1);
    const el = document.createElement('div');
    el.className = 'intent-row';
    el.innerHTML = `
      <div class="intent-row-head">
        <span style="color:${rgbToCss(op.color)}">${row.name}</span>
        <span class="mono" style="color:var(--text-muted)">ENGAGE ${engagePct}%</span>
      </div>
      <div class="intent-bar-track">${segments}</div>
    `;
    intentBars.appendChild(el);
  }

  const legend = document.createElement('div');
  legend.className = 'intent-legend';
  legend.innerHTML = order
    .map(
      (k) => `<span class="legend-item"><span class="legend-dot" style="background:${INTENT_COLORS[k]}"></span>${k}</span>`
    )
    .join('');
  intentBars.appendChild(legend);

  const evBody = document.querySelector('#events-table tbody');
  evBody.innerHTML = '';
  for (const k of replay.kills) {
    const killerOp = replay.operators[k.killer_id];
    const victimOp = replay.operators[k.victim_id];
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td class="mono">${formatTime(k.time)}</td>
      <td style="font-weight:800;color:${rgbToCss(killerOp.color)}">${k.killer_name}</td>
      <td class="mono">${k.weapon}${k.headshot ? ' <span class="kill-hs">HS</span>' : ''}</td>
      <td style="font-weight:700;color:${rgbToCss(victimOp.color)}">${k.victim_name}</td>
      <td>${k.zone}</td>
      <td class="mono" style="color:var(--emerald)">${formatLatency(k.latency_us)}</td>
      <td><button class="btn-jump">WATCH</button></td>
    `;
    tr.querySelector('.btn-jump').addEventListener('click', () => {
      switchTab('replay');
      state.time = Math.max(0, k.time - 1.2);
      state.selectedAgent = k.killer_id;
      setCameraMode('pov');
      state.playing = true;
      updatePlayButton();
    });
    evBody.appendChild(tr);
  }
}

function spawnTracer(shot) {
  const start = new THREE.Vector3(shot.start[0], shot.start[1], shot.start[2]);
  const end = new THREE.Vector3(shot.end[0], shot.end[1], shot.end[2]);
  const dir = new THREE.Vector3().subVectors(end, start);
  const len = dir.length();
  if (len < 0.1) return;

  const shooterOp = state.replay?.operators[shot.shooter_id];
  const haloColor = shooterOp ? rgbToHex(shooterOp.color) : 0xf59e0b;

  const group = new THREE.Group();
  group.position.copy(start).addScaledVector(dir, 0.5);
  group.lookAt(end);

  const coreGeo = new THREE.CylinderGeometry(0.055, 0.055, len, 6);
  coreGeo.rotateX(Math.PI / 2);
  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xfffbeb,
    transparent: true,
    opacity: 0.98
  });
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  group.add(coreMesh);

  const haloGeo = new THREE.CylinderGeometry(0.14, 0.14, len, 6);
  haloGeo.rotateX(Math.PI / 2);
  const haloMat = new THREE.MeshBasicMaterial({
    color: haloColor,
    transparent: true,
    opacity: 0.42
  });
  const haloMesh = new THREE.Mesh(haloGeo, haloMat);
  group.add(haloMesh);

  tracerGroup.add(group);

  const impactGeo = new THREE.SphereGeometry(0.22, 8, 8);
  const impactMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.9
  });
  const impactMesh = new THREE.Mesh(impactGeo, impactMat);
  impactMesh.position.copy(end);
  tracerGroup.add(impactMesh);

  state.activeTracers.push({
    group,
    coreMat,
    haloMat,
    impactMesh,
    impactMat,
    ttl: 0.38,
    maxTtl: 0.38
  });

  const shooterMesh = agentMeshes[shot.shooter_id];
  if (shooterMesh) {
    shooterMesh.muzzle.material.opacity = 1.0;
  }
}

function spawnKillFx(kill, victimPos) {
  const killerOp = state.replay?.operators[kill.killer_id];
  const victimOp = state.replay?.operators[kill.victim_id];
  const fxColor = kill.headshot ? 0xf59e0b : killerOp ? rgbToHex(killerOp.color) : 0xef4444;

  const ringGeo = new THREE.RingGeometry(0.25, 0.55, 28);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: fxColor,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.95
  });
  const ringMesh = new THREE.Mesh(ringGeo, ringMat);
  ringMesh.position.set(victimPos.x, 0.12, victimPos.z);
  fxGroup.add(ringMesh);

  const sparks = [];
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2 + Math.random() * 0.3;
    const speed = 2.6 + Math.random() * 3.4;
    const spGeo = new THREE.SphereGeometry(0.14, 6, 6);
    const spMat = new THREE.MeshBasicMaterial({
      color: i % 2 === 0 ? 0xfef08a : fxColor,
      transparent: true,
      opacity: 1.0
    });
    const spMesh = new THREE.Mesh(spGeo, spMat);
    spMesh.position.set(victimPos.x, 1.25, victimPos.z);
    fxGroup.add(spMesh);
    sparks.push({
      mesh: spMesh,
      mat: spMat,
      vx: Math.cos(angle) * speed,
      vy: 2.2 + Math.random() * 3.0,
      vz: Math.sin(angle) * speed
    });
  }

  state.activeKillFx.push({
    ringMesh,
    ringMat,
    sparks,
    ttl: 1.1,
    maxTtl: 1.1
  });

  const banner = document.getElementById('kill-banner');
  if (banner && killerOp && victimOp) {
    banner.innerHTML = `
      <span style="color:${rgbToCss(killerOp.color)}">${kill.killer_name}</span>
      <span class="mono" style="color:var(--text-muted)">[${kill.weapon}]</span>
      <span style="color:${rgbToCss(victimOp.color)}">${kill.victim_name}</span>
      ${kill.headshot ? '<span class="kb-badge">HEADSHOT</span>' : '<span class="kb-badge">ELIM</span>'}
    `;
    banner.classList.add('show');
    state.killBannerTimer = 1.9;
  }
}

function resolveCameraCollision(origin, desired) {
  if (!state.replay || !state.replay.map?.boxes) return desired;
  const dir = new THREE.Vector3().subVectors(desired, origin);
  const maxDist = dir.length();
  if (maxDist < 0.05) return desired;
  const invX = Math.abs(dir.x) > 1e-6 ? 1 / dir.x : 1e9;
  const invY = Math.abs(dir.y) > 1e-6 ? 1 / dir.y : 1e9;
  const invZ = Math.abs(dir.z) > 1e-6 ? 1 / dir.z : 1e9;

  let bestT = 1.0;
  const pad = 0.22;
  for (const b of state.replay.map.boxes) {
    const minX = b.min[0] - pad;
    const maxX = b.max[0] + pad;
    const minY = b.min[1] - pad;
    const maxY = b.max[1] + pad;
    const minZ = b.min[2] - pad;
    const maxZ = b.max[2] + pad;

    const tx1 = (minX - origin.x) * invX;
    const tx2 = (maxX - origin.x) * invX;
    let tmin = Math.min(tx1, tx2);
    let tmax = Math.max(tx1, tx2);

    const ty1 = (minY - origin.y) * invY;
    const ty2 = (maxY - origin.y) * invY;
    tmin = Math.max(tmin, Math.min(ty1, ty2));
    tmax = Math.min(tmax, Math.max(ty1, ty2));

    const tz1 = (minZ - origin.z) * invZ;
    const tz2 = (maxZ - origin.z) * invZ;
    tmin = Math.max(tmin, Math.min(tz1, tz2));
    tmax = Math.min(tmax, Math.max(tz1, tz2));

    if (tmax >= Math.max(0.0, tmin) && tmin > 0.0 && tmin < bestT) {
      bestT = tmin;
    }
  }
  if (bestT < 1.0) {
    const safeT = Math.max(0.08, bestT - 0.08);
    return origin.clone().addScaledVector(dir, safeT);
  }
  return desired;
}

function drawMinimap(frame) {
  if (!state.replay) return;
  const map = state.replay.map;
  const w = minimapCanvas.width;
  const h = minimapCanvas.height;
  minimapCtx.fillStyle = '#0f1218';
  minimapCtx.fillRect(0, 0, w, h);

  const sx = w / map.width;
  const sz = h / map.depth;

  minimapCtx.fillStyle = '#253047';
  for (const b of map.boxes) {
    if (b.max[1] < 0.8) continue;
    const x = b.min[0] * sx;
    const y = b.min[2] * sz;
    const bw = Math.max(1, (b.max[0] - b.min[0]) * sx);
    const bh = Math.max(1, (b.max[2] - b.min[2]) * sz);
    minimapCtx.fillRect(x, y, bw, bh);
  }

  for (const a of frame.agents) {
    if (!a.alive) continue;
    const op = state.replay.operators[a.id];
    const x = a.pos[0] * sx;
    const y = a.pos[2] * sz;

    minimapCtx.strokeStyle = rgbToCss(op.color);
    minimapCtx.lineWidth = 2;
    minimapCtx.beginPath();
    minimapCtx.moveTo(x, y);
    minimapCtx.lineTo(x + Math.sin(a.yaw) * 10, y + Math.cos(a.yaw) * 10);
    minimapCtx.stroke();

    minimapCtx.fillStyle = rgbToCss(op.color);
    minimapCtx.beginPath();
    minimapCtx.arc(x, y, a.id === getFocusedAgent() ? 5 : 3.5, 0, Math.PI * 2);
    minimapCtx.fill();
  }
}

function getFocusedAgent() {
  return state.camMode === 'director' ? state.directorAgent : state.selectedAgent;
}

function updateDirector(dt, frame) {
  state.directorHold -= dt;
  const recentKill = state.replay.kills.find(
    (k) => state.time >= k.time - 0.8 && state.time <= k.time + 1.5
  );
  if (recentKill && state.directorAgent !== recentKill.killer_id) {
    state.directorAgent = recentKill.killer_id;
    state.directorHold = 2.5;
    return;
  }
  const current = frame.agents[state.directorAgent];
  if (!current || !current.alive || state.directorHold <= 0) {
    const engaging = frame.agents.find((a) => a.alive && a.intent === 'ENGAGE');
    const alive = engaging || frame.agents.find((a) => a.alive);
    if (alive) {
      state.directorAgent = alive.id;
      state.directorHold = 3.0;
    }
  }
}

function updateHUD(frame) {
  const focusId = getFocusedAgent();
  const focus = frame.agents[focusId] || frame.agents[0];
  const op = state.replay.operators[focus.id];

  document.getElementById('hud-portrait').src = op.portrait;
  document.getElementById('hud-op-name').textContent = op.name;
  document.getElementById('hud-op-name').style.color = rgbToCss(op.color);
  document.getElementById('hud-op-role').textContent = op.role;
  document.getElementById('hud-op-model').textContent = op.model;

  const decEl = document.getElementById('hud-decision');
  const intentColor = INTENT_COLORS[focus.intent] || '#94a3b8';
  decEl.textContent = focus.intent;
  decEl.style.color = intentColor;
  decEl.style.background = `${intentColor}22`;

  document.getElementById('hud-speed').textContent = formatLatency(focus.latency_us);
  const hpPct = Math.max(0, Math.min(100, focus.hp));
  const hpBar = document.getElementById('hud-hp-bar');
  hpBar.style.width = `${hpPct}%`;
  hpBar.style.background = hpPct > 50 ? 'var(--emerald)' : hpPct > 25 ? 'var(--amber)' : 'var(--coral)';
  document.getElementById('hud-hp-text').textContent = focus.alive ? `${Math.round(focus.hp)} HP` : 'ELIMINATED';
  document.getElementById('hud-weapon').textContent = focus.reloading
    ? `${focus.weapon} · RELOADING`
    : `${focus.weapon} · ${focus.ammo}`;

  document.getElementById('clock-badge').textContent = `${formatTime(state.time)} / ${formatTime(state.replay.duration)}`;

  for (let i = 0; i < frame.agents.length; i++) {
    const a = frame.agents[i];
    const card = opCardEls[i];
    if (!card) continue;
    card.classList.toggle('selected', i === focusId);
    card.classList.toggle('dead', !a.alive);
    card.querySelector('.op-card-kd').textContent = `${a.kills} / ${a.deaths}`;
    const badge = card.querySelector('.op-intent-badge');
    const c = INTENT_COLORS[a.intent] || '#94a3b8';
    badge.textContent = a.intent;
    badge.style.color = c;
    badge.style.background = `${c}20`;
    card.querySelector('.op-speed-text').textContent = formatLatency(a.latency_us);
    const bar = card.querySelector('.op-hp-fill');
    bar.style.width = `${Math.max(0, Math.min(100, a.hp))}%`;
    bar.style.background = a.hp > 50 ? 'var(--emerald)' : a.hp > 25 ? 'var(--amber)' : 'var(--coral)';
  }

  const feed = document.getElementById('kill-feed');
  const recent = state.replay.kills
    .filter((k) => k.time <= state.time && k.time >= state.time - 5.0)
    .slice(-4);
  feed.innerHTML = recent
    .map((k) => {
      const kc = rgbToCss(state.replay.operators[k.killer_id].color);
      const vc = rgbToCss(state.replay.operators[k.victim_id].color);
      return `
        <div class="kill-item">
          <span style="color:${kc}">${k.killer_name}</span>
          <span class="mono" style="color:var(--text-muted)">[${k.weapon}]${k.headshot ? ' <span class="kill-hs">HS</span>' : ''}</span>
          <span style="color:${vc}">${k.victim_name}</span>
        </div>
      `;
    })
    .join('');
}

let lastShotTick = -1;
let lastKillTick = -1;

function stepVisuals(dt) {
  if (!state.replay || !state.replay.frames.length) return;
  const frames = state.replay.frames;
  const rate = state.replay.tick_rate;

  let slowMoActive = false;
  if (state.playing && state.killSlowMo && state.replay.kills.length > 0) {
    slowMoActive = state.replay.kills.some(
      (k) => state.time >= k.time - 0.35 && state.time <= k.time + 0.75
    );
  }
  const slowmoBadge = document.getElementById('slowmo-badge');
  if (slowmoBadge) {
    slowmoBadge.style.display = slowMoActive ? 'inline-flex' : 'none';
  }

  if (state.playing) {
    const effectiveSpeed = slowMoActive ? state.speed * 0.25 : state.speed;
    state.time += dt * effectiveSpeed;
    if (state.time >= state.replay.duration) {
      state.time = 0;
      lastShotTick = -1;
      lastKillTick = -1;
    }
  }

  if (state.killBannerTimer > 0) {
    state.killBannerTimer -= dt;
    if (state.killBannerTimer <= 0) {
      const banner = document.getElementById('kill-banner');
      if (banner) banner.classList.remove('show');
    }
  }

  const slider = document.getElementById('timeline-slider');
  slider.value = Math.round((state.time / Math.max(0.001, state.replay.duration)) * 1000);

  const exactIdx = state.time * rate;
  const idx0 = Math.min(frames.length - 1, Math.max(0, Math.floor(exactIdx)));
  const idx1 = Math.min(frames.length - 1, idx0 + 1);
  const alpha = exactIdx - idx0;

  const f0 = frames[idx0];
  const f1 = frames[idx1];

  if (f0.tick < lastShotTick) {
    lastShotTick = f0.tick - 1;
  }
  for (const shot of state.replay.shots) {
    if (shot.tick > lastShotTick && shot.tick <= f0.tick) {
      spawnTracer(shot);
    }
  }
  lastShotTick = f0.tick;

  if (f0.tick < lastKillTick) {
    lastKillTick = f0.tick - 1;
  }
  for (const k of state.replay.kills) {
    if (k.tick > lastKillTick && k.tick <= f0.tick) {
      const victim = f0.agents[k.victim_id];
      if (victim) {
        spawnKillFx(k, new THREE.Vector3(victim.pos[0], victim.pos[1], victim.pos[2]));
      }
    }
  }
  lastKillTick = f0.tick;

  for (let i = state.activeTracers.length - 1; i >= 0; i--) {
    const tr = state.activeTracers[i];
    tr.ttl -= dt;
    if (tr.ttl <= 0) {
      tracerGroup.remove(tr.group);
      tracerGroup.remove(tr.impactMesh);
      tr.group.traverse((child) => {
        if (child.geometry) child.geometry.dispose();
        if (child.material) child.material.dispose();
      });
      tr.impactMesh.geometry.dispose();
      tr.impactMat.dispose();
      state.activeTracers.splice(i, 1);
    } else {
      const frac = tr.ttl / tr.maxTtl;
      tr.coreMat.opacity = 0.98 * frac;
      tr.haloMat.opacity = 0.42 * frac;
      tr.impactMat.opacity = 0.9 * frac;
      const s = 0.7 + (1 - frac) * 1.4;
      tr.impactMesh.scale.setScalar(s);
    }
  }

  for (let i = state.activeKillFx.length - 1; i >= 0; i--) {
    const fx = state.activeKillFx[i];
    fx.ttl -= dt;
    if (fx.ttl <= 0) {
      fxGroup.remove(fx.ringMesh);
      fx.ringMesh.geometry.dispose();
      fx.ringMat.dispose();
      for (const sp of fx.sparks) {
        fxGroup.remove(sp.mesh);
        sp.mesh.geometry.dispose();
        sp.mat.dispose();
      }
      state.activeKillFx.splice(i, 1);
    } else {
      const frac = fx.ttl / fx.maxTtl;
      const expand = 1 + (1 - frac) * 6.5;
      fx.ringMesh.scale.setScalar(expand);
      fx.ringMat.opacity = 0.95 * frac;
      for (const sp of fx.sparks) {
        sp.vy -= 9.5 * dt;
        sp.mesh.position.x += sp.vx * dt;
        sp.mesh.position.y = Math.max(0.08, sp.mesh.position.y + sp.vy * dt);
        sp.mesh.position.z += sp.vz * dt;
        sp.mat.opacity = frac;
      }
    }
  }

  const w = container.clientWidth;
  const h = container.clientHeight;
  const projVec = new THREE.Vector3();

  for (let i = 0; i < f0.agents.length; i++) {
    const a0 = f0.agents[i];
    const a1 = f1.agents[i];
    const m = agentMeshes[i];
    if (!m) continue;

    m.muzzle.material.opacity = Math.max(0, m.muzzle.material.opacity - dt * 10);

    const x = THREE.MathUtils.lerp(a0.pos[0], a1.pos[0], alpha);
    const y = THREE.MathUtils.lerp(a0.pos[1], a1.pos[1], alpha);
    const z = THREE.MathUtils.lerp(a0.pos[2], a1.pos[2], alpha);

    let dyaw = a1.yaw - a0.yaw;
    while (dyaw > Math.PI) dyaw -= Math.PI * 2;
    while (dyaw < -Math.PI) dyaw += Math.PI * 2;
    const yaw = a0.yaw + dyaw * alpha;

    m.root.visible = a0.alive;
    m.root.position.set(x, y, z);
    m.root.rotation.y = yaw;
    m.root.scale.y = a0.crouching ? 0.78 : 1.0;

    const tag = agentTagEls[i];
    if (!a0.alive || (state.camMode === 'pov' && i === state.selectedAgent)) {
      tag.style.display = 'none';
    } else {
      projVec.set(x, y + 2.15, z);
      projVec.project(camera);
      if (projVec.z < 1) {
        const sx = (projVec.x * 0.5 + 0.5) * w;
        const sy = (-projVec.y * 0.5 + 0.5) * h;
        tag.style.display = 'flex';
        tag.style.left = `${sx}px`;
        tag.style.top = `${sy}px`;
        const intentEl = tag.querySelector('.tag-intent');
        const c = INTENT_COLORS[a0.intent] || '#94a3b8';
        intentEl.textContent = a0.intent;
        intentEl.style.background = `${c}30`;
        intentEl.style.color = c;
        tag.querySelector('.tag-speed').textContent = formatLatency(a0.latency_us);
      } else {
        tag.style.display = 'none';
      }
    }
  }

  updateDirector(dt, f0);
  updateHUD(f0);
  drawMinimap(f0);

  const focusId = getFocusedAgent();
  const focusMesh = agentMeshes[focusId];
  const focusAgent = f0.agents[focusId];

  if (state.camMode === 'topdown') {
    const cx = state.replay.map.width * 0.5;
    const cz = state.replay.map.depth * 0.5;
    camera.position.lerp(new THREE.Vector3(cx, 54, cz + 0.01), 0.14);
    camera.lookAt(cx, 0, cz);
  } else if (state.camMode === 'orbit') {
    if (keysPressed.size > 0) {
      const moveSpeed = (keysPressed.has('shift') ? 28 : 14) * dt;
      const fwd = new THREE.Vector3();
      camera.getWorldDirection(fwd);
      fwd.y = 0;
      if (fwd.lengthSq() > 0.0001) fwd.normalize();
      const right = new THREE.Vector3().crossVectors(fwd, camera.up).normalize();
      const delta = new THREE.Vector3();
      if (keysPressed.has('w') || keysPressed.has('arrowup')) delta.addScaledVector(fwd, moveSpeed);
      if (keysPressed.has('s') || keysPressed.has('arrowdown')) delta.addScaledVector(fwd, -moveSpeed);
      if (keysPressed.has('d') || keysPressed.has('arrowright')) delta.addScaledVector(right, moveSpeed);
      if (keysPressed.has('a') || keysPressed.has('arrowleft')) delta.addScaledVector(right, -moveSpeed);
      if (keysPressed.has('e')) delta.y += moveSpeed;
      if (keysPressed.has('q')) delta.y -= moveSpeed;
      if (delta.lengthSq() > 0) {
        camera.position.add(delta);
        orbit.target.add(delta);
      }
    }
    orbit.update();
  } else if (focusMesh && focusAgent) {
    const focusNext = f1.agents[focusId] || focusAgent;
    const pos = focusMesh.root.position;
    const yaw = focusMesh.root.rotation.y;
    const pitch = THREE.MathUtils.lerp(focusAgent.pitch, focusNext.pitch, alpha);
    const fwd = new THREE.Vector3(
      Math.sin(yaw) * Math.cos(pitch),
      Math.sin(pitch),
      Math.cos(yaw) * Math.cos(pitch)
    );

    if (state.camMode === 'pov') {
      const eye = new THREE.Vector3(pos.x, pos.y + (focusAgent.crouching ? 1.32 : 1.66), pos.z);
      const back = fwd.clone().multiplyScalar(-1.55);
      const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)).multiplyScalar(0.48);
      const rawDesired = eye.clone().add(back).add(right).add(new THREE.Vector3(0, 0.38, 0));
      const safePos = resolveCameraCollision(eye, rawDesired);
      camera.position.lerp(safePos, 0.28);
      const lookGoal = eye.clone().add(fwd.clone().multiplyScalar(16));
      state.camLookTarget.lerp(lookGoal, 0.32);
      camera.lookAt(state.camLookTarget);
    } else {
      const camTarget = new THREE.Vector3(pos.x, pos.y + 1.5, pos.z);
      const rawDesired = new THREE.Vector3(
        pos.x - Math.sin(yaw) * 4.8 + Math.cos(yaw) * 1.4,
        pos.y + 3.4,
        pos.z - Math.cos(yaw) * 4.8 - Math.sin(yaw) * 1.4
      );
      const safePos = resolveCameraCollision(camTarget, rawDesired);
      camera.position.lerp(safePos, 0.14);
      const lookGoal = camTarget.clone().add(fwd.clone().multiplyScalar(8));
      state.camLookTarget.lerp(lookGoal, 0.2);
      camera.lookAt(state.camLookTarget);
    }
  }
}

function animate(ts) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (ts - (state.lastTimestamp || ts)) / 1000);
  state.lastTimestamp = ts;
  stepVisuals(dt);
  renderer.render(scene, camera);
}

function updatePlayButton() {
  document.getElementById('btn-play').textContent = state.playing ? 'PAUSE' : 'PLAY';
}

function switchTab(tab) {
  document.querySelectorAll('.btn-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  document.getElementById('view-replay').classList.toggle('active', tab === 'replay');
  document.getElementById('view-analytics').classList.toggle('active', tab === 'analytics');
  if (tab === 'replay') {
    setTimeout(resize, 20);
  }
}

document.querySelectorAll('.btn-tab').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

document.getElementById('btn-play').addEventListener('click', () => {
  state.playing = !state.playing;
  updatePlayButton();
});

document.querySelectorAll('[data-speed]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.speed = parseFloat(btn.dataset.speed);
    document.querySelectorAll('[data-speed]').forEach((b) => b.classList.toggle('active', b === btn));
  });
});

document.querySelectorAll('[data-cam]').forEach((btn) => {
  btn.addEventListener('click', () => setCameraMode(btn.dataset.cam));
});

const slowmoBtn = document.getElementById('btn-slowmo');
if (slowmoBtn) {
  slowmoBtn.addEventListener('click', () => {
    state.killSlowMo = !state.killSlowMo;
    slowmoBtn.classList.toggle('active', state.killSlowMo);
  });
}

document.getElementById('timeline-slider').addEventListener('input', (e) => {
  if (!state.replay) return;
  const frac = parseFloat(e.target.value) / 1000;
  state.time = frac * state.replay.duration;
  lastShotTick = -1;
  lastKillTick = -1;
});

canvas.addEventListener('pointerdown', () => {
  if (state.camMode !== 'orbit') {
    setCameraMode('orbit', true);
  }
});

canvas.addEventListener('wheel', () => {
  if (state.camMode !== 'orbit') {
    setCameraMode('orbit', true);
  }
}, { passive: true });

window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (['w', 'a', 's', 'd', 'q', 'e', 'shift', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
    if (state.camMode !== 'orbit' && k !== 'shift') {
      setCameraMode('orbit', true);
    }
    keysPressed.add(k);
  }
  if (e.code === 'Space') {
    e.preventDefault();
    state.playing = !state.playing;
    updatePlayButton();
  } else if (e.key >= '1' && e.key <= '5') {
    state.selectedAgent = parseInt(e.key, 10) - 1;
    setCameraMode('pov');
  } else if (k === 'f') {
    setCameraMode('director');
  } else if (k === 'o') {
    setCameraMode('orbit', false);
  }
});

window.addEventListener('keyup', (e) => {
  keysPressed.delete(e.key.toLowerCase());
});

window.addEventListener('blur', () => {
  keysPressed.clear();
});

async function loadReplay(url) {
  state.replayUrl = url;
  const res = await fetch(`${url}?t=${Date.now()}`);
  const text = await res.text();
  state.replayBytes = text.length;
  const data = JSON.parse(text);
  state.replay = data;
  state.time = 0;
  lastShotTick = -1;
  state.playing = true;
  updatePlayButton();

  document.getElementById('match-meta').textContent = `${data.map.name} · ${data.frames.length} ticks · ${data.kills.length} kills · Seed ${data.seed}`;
  buildMap(data.map);
  buildOperators(data.operators);
  buildTimelineMarkers(data);
  renderAnalytics(data);
  setCameraMode('orbit', false);
  resize();
}

async function pollLiveReplay() {
  if (!state.replayUrl || !state.replay) return;
  try {
    const res = await fetch(`${state.replayUrl}?t=${Date.now()}`);
    if (!res.ok) return;
    const text = await res.text();
    const data = JSON.parse(text);
    if (data.frames.length > state.replay.frames.length) {
      const wasAtEnd = state.time >= Math.max(0, state.replay.duration - 0.6);
      state.replayBytes = text.length;
      state.replay.frames = data.frames;
      state.replay.shots = data.shots;
      state.replay.kills = data.kills;
      state.replay.duration = data.duration;
      state.replay.analytics = data.analytics;
      if (wasAtEnd) {
        state.time = Math.max(0, data.duration - 0.5);
      }
      document.getElementById('match-meta').textContent = `LIVE · ${data.map.name} · ${data.frames.length} ticks · ${data.kills.length} kills · Seed ${data.seed}`;
      buildTimelineMarkers(state.replay);
      renderAnalytics(state.replay);
    }
  } catch (_) {}
}

setInterval(pollLiveReplay, 1200);

async function init() {
  const res = await fetch('/api/replays');
  const list = await res.json();
  const sel = document.getElementById('replay-select');
  sel.innerHTML = '';
  for (const item of list) {
    const opt = document.createElement('option');
    opt.value = item.url;
    opt.textContent = `${item.name} (${item.size_kb} KB)`;
    sel.appendChild(opt);
  }
  sel.addEventListener('change', () => loadReplay(sel.value));
  if (list.length > 0) {
    await loadReplay(list[0].url);
  }
  requestAnimationFrame(animate);
}

init();
