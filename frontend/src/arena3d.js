import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const gltfLoader = new GLTFLoader();
const scultaCache = {};

function loadScultaModel(url) {
  if (!scultaCache[url]) {
    scultaCache[url] = new Promise((resolve, reject) => {
      gltfLoader.load(url, (gltf) => resolve(gltf.scene), undefined, reject);
    });
  }
  return scultaCache[url];
}

function attachScultaPart(parent, url, { pos = [0, 0, 0], rot = [0, Math.PI, 0], scale = 1, accentHex = null, accentNames = [] }) {
  loadScultaModel(url).then((scene) => {
    const clone = scene.clone(true);
    clone.position.set(pos[0], pos[1], pos[2]);
    clone.rotation.set(rot[0], rot[1], rot[2]);
    clone.scale.setScalar(scale);
    clone.traverse((child) => {
      if (child.isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
        if (accentHex !== null && accentNames.some((n) => (child.name || '').toLowerCase().includes(n) || (child.material?.name || '').toLowerCase().includes(n))) {
          const mat = child.material.clone();
          mat.color = new THREE.Color(accentHex);
          mat.emissive = new THREE.Color(accentHex);
          mat.emissiveIntensity = 0.55;
          child.material = mat;
        }
      }
    });
    parent.add(clone);
  }).catch(() => {});
}

export const GOOP_PALETTE = [
  { hex: 0xe86a33, css: '#e86a33', accent: 0xfff1eb, name: 'CHIPPY' },
  { hex: 0x6ecdb8, css: '#6ecdb8', accent: 0xecfdf5, name: 'MINT' },
  { hex: 0x3b6cf5, css: '#3b6cf5', accent: 0xeff6ff, name: 'COBALT' },
  { hex: 0x94a3b8, css: '#64748b', accent: 0xf8fafc, name: 'PEARL' },
  { hex: 0xf59e0b, css: '#f59e0b', accent: 0xfffbeb, name: 'AMBER' }
];

function createCeramicGridTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f6f4ee';
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = '#e5e2d8';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, 254, 254);

  ctx.strokeStyle = '#ece9e0';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(128, 0);
  ctx.lineTo(128, 256);
  ctx.moveTo(0, 128);
  ctx.lineTo(256, 128);
  ctx.stroke();

  ctx.strokeStyle = '#cbc6b8';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(122, 128);
  ctx.lineTo(134, 128);
  ctx.moveTo(128, 122);
  ctx.lineTo(128, 134);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(26, 26);
  return tex;
}

