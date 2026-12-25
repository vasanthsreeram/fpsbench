// The arena around the operators: floor, walls, crates, lights and sky. Every box of the replay
// keeps its exact place and size; what is added on top is paint, light and a few centimetres of trim.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** The two ranges have no zones, no signs on the floor and no lamps. The long one is for the sniper test. */
export const LONG = 'LONG RANGE';
const isRange = (map) => map.name === 'PRACTICE RANGE' || map.name === LONG;

const ZONES = { a: '#ff8a3d', b: '#4aa8ff', c: '#3ddc97', mid: '#ffc45c', bay: '#ff9f5a' };

/** The color of the part of the map a point is in, as the match divides it. */
function zoneTint(x, z, w, d) {
  // The practice range is small and has no zones.
  if (w < 40) return ZONES.b;
  const u = (x / w) * 60;
  const v = (z / d) * 52;
  if (v < 8.5 || v > 39) return '#9c9a96';
  if (u < 19.5) return ZONES.a;
  if (u < 39) return v < 23.5 ? ZONES.b : ZONES.mid;
  if (v < 22) return ZONES.c;
  return u < 50 ? ZONES.bay : ZONES.c;
}

function paint(w, h, draw, { srgb = true, repeat = false } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

// The same "random" marks on every load.
function dice(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

function speckle(g, w, h, n, seed, alpha) {
  const r = dice(seed);
  for (let i = 0; i < n; i++) {
    g.fillStyle = r() < 0.5 ? `rgba(0,0,0,${alpha * r()})` : `rgba(255,255,255,${alpha * r()})`;
    const s = 1 + r() * 2.5;
    g.fillRect(r() * w, r() * h, s, s);
  }
}

function stains(g, w, h, n, seed, alpha) {
  const r = dice(seed);
  for (let i = 0; i < n; i++) {
    const x = r() * w;
    const y = r() * h;
    const s = (0.05 + r() * 0.22) * w;
    const f = g.createRadialGradient(x, y, 0, x, y, s);
    const c = r() < 0.6 ? '0,0,0' : '255,255,255';
    f.addColorStop(0, `rgba(${c},${alpha * r()})`);
    f.addColorStop(1, `rgba(${c},0)`);
    g.fillStyle = f;
    g.fillRect(0, 0, w, h);
  }
}

/** Cast concrete with panel joints and bolt holes: 4 m wide, 4 m high. `calm` is clean, so nothing distracts from a small person. */
const wallColor = (calm) =>
  paint(1024, 1024, (g, w, h) => {
    g.fillStyle = '#cfcbc4';
    g.fillRect(0, 0, w, h);
    stains(g, w, h, 26, 5, calm ? 0.03 : 0.09);
    if (!calm) speckle(g, w, h, 9000, 11, 0.1);
    const r = dice(77);
    for (let y = 0; y < 2; y++) {
      for (let x = 0; x < 2; x++) {
        g.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${0.015 + r() * 0.035})`;
        g.fillRect(x * 512, y * 512, 512, 512);
      }
    }
    for (let k = 0; k < 2; k++) {
      g.fillStyle = 'rgba(30,30,34,0.5)';
      g.fillRect(k * 512 - 3, 0, 6, h);
      g.fillRect(0, k * 512 - 3, w, 6);
      g.fillStyle = 'rgba(255,255,255,0.28)';
      g.fillRect(k * 512 + 3, 0, 2, h);
      g.fillRect(0, k * 512 + 3, w, 2);
    }
    for (let y = 0; y < 2; y++) {
      for (let x = 0; x < 2; x++) {
        for (const [a, b] of [[60, 60], [452, 60], [60, 452], [452, 452]]) {
          g.fillStyle = 'rgba(25,25,28,0.55)';
          g.beginPath();
          g.arc(x * 512 + a, y * 512 + b, 7, 0, 7);
          g.fill();
          g.strokeStyle = 'rgba(255,255,255,0.25)';
          g.lineWidth = 2;
          g.beginPath();
          g.arc(x * 512 + a, y * 512 + b + 1.5, 8, 0.2, 2.9);
          g.stroke();
        }
      }
    }
    // Rain marks under the joints
    for (let i = 0; i < (calm ? 0 : 34); i++) {
      const x = r() * w;
      const y = r() < 0.5 ? 0 : 512;
      const len = 60 + r() * 260;
      const f = g.createLinearGradient(0, y, 0, y + len);
      f.addColorStop(0, `rgba(40,38,34,${0.05 + r() * 0.09})`);
      f.addColorStop(1, 'rgba(40,38,34,0)');
      g.fillStyle = f;
      g.fillRect(x, y, 3 + r() * 14, len);
    }
  }, { repeat: true });

const crateFace = (kind) =>
  paint(512, 512, (g, w) => {
    const energy = kind === 'energy';
    g.fillStyle = energy ? '#39404b' : '#9a7a50';
    g.fillRect(0, 0, w, w);
    if (!energy) {
      const r = dice(31);
      for (let i = 0; i < 6; i++) {
        g.fillStyle = `rgba(${r() < 0.5 ? '40,22,8' : '255,226,180'},${0.05 + r() * 0.12})`;
        g.fillRect(0, i * 86, w, 82);
        g.fillStyle = 'rgba(30,18,8,0.65)';
        g.fillRect(0, i * 86 - 3, w, 5);
        for (let k = 0; k < 16; k++) {
          g.strokeStyle = `rgba(50,30,12,${r() * 0.24})`;
          g.lineWidth = 1 + r() * 1.5;
          g.beginPath();
          const y = i * 86 + r() * 82;
          g.moveTo(0, y);
          g.bezierCurveTo(150, y + r() * 12 - 6, 350, y + r() * 12 - 6, w, y);
          g.stroke();
        }
      }
    }
    speckle(g, w, w, 2600, 9, 0.12);
    const frame = energy ? '#1d2128' : '#3d4148';
    const light = energy ? '#5c6675' : '#6d737d';
    const bar = (x, y, a, b) => {
      g.fillStyle = 'rgba(0,0,0,0.4)';
      g.fillRect(x - 6, y - 6, a + 12, b + 12);
      g.fillStyle = frame;
      g.fillRect(x, y, a, b);
      g.fillStyle = light;
      g.fillRect(x, y, a, 4);
      g.fillRect(x, y, 4, b);
    };
    bar(0, 0, w, 52);
    bar(0, 460, w, 52);
    bar(0, 0, 52, w);
    bar(460, 0, 52, w);
    g.fillStyle = light;
    for (const x of [26, 486]) for (const y of [26, 256, 486]) {
      g.beginPath();
      g.arc(x, y, 8, 0, 7);
      g.fill();
    }
    if (energy) {
      bar(150, 110, 212, 292);
      g.fillStyle = '#0e1116';
      g.fillRect(176, 136, 160, 240);
      g.fillStyle = '#e8b93b';
      for (let i = -2; i < 12; i++) {
        g.save();
        g.beginPath();
        g.rect(60, 428, 392, 24);
        g.clip();
        g.translate(60 + i * 44, 428);
        g.transform(1, 0, -0.8, 1, 0, 0);
        g.fillRect(20, 0, 22, 24);
        g.restore();
      }
    } else {
      bar(52, 230, 408, 52);
      g.fillStyle = 'rgba(240,236,226,0.8)';
      g.font = '800 46px "JetBrains Mono", monospace';
      g.fillText('LL-07', 92, 160);
      g.font = '700 22px "JetBrains Mono", monospace';
      g.fillText('KEEP DRY', 92, 190);
    }
  });

const crateGlow = () =>
  paint(512, 512, (g, w) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, w, w);
    g.shadowColor = '#fff';
    g.shadowBlur = 16;
    g.fillStyle = '#fff';
    for (let i = 0; i < 5; i++) g.fillRect(192, 156 + i * 44, 128, 20);
    g.fillRect(66, 96, 8, 320);
    g.fillRect(438, 96, 8, 320);
  });

/** The whole floor in one picture: tiles, zone colors, markings and the soft dark along walls. */
function floorColor(map, high) {
  // The long range is far too big for so many pixels, and nobody sees its floor from close by.
  const k = map.name === LONG ? 24 : high ? 64 : 34;
  return paint(Math.round(map.width * k), Math.round(map.depth * k), (g, w, h) => {
    g.fillStyle = '#7b7f87';
    g.fillRect(0, 0, w, h);
    const r = dice(4242);
    const tile = 2 * k;
    for (let z = 0; z < map.depth; z += 2) {
      for (let x = 0; x < map.width; x += 2) {
        g.globalAlpha = 0.1;
        g.fillStyle = map.name === LONG ? ZONES.b : zoneTint(x + 1, z + 1, map.width, map.depth);
        g.fillRect(x * k, z * k, tile, tile);
        g.globalAlpha = 1;
        g.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${r() * 0.07})`;
        g.fillRect(x * k, z * k, tile, tile);
      }
    }
    if (map.name !== LONG) speckle(g, w, h, high ? 90000 : 26000, 3, 0.11);
    stains(g, w, h, 40, 8, 0.1);
    g.fillStyle = 'rgba(22,24,29,0.5)';
    for (let x = 0; x <= map.width; x += 2) g.fillRect(x * k - 1.5, 0, 3, h);
    if (map.name !== LONG) for (let z = 0; z <= map.depth; z += 2) g.fillRect(0, z * k - 1.5, w, 3); // From far away these run together
    g.fillStyle = 'rgba(255,255,255,0.1)';
    for (let x = 0; x <= map.width; x += 2) g.fillRect(x * k + 1.5, 0, 1.5, h);
    if (map.name !== LONG) for (let z = 0; z <= map.depth; z += 2) g.fillRect(0, z * k + 1.5, w, 1.5);

    // Site letters and lane lines
    const u = map.width / 60;
    const v = map.depth / 52;
    const sign = (text, x, z, size, color) => {
      g.save();
      g.translate(x * u * k, z * v * k);
      g.globalAlpha = 0.5;
      g.strokeStyle = color;
      g.lineWidth = 0.12 * k;
      const s = size * 0.62 * k;
      g.strokeRect(-s, -s, 2 * s, 2 * s);
      g.fillStyle = color;
      g.font = `800 ${size * k}px "Plus Jakarta Sans", sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text, 0, size * k * 0.05);
      g.restore();
    };
    // These belong to the arena.
    if (!isRange(map)) {
    sign('A', 6.3, 20.0, 3.4, ZONES.a);
    sign('B', 30, 11.8, 3.2, ZONES.b);
    sign('C', 53.6, 19.8, 3.4, ZONES.c);
    sign('M', 30, 27.4, 2.8, ZONES.mid);
    g.globalAlpha = 0.42;
    g.fillStyle = '#f2d36b';
    const dash = (x0, z0, x1, z1) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      for (let i = 0; i < len; i += 1.5) {
        g.save();
        g.translate((x0 + ((x1 - x0) * i) / len) * u * k, (z0 + ((z1 - z0) * i) / len) * v * k);
        g.rotate(Math.atan2(z1 - z0, x1 - x0));
        g.fillRect(0, -0.045 * k, 0.8 * k, 0.09 * k);
        g.restore();
      }
    };
    dash(2.5, 41.5, 57.5, 41.5);
    dash(2.5, 7.2, 57.5, 7.2);
    dash(4.9, 24, 4.9, 39);
    dash(55, 24, 55, 39);
    dash(30, 33.5, 30, 41);
    }
    g.globalAlpha = 1;

    // Soft contact shadow, painted once
    g.shadowColor = 'rgba(0,0,0,0.85)';
    g.fillStyle = '#23262c';
    for (const blur of [1.1, 0.35]) {
      g.shadowBlur = blur * k;
      for (const b of map.boxes) {
        if (b.min[1] > 0.1) continue;
        g.fillRect(b.min[0] * k, b.min[2] * k, (b.max[0] - b.min[0]) * k, (b.max[2] - b.min[2]) * k);
      }
    }
  });
}

/** A box in map coordinates whose texture has one size everywhere, a little darker near the floor. */
function mapBox(b, color, size, grow = 0) {
  const lo = b.min.map((x, i) => x - (i === 1 ? 0 : grow));
  const hi = b.max.map((x) => x + grow);
  const g = new THREE.BoxGeometry(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1, 5, 1);
  g.translate((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2);
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const uv = g.attributes.uv;
  const colors = new Float32Array(p.count * 3);
  const c = new THREE.Color(color);
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    if (size) {
      if (Math.abs(n.getX(i)) > 0.5) uv.setXY(i, z / size, y / size);
      else if (Math.abs(n.getY(i)) > 0.5) uv.setXY(i, x / size, z / size);
      else uv.setXY(i, x / size, y / size);
    }
    const shade = b.min[1] < 0.1 ? 0.72 + 0.28 * Math.min(1, y / 1.6) : 1;
    colors.set([c.r * shade, c.g * shade, c.b * shade], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

const at = (x0, y0, z0, x1, y1, z1) => ({ min: [x0, y0, z0], max: [x1, y1, z1] });

export function buildMap(map, quality) {
  const group = new THREE.Group();
  const lists = { wall: [], dark: [], crate: [], energy: [], glow: [] };
  const mix = new THREE.Color();
  const neutral = new THREE.Color('#d6d2ca');

  for (const b of map.boxes) {
    const css = new THREE.Color().setRGB(b.color[0] / 255, b.color[1] / 255, b.color[2] / 255, THREE.SRGBColorSpace);
    const [x0, y0, z0] = b.min;
    const [x1, y1, z1] = b.max;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const zone = map.name === LONG ? ZONES.b : zoneTint(Math.min(Math.max(cx, 2), map.width - 2), cz, map.width, map.depth);
    if (b.material === 'crate') lists.crate.push(mapBox(b, '#ffffff', 0));
    else if (b.material === 'energy_crate') {
      const g = mapBox(b, '#ffffff', 0);
      g.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3));
      const c = new THREE.Color(zone);
      for (let i = 0; i < g.attributes.position.count; i++) g.attributes.glow.setXYZ(i, c.r, c.g, c.b);
      lists.energy.push(g);
    } else if (b.material === 'trim') {
      lists.dark.push(mapBox(b, '#3a3f49', 4));
      // Light strips along the long sides
      const along = x1 - x0 > z1 - z0;
      const y = map.name === LONG ? y1 - 0.06 : y0 + (y1 - y0) * 0.5; // On the long range it is the edge people run on.
      if (along) for (const z of [z0, z1]) lists.glow.push(mapBox(at(x0 + 0.15, y - 0.05, z - 0.02, x1 - 0.15, y + 0.05, z + 0.02), css, 0));
      else for (const x of [x0, x1]) lists.glow.push(mapBox(at(x - 0.02, y - 0.05, z0 + 0.15, x + 0.02, y + 0.05, z1 - 0.15), css, 0));
      if (y1 - y0 > 0.55 && map.name !== LONG) {
        if (along) lists.glow.push(mapBox(at(x0 + 0.3, y0 - 0.02, cz - 0.08, x1 - 0.3, y0 + 0.01, cz + 0.08), css, 0));
        else lists.glow.push(mapBox(at(cx - 0.08, y0 - 0.02, z0 + 0.3, cx + 0.08, y0 + 0.01, z1 - 0.3), css, 0));
      }
    } else {
      const platform = b.material === 'platform';
      mix.copy(neutral).lerp(css, platform ? 0.5 : map.name === LONG ? 0.8 : 0.24);
      lists.wall.push(mapBox(b, mix, 4));
      if (y1 - y0 > 2) {
        // Plinth, painted zone band and coping
        lists.dark.push(mapBox(at(x0, 0, z0, x1, 0.24, z1), '#474c56', 4, 0.03));
        lists.dark.push(mapBox(at(x0, y1 - 0.12, z0, x1, y1 + 0.02, z1), '#4c515c', 4, 0.05));
        const band = new THREE.Color(zone).lerp(new THREE.Color('#8d9097'), 0.25);
        lists.dark.push(mapBox(at(x0, y1 - 0.62, z0, x1, y1 - 0.42, z1), band, 4, 0.008));
      } else if (platform) {
        lists.glow.push(mapBox(at(x0, y1 - 0.09, z0, x1, y1 - 0.05, z1), zone, 0, 0.012));
      }
    }
  }

  const wallMap = wallColor(map.name === LONG);
  const materials = {
    wall: new THREE.MeshStandardMaterial({ map: wallMap, bumpMap: quality > 0 ? wallMap : null, bumpScale: 1.2, vertexColors: true, roughness: 0.9 }),
    dark: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.25 }),
    crate: new THREE.MeshStandardMaterial({ map: crateFace('wood'), vertexColors: true, roughness: 0.75, metalness: 0.05 }),
    energy: new THREE.MeshStandardMaterial({ map: crateFace('energy'), vertexColors: true, roughness: 0.45, metalness: 0.4, emissive: 0xffffff, emissiveMap: crateGlow(), emissiveIntensity: 3.4 }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(3, 3, 3) })
  };
  // Every energy crate glows in the color of its zone.
  materials.energy.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 glow;\nvarying vec3 vGlow;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vGlow;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vGlow;');
  };
  for (const [name, list] of Object.entries(lists)) {
    if (!list.length) continue;
    const mesh = new THREE.Mesh(mergeGeometries(list), materials[name]);
    mesh.castShadow = name !== 'glow';
    mesh.receiveShadow = name !== 'glow';
    group.add(mesh);
  }

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(map.width, map.depth).rotateX(-X90),
    new THREE.MeshStandardMaterial({ map: floorColor(map, quality > 1), roughness: 0.62, metalness: 0.08, envMapIntensity: 0.8 })
  );
  floor.position.set(map.width / 2, 0, map.depth / 2);
  floor.receiveShadow = true;
  group.add(floor);
  group.add(surroundings(map));

  if (quality > 0 && !isRange(map)) {
    const u = map.width / 60;
    const v = map.depth / 52;
    for (const [x, y, z, color, power] of [[9.7, 3.2, 13.2, ZONES.a, 26], [30, 3.6, 13.0, ZONES.b, 26], [49.7, 3.2, 12.8, ZONES.c, 26], [44.6, 3.0, 28.5, ZONES.bay, 18], [30, 3.0, 31.3, ZONES.mid, 16]]) {
      const l = new THREE.PointLight(color, power, 13, 1.8);
      l.position.set(x * u, y, z * v);
      group.add(l);
    }
  }
  return group;
}

const X90 = Math.PI / 2;

/** Two floors with windows, some of them lit. */
const facade = () =>
  paint(256, 256, (g, w, h) => {
    g.fillStyle = '#cfcac3';
    g.fillRect(0, 0, w, h);
    speckle(g, w, h, 900, 21, 0.1);
    g.fillStyle = 'rgba(40,40,46,0.4)';
    g.fillRect(0, 122, w, 7);
    for (let y = 0; y < 2; y++) for (let x = 0; x < 3; x++) {
      g.fillStyle = x === 1 && y === 0 ? '#ffce8a' : '#39424f';
      g.fillRect(20 + x * 80, 28 + y * 128, 56, 62);
      g.fillStyle = 'rgba(255,255,255,0.25)';
      g.fillRect(20 + x * 80, 90 + y * 128, 56, 4);
    }
  }, { repeat: true });

/** What lies beyond the walls: a plain, a ring of low buildings and hills in the haze. */
function surroundings(map) {
  const g = new THREE.Group();
  const cx = map.width / 2;
  const cz = map.depth / 2;
  const ground = new THREE.Mesh(new THREE.CircleGeometry(420, 48).rotateX(-X90), new THREE.MeshStandardMaterial({ color: '#75706a', roughness: 1 }));
  ground.position.set(cx, -0.06, cz);
  ground.receiveShadow = true;
  g.add(ground);
  const r = dice(99);
  const blocks = [];
  const lights = [];
  for (let i = 0; i < 90; i++) {
    const a = (i / 90) * Math.PI * 2 + r() * 0.05;
    const far = 62 + r() * 90;
    const w = 7 + r() * 13;
    const h = 3 + r() * r() * (far > 95 ? 34 : 11);
    const x = cx + Math.cos(a) * far * 1.1;
    const z = cz + Math.sin(a) * far;
    const c = new THREE.Color().setHSL(0.08 + r() * 0.05, 0.08 + r() * 0.08, 0.42 + r() * 0.16);
    // The steps of the long range reach far to the sides. No house may stand in them.
    if (map.name === LONG && Math.abs(x - cx) < 80 && Math.abs(z - cz) < 82) continue;
    blocks.push(mapBox(at(x - w / 2, 0, z - w / 2, x + w / 2, h, z + w / 2), c, 4));
    if (r() < 0.5) blocks.push(mapBox(at(x - w / 4, h, z - w / 5, x + w / 6, h + 1 + r() * 2.5, z + w / 5), c, 4));
    if (h > 12) lights.push(mapBox(at(x - 0.25, h, z - 0.25, x + 0.25, h + 0.5, z + 0.25), '#ff5a4a', 0));
  }
  const walls = mergeGeometries(blocks);
  const { normal, uv } = walls.attributes;
  for (let i = 0; i < uv.count; i++) if (normal.getY(i) > 0.5) uv.setXY(i, 0, 0);
  const city = new THREE.Mesh(walls, new THREE.MeshStandardMaterial({ map: facade(), vertexColors: true, roughness: 0.9 }));
  g.add(city);
  if (lights.length) g.add(new THREE.Mesh(mergeGeometries(lights), new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(3, 3, 3) })));
  return g;
}

export const SUN = new THREE.Vector3(-34, 46, 38);
/** On the long range the sun is behind the player, so people far away are lit from the front. */
export const SUN_LONG = new THREE.Vector3(-30, 34, -52);

/** Late afternoon: a warm horizon, thin clouds and the sun. */
export function makeSky() {
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(400, 32, 20),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { sun: { value: SUN.clone().normalize() } },
      vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        varying vec3 d; uniform vec3 sun;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a*n(p); p *= 2.03; a *= 0.5; } return s; }
        void main(){
          vec3 v = normalize(d);
          float up = clamp(v.y, 0.0, 1.0);
          vec3 c = mix(vec3(0.86, 0.72, 0.58), vec3(0.42, 0.58, 0.76), smoothstep(0.0, 0.22, up));
          c = mix(c, vec3(0.13, 0.27, 0.5), smoothstep(0.15, 0.85, up));
          vec2 p = v.xz / (v.y + 0.18) * 1.5;
          float cloud = smoothstep(0.5, 0.86, fbm(p + 3.1)) * smoothstep(0.02, 0.22, up);
          c = mix(c, vec3(1.0, 0.93, 0.85), cloud * 0.7);
          float s = max(dot(v, sun), 0.0);
          c += vec3(1.0, 0.75, 0.45) * pow(s, 12.0) * 0.22 + vec3(1.0, 0.85, 0.6) * pow(s, 900.0) * 6.0;
          gl_FragColor = vec4(c, 1.0);
        }`
    })
  );
  // Last of the solid things, so it is only worked out where it shows.
  sky.renderOrder = 10;
  return sky;
}