export function createArenaEngine(canvas, container, callbacks) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf2f0ea);
  scene.fog = new THREE.FogExp2(0xf2f0ea, 0.0028);

  const camera = new THREE.PerspectiveCamera(65, 16 / 9, 0.05, 260);
  scene.add(camera);
  const orbit = new OrbitControls(camera, canvas);
  orbit.enableDamping = true;
  orbit.dampingFactor = 0.08;
  orbit.maxPolarAngle = Math.PI * 0.48;
  orbit.enabled = false;

  const hemi = new THREE.HemisphereLight(0xffffff, 0xd8d4c8, 1.25);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfffaf0, 1.55);
  sun.position.set(32, 54, 24);
  sun.castShadow = true;
  sun.shadow.mapSize.width = 2048;
  sun.shadow.mapSize.height = 2048;
  sun.shadow.camera.near = 5;
  sun.shadow.camera.far = 150;
  sun.shadow.camera.left = -45;
  sun.shadow.camera.right = 45;
  sun.shadow.camera.top = 45;
  sun.shadow.camera.bottom = -45;
  sun.shadow.bias = -0.0004;
  scene.add(sun);

  const rim = new THREE.DirectionalLight(0xdbeafe, 0.55);
  rim.position.set(-28, 24, -22);
  scene.add(rim);

  const mapGroup = new THREE.Group();
  const agentGroup = new THREE.Group();
  const tracerGroup = new THREE.Group();
  const fxGroup = new THREE.Group();
  scene.add(mapGroup, agentGroup, tracerGroup, fxGroup);

  const povGunGroup = new THREE.Group();
  const povCeramicMat = new THREE.MeshStandardMaterial({ color: 0xf7f5f0, roughness: 0.3, metalness: 0.1 });
  const povDarkMat = new THREE.MeshStandardMaterial({ color: 0x22252c, roughness: 0.45, metalness: 0.25 });
  const povAccentMat = new THREE.MeshPhysicalMaterial({ color: 0xe86a33, roughness: 0.18, metalness: 0.05, clearcoat: 1.0, clearcoatRoughness: 0.12 });
  const povBody = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.11, 0.56), povCeramicMat);
  povBody.position.set(0.24, -0.21, -0.44);
  povGunGroup.add(povBody);
  const povBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.36, 10), povDarkMat);
  povBarrel.rotation.x = Math.PI / 2;
  povBarrel.position.set(0.24, -0.19, -0.82);
  povGunGroup.add(povBarrel);
  const povRail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.03, 0.36), povAccentMat);
  povRail.position.set(0.24, -0.145, -0.46);
  povGunGroup.add(povRail);
  const povHand = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 12), povAccentMat);
  povHand.scale.set(1.0, 0.85, 1.35);
  povHand.position.set(0.24, -0.25, -0.34);
  povGunGroup.add(povHand);
  const povMuzzle = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 10, 10),
    new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0 })
  );
  povMuzzle.position.set(0.24, -0.19, -1.04);
  povGunGroup.add(povMuzzle);
  povGunGroup.visible = false;
  camera.add(povGunGroup);

  const st = {
    replay: null,
    playing: true,
    speed: 1,
    killSlowMo: true,
    time: 0,
    camMode: 'orbit',
    selectedAgent: 0,
    directorAgent: 0,
    directorHold: 0,
    lastTs: 0,
    lastShotTick: -1,
    lastKillTick: -1,
    activeTracers: [],
    activeKillFx: [],
    agentMeshes: [],
    camLookTarget: new THREE.Vector3(),
    povRecoil: 0,
    keys: new Set(),
    rafId: 0
  };

  function resize() {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (w > 0 && h > 0) {
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
  }

  function clearGroup(g) {
    while (g.children.length) {
      const c = g.children[0];
      g.remove(c);
    }
  }

  function buildMap(mapData) {
    clearGroup(mapGroup);
    const floorW = mapData.width + 32;
    const floorD = mapData.depth + 32;
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(floorW, floorD),
      new THREE.MeshStandardMaterial({
        map: createCeramicGridTexture(),
        roughness: 0.88,
        metalness: 0.02
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(mapData.width * 0.5, 0, mapData.depth * 0.5);
    floor.receiveShadow = true;
    mapGroup.add(floor);

    for (const b of mapData.boxes) {
      const sx = Math.max(0.05, b.max[0] - b.min[0]);
      const sy = Math.max(0.05, b.max[1] - b.min[1]);
      const sz = Math.max(0.05, b.max[2] - b.min[2]);
      const geo = new THREE.BoxGeometry(sx, sy, sz);

      let color = 0xe7e4dc;
      let roughness = 0.72;
      let metalness = 0.04;

      if (b.material === 'crate') {
        color = 0xdad5c9;
        roughness = 0.58;
      } else if (b.material === 'energy_crate') {
        color = 0xe86a33;
        roughness = 0.42;
      } else if (b.material === 'trim') {
        color = 0x84c5b2;
        roughness = 0.5;
      } else if (sy > 4.5) {
        color = 0xe3dfd5;
      }

      const mesh = new THREE.Mesh(
        geo,
        new THREE.MeshStandardMaterial({ color, roughness, metalness })
      );
      mesh.position.set(
        (b.min[0] + b.max[0]) * 0.5,
        (b.min[1] + b.max[1]) * 0.5,
        (b.min[2] + b.max[2]) * 0.5
      );
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mapGroup.add(mesh);

      const edges = new THREE.EdgesGeometry(geo);
      const line = new THREE.LineSegments(
        edges,
        new THREE.LineBasicMaterial({ color: 0xc5c0b4, transparent: true, opacity: 0.65 })
      );
      line.position.copy(mesh.position);
      mapGroup.add(line);
    }
  }

  function buildArmouredGoops(operators) {
    clearGroup(agentGroup);
    st.agentMeshes.length = 0;

    for (let i = 0; i < operators.length; i++) {
      const pal = GOOP_PALETTE[i % GOOP_PALETTE.length];
      const root = new THREE.Group();

      const goopMat = new THREE.MeshPhysicalMaterial({
        color: pal.hex,
        roughness: 0.14,
        metalness: 0.04,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
        emissive: pal.hex,
        emissiveIntensity: 0.42
      });
      const glassMat = new THREE.MeshPhysicalMaterial({
        color: 0xeef6ff,
        roughness: 0.06,
        metalness: 0.05,
        transparent: true,
        opacity: 0.32,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        depthWrite: false
      });
      const armorDarkMat = new THREE.MeshStandardMaterial({
        color: 0x2c313c,
        roughness: 0.34,
        metalness: 0.42
      });
      const armorMidMat = new THREE.MeshStandardMaterial({
        color: 0x525a6b,
        roughness: 0.38,
        metalness: 0.32
      });
      const armorTrimMat = new THREE.MeshStandardMaterial({
        color: 0xe8e6df,
        roughness: 0.3,
        metalness: 0.18
      });
      const energyMat = new THREE.MeshBasicMaterial({ color: pal.hex });
      const eyeMat = new THREE.MeshBasicMaterial({ color: 0x0f1117 });
      const glossMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

      const bodyGroup = new THREE.Group();
      root.add(bodyGroup);

      const leftLeg = new THREE.Group();
      leftLeg.position.set(-0.14, 0.78, 0);
      const lHipGlow = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), goopMat);
      leftLeg.add(lHipGlow);
      const lThigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.24, 6, 12), armorDarkMat);
      lThigh.position.y = -0.2;
      lThigh.castShadow = true;
      leftLeg.add(lThigh);
      const lKnee = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 10), armorMidMat);
      lKnee.position.set(0, -0.38, 0.03);
      leftLeg.add(lKnee);
      const lShin = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.24, 6, 12), armorDarkMat);
      lShin.position.y = -0.54;
      lShin.castShadow = true;
      leftLeg.add(lShin);
      const lBoot = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.24), armorMidMat);
      lBoot.position.set(0, -0.72, 0.05);
      leftLeg.add(lBoot);
      bodyGroup.add(leftLeg);

      const rightLeg = new THREE.Group();
      rightLeg.position.set(0.14, 0.78, 0);
      const rHipGlow = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), goopMat);
      rightLeg.add(rHipGlow);
      const rThigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.24, 6, 12), armorDarkMat);
      rThigh.position.y = -0.2;
      rThigh.castShadow = true;
      rightLeg.add(rThigh);
      const rKnee = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 10), armorMidMat);
      rKnee.position.set(0, -0.38, 0.03);
      rightLeg.add(rKnee);
      const rShin = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.24, 6, 12), armorDarkMat);
      rShin.position.y = -0.54;
      rShin.castShadow = true;
      rightLeg.add(rShin);
      const rBoot = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.24), armorMidMat);
      rBoot.position.set(0, -0.72, 0.05);
      rightLeg.add(rBoot);
      bodyGroup.add(rightLeg);

      const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.24), armorDarkMat);
      pelvis.position.y = 0.82;
      pelvis.castShadow = true;
      bodyGroup.add(pelvis);

      const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.13, 0.28, 12), armorMidMat);
      waist.scale.set(1.05, 1.0, 0.85);
      waist.position.y = 1.0;
      waist.castShadow = true;
      bodyGroup.add(waist);

      const vestGroup = new THREE.Group();
      vestGroup.position.set(0, 1.24, 0);
      attachScultaPart(vestGroup, '/assets/models/operator_vest.glb', {
        pos: [0, 0, 0],
        rot: [0, Math.PI, 0],
        scale: 1.08,
        accentHex: pal.hex,
        accentNames: ['plate', 'shoulder']
      });
      bodyGroup.add(vestGroup);

      const chestCore = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.06, 0.04), energyMat);
      chestCore.position.set(0, 1.18, 0.22);
      bodyGroup.add(chestCore);

      const leftArm = new THREE.Group();
      leftArm.position.set(-0.36, 1.32, 0.02);
      const lShoulderGlow = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 10), goopMat);
      leftArm.add(lShoulderGlow);
      const leftPauldron = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 12), armorDarkMat);
      leftPauldron.scale.set(1.15, 0.85, 1.15);
      leftPauldron.position.set(-0.04, 0.06, 0);
      leftPauldron.castShadow = true;
      leftArm.add(leftPauldron);
      const lPauldronAccent = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.14), energyMat);
      lPauldronAccent.position.set(-0.14, 0.08, 0.04);
      leftArm.add(lPauldronAccent);
      const leftArmMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.34, 6, 12), armorDarkMat);
      leftArmMesh.position.set(0.03, -0.2, 0.14);
      leftArmMesh.rotation.x = -Math.PI * 0.32;
      leftArmMesh.castShadow = true;
      leftArm.add(leftArmMesh);
      bodyGroup.add(leftArm);

      const rightArm = new THREE.Group();
      rightArm.position.set(0.36, 1.32, 0.02);
      const rShoulderGlow = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 10), goopMat);
      rightArm.add(rShoulderGlow);
      const rightPauldron = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 12), armorDarkMat);
      rightPauldron.scale.set(1.15, 0.85, 1.15);
      rightPauldron.position.set(0.04, 0.06, 0);
      rightPauldron.castShadow = true;
      rightArm.add(rightPauldron);
      const rPauldronAccent = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.14), energyMat);
      rPauldronAccent.position.set(0.14, 0.08, 0.04);
      rightArm.add(rPauldronAccent);
      const rightArmMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.34, 6, 12), armorDarkMat);
      rightArmMesh.position.set(-0.02, -0.18, 0.16);
      rightArmMesh.rotation.x = -Math.PI * 0.38;
      rightArmMesh.castShadow = true;
      rightArm.add(rightArmMesh);
      bodyGroup.add(rightArm);

      const headGroup = new THREE.Group();
      headGroup.position.set(0, 1.66, 0);
      const headBlob = new THREE.Group();
      attachScultaPart(headBlob, '/assets/models/operator_helmet.glb', {
        pos: [0, 0, 0],
        rot: [0, Math.PI, 0],
        scale: 1.05,
        accentHex: pal.hex,
        accentNames: ['visor', 'crest']
      });
      headGroup.add(headBlob);
      bodyGroup.add(headGroup);

      const weaponGroup = new THREE.Group();
      weaponGroup.position.set(0.28, 1.14, 0.26);
      attachScultaPart(weaponGroup, '/assets/models/tactical_rifle.glb', {
        pos: [0, 0, 0.12],
        rot: [0, Math.PI, 0],
        scale: 1.15,
        accentHex: pal.hex,
        accentNames: ['lens']
      });
      const muzzle = new THREE.Mesh(
        new THREE.SphereGeometry(0.2, 10, 10),
        new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0 })
      );
      muzzle.position.z = 0.82;
      weaponGroup.add(muzzle);
      bodyGroup.add(weaponGroup);

      const disc = new THREE.Mesh(
        new THREE.CircleGeometry(0.56, 28),
        new THREE.MeshBasicMaterial({ color: pal.hex, side: THREE.DoubleSide, transparent: true, opacity: 0.2 })
      );
      disc.rotation.x = -Math.PI / 2;
      disc.position.y = 0.03;
      root.add(disc);

      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.52, 0.62, 28),
        new THREE.MeshBasicMaterial({ color: pal.hex, side: THREE.DoubleSide, transparent: true, opacity: 0.92 })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.05;
      root.add(ring);

      const coneGeo = new THREE.ConeGeometry(0.28, 0.62, 3);
      coneGeo.rotateX(Math.PI / 2);
      const dirArrow = new THREE.Mesh(
        coneGeo,
        new THREE.MeshBasicMaterial({ color: pal.hex, transparent: true, opacity: 0.95 })
      );
      dirArrow.position.set(0, 0.07, 0.9);
      root.add(dirArrow);

      agentGroup.add(root);
      st.agentMeshes.push({
        root,
        bodyGroup,
        torso,
        pelvis,
        headGroup,
        headBlob,
        leftLeg,
        rightLeg,
        leftArm,
        rightArm,
        weaponGroup,
        muzzle,
        ring,
        disc,
        dirArrow
      });
    }
  }

  function resolveCameraCollision(origin, desired) {
    if (!st.replay?.map?.boxes) return desired;
    const dir = new THREE.Vector3().subVectors(desired, origin);
    const maxDist = dir.length();
    if (maxDist < 0.05) return desired;
    const invX = Math.abs(dir.x) > 1e-6 ? 1 / dir.x : 1e9;
    const invY = Math.abs(dir.y) > 1e-6 ? 1 / dir.y : 1e9;
    const invZ = Math.abs(dir.z) > 1e-6 ? 1 / dir.z : 1e9;
    let bestT = 1.0;
    const pad = 0.24;
    for (const b of st.replay.map.boxes) {
      const tx1 = (b.min[0] - pad - origin.x) * invX;
      const tx2 = (b.max[0] + pad - origin.x) * invX;
      let tmin = Math.min(tx1, tx2);
      let tmax = Math.max(tx1, tx2);
      const ty1 = (b.min[1] - pad - origin.y) * invY;
      const ty2 = (b.max[1] + pad - origin.y) * invY;
      tmin = Math.max(tmin, Math.min(ty1, ty2));
      tmax = Math.min(tmax, Math.max(ty1, ty2));
      const tz1 = (b.min[2] - pad - origin.z) * invZ;
      const tz2 = (b.max[2] + pad - origin.z) * invZ;
      tmin = Math.max(tmin, Math.min(tz1, tz2));
      tmax = Math.min(tmax, Math.max(tz1, tz2));
      if (tmax >= Math.max(0, tmin) && tmin > 0 && tmin < bestT) {
        bestT = tmin;
      }
    }
    if (bestT < 1.0) {
      return origin.clone().addScaledVector(dir, Math.max(0.1, bestT - 0.08));
    }
    return desired;
  }

  function spawnTracer(shot) {
    const start = new THREE.Vector3(...shot.start);
    const end = new THREE.Vector3(...shot.end);
    const dir = new THREE.Vector3().subVectors(end, start);
    const len = dir.length();
    if (len < 0.1) return;

    const pal = GOOP_PALETTE[shot.shooter_id % GOOP_PALETTE.length];
    const group = new THREE.Group();
    group.position.copy(start).addScaledVector(dir, 0.5);
    group.lookAt(end);

    const coreGeo = new THREE.CylinderGeometry(0.06, 0.06, len, 6);
    coreGeo.rotateX(Math.PI / 2);
    const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.98 });
    group.add(new THREE.Mesh(coreGeo, coreMat));

    const haloGeo = new THREE.CylinderGeometry(0.15, 0.15, len, 6);
    haloGeo.rotateX(Math.PI / 2);
    const haloMat = new THREE.MeshBasicMaterial({ color: pal.hex, transparent: true, opacity: 0.55 });
    group.add(new THREE.Mesh(haloGeo, haloMat));

    tracerGroup.add(group);

    const impactMat = new THREE.MeshBasicMaterial({ color: pal.hex, transparent: true, opacity: 0.95 });
    const impactMesh = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 8), impactMat);
    impactMesh.position.copy(end);
    tracerGroup.add(impactMesh);

    st.activeTracers.push({ group, coreMat, haloMat, impactMesh, impactMat, ttl: 0.4, maxTtl: 0.4 });
    const shooterMesh = st.agentMeshes[shot.shooter_id];
    if (shooterMesh) shooterMesh.muzzle.material.opacity = 1.0;
    if (st.camMode === 'pov' && shot.shooter_id === st.selectedAgent) {
      st.povRecoil = 1.0;
      povMuzzle.material.opacity = 1.0;
    }
  }

  function spawnKillFx(kill, victimPos) {
    const pal = GOOP_PALETTE[kill.killer_id % GOOP_PALETTE.length];
    const fxColor = kill.headshot ? 0xf59e0b : pal.hex;

    const ringGeo = new THREE.RingGeometry(0.28, 0.62, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({ color: fxColor, side: THREE.DoubleSide, transparent: true, opacity: 0.95 });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.position.set(victimPos.x, 0.12, victimPos.z);
    fxGroup.add(ringMesh);

    const sparks = [];
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + Math.random() * 0.3;
      const spd = 2.8 + Math.random() * 3.5;
      const spMat = new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xffffff : fxColor, transparent: true, opacity: 1.0 });
      const spMesh = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 8), spMat);
      spMesh.position.set(victimPos.x, 1.1, victimPos.z);
      fxGroup.add(spMesh);
      sparks.push({ mesh: spMesh, mat: spMat, vx: Math.cos(a) * spd, vy: 2.6 + Math.random() * 3.0, vz: Math.sin(a) * spd });
    }
    st.activeKillFx.push({ ringMesh, ringMat, sparks, ttl: 1.15, maxTtl: 1.15 });
    callbacks.onKill?.(kill);
  }

  function setCameraMode(mode, preserveView = false) {
    st.camMode = mode;
    orbit.enabled = mode === 'orbit';
    if (mode === 'topdown' && st.replay) {
      const cx = st.replay.map.width * 0.5;
      const cz = st.replay.map.depth * 0.5;
      camera.position.set(cx, 54, cz + 0.01);
      camera.lookAt(cx, 0, cz);
    } else if (mode === 'orbit' && st.replay) {
      if (preserveView) {
        const d = new THREE.Vector3();
        camera.getWorldDirection(d);
        orbit.target.copy(camera.position).addScaledVector(d, 10);
        orbit.update();
      } else {
        const cx = st.replay.map.width * 0.5;
        const cz = st.replay.map.depth * 0.5;
        camera.position.set(cx + 22, 28, cz + 26);
        orbit.target.set(cx, 1.0, cz);
        orbit.update();
      }
    }
  }

  function step(dt) {
    if (!st.replay || !st.replay.frames.length) return;
    const frames = st.replay.frames;
    const rate = st.replay.tick_rate;

    let slowMo = false;
    if (st.playing && st.killSlowMo && st.replay.kills.length) {
      slowMo = st.replay.kills.some((k) => st.time >= k.time - 0.35 && st.time <= k.time + 0.75);
    }

    if (st.playing) {
      st.time += dt * (slowMo ? st.speed * 0.25 : st.speed);
      if (st.time >= st.replay.duration) {
        st.time = 0;
        st.lastShotTick = -1;
        st.lastKillTick = -1;
      }
    }

    const exactIdx = st.time * rate;
    const idx0 = Math.min(frames.length - 1, Math.max(0, Math.floor(exactIdx)));
    const idx1 = Math.min(frames.length - 1, idx0 + 1);
    const alpha = exactIdx - idx0;
    const f0 = frames[idx0];
    const f1 = frames[idx1];

    if (f0.tick < st.lastShotTick) st.lastShotTick = f0.tick - 1;
    for (const s of st.replay.shots) {
      if (s.tick > st.lastShotTick && s.tick <= f0.tick) spawnTracer(s);
    }
    st.lastShotTick = f0.tick;

    if (f0.tick < st.lastKillTick) st.lastKillTick = f0.tick - 1;
    for (const k of st.replay.kills) {
      if (k.tick > st.lastKillTick && k.tick <= f0.tick) {
        const v = f0.agents[k.victim_id];
        if (v) spawnKillFx(k, new THREE.Vector3(...v.pos));
      }
    }
    st.lastKillTick = f0.tick;

    for (let i = st.activeTracers.length - 1; i >= 0; i--) {
      const tr = st.activeTracers[i];
      tr.ttl -= dt;
      if (tr.ttl <= 0) {
        tracerGroup.remove(tr.group, tr.impactMesh);
        st.activeTracers.splice(i, 1);
      } else {
        const frac = tr.ttl / tr.maxTtl;
        tr.coreMat.opacity = 0.98 * frac;
        tr.haloMat.opacity = 0.55 * frac;
        tr.impactMat.opacity = 0.95 * frac;
        tr.impactMesh.scale.setScalar(0.7 + (1 - frac) * 1.4);
      }
    }

    for (let i = st.activeKillFx.length - 1; i >= 0; i--) {
      const fx = st.activeKillFx[i];
      fx.ttl -= dt;
      if (fx.ttl <= 0) {
        fxGroup.remove(fx.ringMesh);
        for (const sp of fx.sparks) fxGroup.remove(sp.mesh);
        st.activeKillFx.splice(i, 1);
      } else {
        const frac = fx.ttl / fx.maxTtl;
        fx.ringMesh.scale.setScalar(1 + (1 - frac) * 6.5);
        fx.ringMat.opacity = 0.95 * frac;
        for (const sp of fx.sparks) {
          sp.vy -= 9.8 * dt;
          sp.mesh.position.x += sp.vx * dt;
          sp.mesh.position.y = Math.max(0.08, sp.mesh.position.y + sp.vy * dt);
          sp.mesh.position.z += sp.vz * dt;
          sp.mat.opacity = frac;
        }
      }
    }

    const w = container.clientWidth;
    const h = container.clientHeight;
    const proj = new THREE.Vector3();
    const labels = [];

    for (let i = 0; i < f0.agents.length; i++) {
      const a0 = f0.agents[i];
      const a1 = f1.agents[i];
      const m = st.agentMeshes[i];
      if (!m) continue;

      m.muzzle.material.opacity = Math.max(0, m.muzzle.material.opacity - dt * 10);
      const x = THREE.MathUtils.lerp(a0.pos[0], a1.pos[0], alpha);
      const y = THREE.MathUtils.lerp(a0.pos[1], a1.pos[1], alpha);
      const z = THREE.MathUtils.lerp(a0.pos[2], a1.pos[2], alpha);
      let dyaw = a1.yaw - a0.yaw;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      const yaw = a0.yaw + dyaw * alpha;

      const moving = Math.hypot(a1.pos[0] - a0.pos[0], a1.pos[2] - a0.pos[2]) > 0.02;
      const phase = st.time * 11 + i * 1.7;
      const liquidWave = Math.sin(st.time * 4.5 + i * 1.3);
      const liquidWave2 = Math.cos(st.time * 6.2 + i * 2.1);
      const bob = moving ? Math.abs(Math.sin(phase)) * 0.065 : liquidWave * 0.02;
      const stride = moving ? Math.sin(phase) * 0.55 : 0;

      const isSelfPov = st.camMode === 'pov' && i === st.selectedAgent;
      m.root.visible = a0.alive;
      m.bodyGroup.visible = !isSelfPov;
      m.ring.visible = !isSelfPov;
      m.disc.visible = !isSelfPov;
      m.dirArrow.visible = !isSelfPov;
      m.root.position.set(x, y, z);
      m.root.rotation.y = yaw;
      m.bodyGroup.position.y = bob;
      m.bodyGroup.scale.y = a0.crouching ? 0.78 : 1.0;

      m.headBlob.scale.set(1.0 + liquidWave2 * 0.07, 1.0 - liquidWave2 * 0.06, 1.0 + liquidWave * 0.06);
      m.headBlob.position.y = liquidWave * 0.025;
      m.leftLeg.rotation.x = stride;
      m.rightLeg.rotation.x = -stride;
      m.leftArm.rotation.x = -stride * 0.25;
      m.rightArm.rotation.x = stride * 0.18;

      if (a0.alive && !isSelfPov) {
        proj.set(x, y + 2.05, z);
        proj.project(camera);
        if (proj.z < 1) {
          labels.push({
            id: i,
            name: st.replay.operators[i].name,
            color: GOOP_PALETTE[i % GOOP_PALETTE.length].css,
            x: (proj.x * 0.5 + 0.5) * w,
            y: (-proj.y * 0.5 + 0.5) * h,
            hp: Math.round(a0.hp)
          });
        }
      }
    }

    st.directorHold -= dt;
    const recentKill = st.replay.kills.find((k) => st.time >= k.time - 0.8 && st.time <= k.time + 1.5);
    if (recentKill && st.directorAgent !== recentKill.killer_id) {
      st.directorAgent = recentKill.killer_id;
      st.directorHold = 2.5;
    } else {
      const cur = f0.agents[st.directorAgent];
      if (!cur || !cur.alive || st.directorHold <= 0) {
        const alive = f0.agents.find((a) => a.alive);
        if (alive) {
          st.directorAgent = alive.id;
          st.directorHold = 3.0;
        }
      }
    }

    const focusId = st.camMode === 'director' ? st.directorAgent : st.selectedAgent;
    const focusMesh = st.agentMeshes[focusId];
    const focusA = f0.agents[focusId];
    const focusNext = f1.agents[focusId] || focusA;

    if (st.camMode !== 'pov') {
      povGunGroup.visible = false;
    }

    if (st.camMode === 'topdown') {
      const cx = st.replay.map.width * 0.5;
      const cz = st.replay.map.depth * 0.5;
      camera.position.lerp(new THREE.Vector3(cx, 54, cz + 0.01), 0.14);
      camera.lookAt(cx, 0, cz);
    } else if (st.camMode === 'orbit') {
      orbit.update();
    } else if (focusMesh && focusA) {
      const pos = focusMesh.root.position;
      const yaw = focusMesh.root.rotation.y;
      const pitch = THREE.MathUtils.lerp(focusA.pitch, focusNext.pitch, alpha);
      const fwd = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));

      if (st.camMode === 'pov') {
        const eyeY = focusA.crouching ? 1.24 : 1.56;
        const eye = new THREE.Vector3(pos.x, pos.y + eyeY, pos.z);
        camera.position.copy(eye);
        camera.lookAt(eye.clone().add(fwd.clone().multiplyScalar(24)));

        const pal = GOOP_PALETTE[focusId % GOOP_PALETTE.length];
        povAccentMat.color.setHex(pal.hex);
        povGunGroup.visible = focusA.alive;
        st.povRecoil = Math.max(0, st.povRecoil - dt * 9);
        povMuzzle.material.opacity = Math.max(0, povMuzzle.material.opacity - dt * 14);
        const moving = Math.hypot(focusNext.pos[0] - focusA.pos[0], focusNext.pos[2] - focusA.pos[2]) > 0.02;
        const swayX = moving ? Math.sin(st.time * 10) * 0.012 : Math.sin(st.time * 2.4) * 0.003;
        const swayY = moving ? Math.abs(Math.cos(st.time * 10)) * 0.012 : Math.cos(st.time * 2.4) * 0.003;
        povGunGroup.position.set(swayX, -swayY, st.povRecoil * 0.06);
        povGunGroup.rotation.x = st.povRecoil * 0.08;
      } else {
        povGunGroup.visible = false;
        const target = new THREE.Vector3(pos.x, pos.y + 1.35, pos.z);
        const desired = new THREE.Vector3(
          pos.x - Math.sin(yaw) * 4.8 + Math.cos(yaw) * 1.4,
          pos.y + 3.4,
          pos.z - Math.cos(yaw) * 4.8 - Math.sin(yaw) * 1.4
        );
        camera.position.lerp(resolveCameraCollision(target, desired), 0.14);
        st.camLookTarget.lerp(target.clone().add(fwd.clone().multiplyScalar(8)), 0.22);
        camera.lookAt(st.camLookTarget);
      }
    }

    callbacks.onFrame?.({
      time: st.time,
      duration: st.replay.duration,
      slowMo,
      focusId,
      frame: f0,
      labels
    });
  }

  function animate(ts) {
    st.rafId = requestAnimationFrame(animate);
    const dt = Math.min(0.05, (ts - (st.lastTs || ts)) / 1000);
    st.lastTs = ts;
    step(dt);
    renderer.render(scene, camera);
  }

  window.addEventListener('resize', resize);
  st.rafId = requestAnimationFrame(animate);

  return {
    loadReplay(data) {
      st.replay = data;
      st.time = 0;
      st.lastShotTick = -1;
      st.lastKillTick = -1;
      buildMap(data.map);
      buildArmouredGoops(data.operators);
      setCameraMode(st.camMode, false);
      resize();
    },
    setPlaying(v) { st.playing = v; },
    setSpeed(v) { st.speed = v; },
    setKillSlowMo(v) { st.killSlowMo = v; },
    setCameraMode,
    setSelectedAgent(id) { st.selectedAgent = id; },
    seek(t) {
      st.time = t;
      st.lastShotTick = -1;
      st.lastKillTick = -1;
    },
    resize,
    dispose() {
      cancelAnimationFrame(st.rafId);
      window.removeEventListener('resize', resize);
      renderer.dispose();
    }
  };
}
