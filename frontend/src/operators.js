// The five operators: how they look, and how they stand, walk, aim, reload and fall.
import * as THREE from 'three';
import { Parts, wear, box, rod, ball, shell, wedge, limb } from './geo.js';
import { makeWeapon, weaponKind } from './weapons.js';

const X = Math.PI / 2;
const UPPER_ARM = 0.275;
const FOREARM = 0.255;
const THIGH = 0.44;
const SHIN = 0.42;
const ANKLE = 0.085;
const NECK_TO_HEAD = 0.63;
const HEAD_STAND = 1.64;
const HEAD_CROUCH = 1.18;

const BLACK = '#17191e';
const KIT = '#24272e';
const KIT_2 = '#31353e';
const STRAP = '#3a3a38';
const STEEL = '#59616d';
const SKIN = '#c98d68';
const STYLES = ['striker', 'warden', 'optic', 'spark', 'ghost'];

/** Which operator a replay row means: by its picture, or by its place. */
export function styleOf(op, index) {
  const m = /([a-z]+)\.(?:jpe?g|png|webp)$/i.exec(op?.portrait || '');
  return m && STYLES.includes(m[1].toLowerCase()) ? m[1].toLowerCase() : STYLES[index % STYLES.length];
}

function tones(rgb, bright) {
  const base = new THREE.Color().setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, THREE.SRGBColorSpace);
  const hsl = {};
  base.getHSL(hsl);
  const at = (s, l) => new THREE.Color().setHSL(hsl.h, Math.min(1, hsl.s * s), l);
  if (bright) return { base, cloth: at(0.9, 0.42), dark: at(0.8, 0.32), plate: at(1, 0.5), glow: at(1, 0.5), pale: at(1, 0.6) };
  return { base, cloth: at(0.62, 0.17), dark: at(0.42, 0.1), plate: at(0.84, 0.33), glow: at(1, 0.5), pale: at(1, 0.6) };
}

const LOOKS = {
  striker: { wide: 1, arm: 1, leg: 1, sleeve: 'cloth', fore: 'cloth', pants: '#23262e', head: striker, gear: strikerGear },
  warden: { wide: 1.14, arm: 1.2, leg: 1.16, sleeve: '#262a31', fore: '#262a31', pants: '#22252a', head: warden, gear: wardenGear },
  optic: { wide: 0.96, arm: 0.95, leg: 0.95, sleeve: '#2b3134', fore: '#2b3134', pants: '#2a302d', head: optic, gear: opticGear },
  spark: { wide: 0.9, arm: 0.86, leg: 0.9, sleeve: '#26292f', fore: 'plate', pants: '#2b2e35', head: spark, gear: sparkGear },
  ghost: { wide: 0.95, arm: 0.94, leg: 0.95, sleeve: 'dark', fore: 'dark', pants: '#201f27', head: ghost, gear: ghostGear }
};

/* ---------- heads (origin: middle of the head, face towards +z) ---------- */

function neck(p, color, collar) {
  p.add('cloth', rod(0.055, 0.066, 0.12, 12), color, [0, -0.14, -0.02], [0.12, 0, 0]);
  if (collar) p.add('cloth', rod(0.088, 0.1, 0.085, 16, true), collar, [0, -0.145, -0.012], [0.14, 0, 0]);
}

function striker(p, t) {
  neck(p, BLACK);
  p.add('plate', ball(0.122), BLACK, [0, 0.022, -0.008], [0, 0, 0], [0.96, 1.05, 1.12]);
  // Colored crown on both sides of a dark ridge
  for (const s of [-1, 1]) p.add('plate', shell(0.1265, 62, 12, 72, 90 + s * 52), t.plate, [0, 0.024, -0.006], [0, 0, 0], [0.97, 1.05, 1.12]);
  p.add('plate', shell(0.129, 40, 6, 76, 90), KIT_2, [0, 0.023, -0.006], [0, 0, 0], [0.97, 1.06, 1.12]);
  for (const s of [-1, 1]) p.add('plate', shell(0.127, 60, 26, 108, 270 + s * 42), t.cloth, [0, 0.022, -0.006], [0, 0, 0], [0.97, 1.05, 1.12]);
  // Visor: a wide band that dips in the middle
  for (const s of [-1, 1]) p.add('glow', box(0.078, 0.021, 0.02, 0.005), '#3aa0ff', [s * 0.039, 0.012, 0.12], [0, s * 0.42, s * 0.17]);
  p.add('plate', box(0.15, 0.024, 0.05, 0.008), BLACK, [0, 0.043, 0.107], [0.2, 0, 0]);
  // Jaw
  p.add('plate', wedge(0.085, 0.085, 0.075, 0.17, 0.15, -0.012), KIT, [0, -0.062, 0.065]);
  for (const s of [-1, 1]) p.add('plate', wedge(0.03, 0.06, 0.05, 0.05, 0.09), t.cloth, [s * 0.066, -0.042, 0.066], [0, s * 0.35, s * 0.2]);
  p.add('metal', box(0.045, 0.028, 0.02, 0.005), STEEL, [0, -0.088, 0.1]);
  for (const s of [-1, 1]) {
    p.add('plate', rod(0.043, 0.047, 0.03), '#8d8577', [s * 0.123, -0.008, -0.01], [0, 0, X]);
    p.add('glow', box(0.004, 0.028, 0.007, 0.001), t.glow, [s * 0.14, -0.012, 0.004]);
  }
}

function warden(p, t) {
  p.add('cloth', rod(0.066, 0.08, 0.12, 12), BLACK, [0, -0.13, -0.02]);
  p.add('skin', ball(0.105), SKIN, [0, -0.004, 0.012], [0, 0, 0], [0.92, 1.12, 1]);
  // High-cut helmet
  p.add('plate', shell(0.136, 360, 0, 88), '#33342f', [0, 0.034, -0.008], [-0.06, 0, 0], [0.98, 0.95, 1.12]);
  p.add('plate', box(0.2, 0.018, 0.05, 0.006), '#292a26', [0, 0.045, 0.118], [0.25, 0, 0]);
  p.add('metal', box(0.05, 0.05, 0.026, 0.005), BLACK, [0, 0.098, 0.126], [-0.35, 0, 0]);
  p.add('metal', box(0.03, 0.024, 0.03, 0.004), STEEL, [0, 0.112, 0.138], [-0.35, 0, 0]);
  for (const s of [-1, 1]) {
    p.add('metal', box(0.012, 0.02, 0.13, 0.003), BLACK, [s * 0.133, 0.05, -0.01]);
    p.add('plate', rod(0.042, 0.046, 0.036), KIT, [s * 0.118, -0.012, -0.006], [0, 0, X]);
    p.add('cloth', box(0.008, 0.11, 0.016, 0.002), BLACK, [s * 0.1, -0.05, 0.035], [0.25, 0, s * 0.12]);
  }
  // Eyes, brows and the breathing mask
  for (const s of [-1, 1]) {
    p.add('cloth', box(0.03, 0.008, 0.012, 0.002), '#2b1b12', [s * 0.036, 0.026, 0.108], [0, s * 0.3, s * 0.2]);
    p.add('cloth', box(0.036, 0.018, 0.012, 0.005), '#7a4d36', [s * 0.035, 0.013, 0.102], [0, s * 0.3, 0]);
    p.add('metal', box(0.017, 0.0085, 0.006, 0.003), '#0c0908', [s * 0.034, 0.012, 0.1085], [0, s * 0.3, 0]);
  }
  p.add('plate', wedge(0.09, 0.095, 0.075, 0.15, 0.115, -0.014), KIT, [0, -0.052, 0.068]);
  p.add('plate', wedge(0.035, 0.05, 0.03, 0.05, 0.03), KIT_2, [0, -0.048, 0.116]);
  for (const s of [-1, 1]) {
    p.add('glow', box(0.005, 0.03, 0.005, 0.001), t.glow, [s * 0.041, -0.044, 0.114], [0, 0, s * 0.35]);
    p.add('plate', rod(0.021, 0.024, 0.026, 12), BLACK, [s * 0.062, -0.074, 0.074], [X, 0, -s * 0.6]);
  }
}

function optic(p, t) {
  neck(p, KIT_2);
  p.add('cloth', ball(0.104), '#1c2023', [0, 0.0, 0.01], [0, 0, 0], [0.92, 1.12, 1]);
  // Cloth over nose and mouth
  p.add('cloth', shell(0.111, 220, 88, 165), '#3a4046', [0, 0.0, 0.012], [0, 0, 0], [0.94, 1.12, 1.03]);
  p.add('cloth', rod(0.088, 0.1, 0.06), '#343a40', [0, -0.13, 0.004], [0.1, 0, 0]);
  // Goggles
  p.add('plate', box(0.148, 0.05, 0.04, 0.012), BLACK, [0, 0.02, 0.096]);
  p.add('cloth', box(0.215, 0.026, 0.12, 0.01), BLACK, [0, 0.02, 0.012]);
  for (const s of [-1, 1]) {
    p.add('metal', rod(0.027, 0.03, 0.045), KIT_2, [s * 0.038, 0.02, 0.125], [X, 0, 0]);
    p.add('glow', rod(0.0195, 0.0195, 0.004), t.glow, [s * 0.038, 0.02, 0.149], [X, 0, 0]);
  }
  p.add('glow', rod(0.006, 0.006, 0.004, 8), t.glow, [0, 0.036, 0.118], [X, 0, 0]);
  // Hood: open at the front, with a point at the top and a thick rim
  p.add('hood', shell(0.158, 268, 4, 128, 270, 24), t.cloth, [0, 0.02, -0.022], [0.1, 0, 0], [0.92, 1.12, 1.1]);
  p.add('hood', shell(0.166, 230, 0, 50, 270, 24), t.cloth, [0, 0.026, -0.006], [0.34, 0, 0], [0.86, 1.12, 1.02]);
  for (const s of [-1, 1]) {
    p.add('cloth', limb(0.012, 0.013, 0.15, 10), t.dark, [s * 0.072, 0.152, 0.082], [0.06, 0, s * 0.36]);
    p.add('cloth', limb(0.013, 0.015, 0.12, 10), t.dark, [s * 0.126, 0.012, 0.074], [0.22, 0, -s * 0.34]);
  }
  p.add('cloth', limb(0.012, 0.012, 0.144, 10), t.dark, [-0.072, 0.152, 0.082], [0, 0, X]);
}

const LOCK = { n: new THREE.Vector3(), t: new THREE.Vector3(), x: new THREE.Vector3(), z: new THREE.Vector3(), e: new THREE.Euler(), m: new THREE.Matrix4() };

function spark(p, t) {
  p.add('skin', rod(0.045, 0.055, 0.12, 12), SKIN, [0, -0.13, -0.012]);
  p.add('cloth', rod(0.084, 0.098, 0.075, 16, true), t.plate, [0, -0.155, -0.01], [0.16, 0, 0]);
  p.add('skin', ball(0.1), '#e0a784', [0, -0.004, 0.012], [0, 0, 0], [0.9, 1.12, 1]);
  p.add('skin', ball(0.05), '#e0a784', [0, -0.07, 0.044], [0, 0, 0], [1.05, 0.85, 1]);
  p.add('skin', wedge(0.02, 0.036, 0.022, 0.011, 0.01), '#dba07c', [0, -0.01, 0.107]);
  p.add('cloth', box(0.032, 0.006, 0.01, 0.003), '#a4584c', [0, -0.05, 0.0985]);
  for (const s of [-1, 1]) {
    p.add('metal', ball(0.011, 8), '#123b4d', [s * 0.034, 0.014, 0.1]);
    p.add('cloth', box(0.034, 0.007, 0.01, 0.002), '#1d1614', [s * 0.036, 0.042, 0.102], [0, s * 0.3, s * 0.12]);
  }
  // Light visor over the eyes
  p.add('glass', shell(0.124, 128, 74, 100, 90, 20), '#66ecff', [0, 0.012, 0.004]);
  p.add('glow', shell(0.1255, 128, 73, 75.5, 90, 20), '#22c8f0', [0, 0.012, 0.004]);
  p.add('glow', shell(0.1255, 100, 99, 100.5, 90, 20), '#22c8f0', [0, 0.012, 0.004]);
  // Short, wild hair with red tips
  const hair = '#1c1717';
  p.add('cloth', shell(0.116, 360, 0, 62), hair, [0, 0.022, -0.004], [-0.22, 0, 0], [0.98, 1.08, 1.06]);
  p.add('cloth', shell(0.114, 210, 40, 122, 270), hair, [0, 0.014, -0.004], [0, 0, 0], [0.98, 1.08, 1.04]);
  // Locks lie along the scalp, from the crown outwards, and swept to one side
  for (let i = 0; i < 46; i++) {
    const down = 0.12 + 1.35 * Math.sqrt((i + 0.5) / 46);
    const round = i * 2.39996;
    const n = LOCK.n.set(Math.sin(down) * Math.sin(round), Math.cos(down), Math.sin(down) * Math.cos(round));
    if (n.z > 0.45 && n.y < 0.55) continue;
    LOCK.t.set(n.x + 0.55, 0.12, n.z * 0.9 + 0.12);
    LOCK.t.addScaledVector(n, -LOCK.t.dot(n)).normalize().addScaledVector(n, 0.42).normalize();
    LOCK.x.crossVectors(LOCK.t, n).normalize();
    LOCK.z.crossVectors(LOCK.x, LOCK.t);
    const e = LOCK.e.setFromRotationMatrix(LOCK.m.makeBasis(LOCK.x, LOCK.t, LOCK.z));
    const len = 0.062 + ((i * 7) % 5) * 0.007;
    const at = [n.x * 0.112 + LOCK.t.x * len * 0.4, 0.024 + n.y * 0.12 + LOCK.t.y * len * 0.4, n.z * 0.12 - 0.006 + LOCK.t.z * len * 0.4];
    p.add('cloth', wedge(0.05, len, 0.022, 0.012, 0.006), i % 4 === 1 ? t.cloth : hair, at, [e.x, e.y, e.z]);
  }
  // Headset
  p.add('metal', shell(0.128, 14, 0, 90, 0), STEEL, [0, 0.02, -0.012], [0, 0, 0], [1, 1.12, 1]);
  p.add('metal', shell(0.128, 14, 0, 90, 180), STEEL, [0, 0.02, -0.012], [0, 0, 0], [1, 1.12, 1]);
  for (const s of [-1, 1]) {
    p.add('plate', rod(0.037, 0.041, 0.032), KIT_2, [s * 0.112, 0, -0.006], [0, 0, X]);
    p.add('glow', rod(0.022, 0.022, 0.003), '#22c8f0', [s * 0.1295, 0, -0.006], [0, 0, X]);
  }
  p.add('metal', rod(0.004, 0.004, 0.1, 6), BLACK, [0.092, -0.044, 0.044], [X - 0.45, 0, 0.35]);
  p.add('metal', ball(0.009, 8), BLACK, [0.07, -0.062, 0.092]);
}

function ghost(p, t) {
  neck(p, BLACK, t.cloth);
  // One smooth shell without a face
  p.add('gloss', ball(0.119), '#1b1a22', [0, 0.02, -0.004], [0, 0, 0], [0.9, 1.12, 1.08]);
  p.add('gloss', wedge(0.06, 0.12, 0.07, 0.17, 0.15, -0.02), '#1b1a22', [0, -0.055, 0.05]);
  for (const s of [-1, 1]) {
    p.add('gloss', shell(0.1225, 34, 22, 118, 90 + s * 62), t.dark, [0, 0.02, -0.004], [0, 0, 0], [0.9, 1.12, 1.08]);
    p.add('glow', box(0.043, 0.0085, 0.012, 0.003), t.pale, [s * 0.036, 0.016, 0.117], [0, s * 0.42, s * 0.3]);
    p.add('plate', wedge(0.02, 0.08, 0.05, 0.03, 0.09), KIT, [s * 0.103, -0.006, -0.012], [0, 0, 0]);
    p.add('glow', box(0.003, 0.034, 0.004, 0.001), t.glow, [s * 0.117, 0.004, 0.008], [0.3, 0, 0]);
  }
  p.add('gloss', shell(0.1235, 9, 0, 80, 90), KIT_2, [0, 0.02, -0.004], [0, 0, 0], [0.9, 1.12, 1.08]);
}

/* ---------- body ---------- */

function pouch(p, x, y, z, w = 0.066, h = 0.085, d = 0.036, color = STRAP, turn = 0) {
  p.add('cloth', box(w, h, d, 0.009), color, [x, y, z], [0, turn, 0]);
  p.add('cloth', box(w + 0.005, h * 0.36, d + 0.006, 0.007), '#2d2d2b', [x, y + h * 0.34, z], [0, turn, 0]);
}

function straps(p, k) {
  for (const s of [-1, 1]) {
    p.add('cloth', box(0.052, 0.17, 0.014, 0.004), KIT_2, [s * 0.088 * k, 0.4, 0.118], [-0.35, 0, s * 0.08]);
    p.add('cloth', box(0.056, 0.022, 0.2, 0.008), KIT_2, [s * 0.09 * k, 0.482, 0.0], [0, 0, -s * 0.18]);
    p.add('cloth', box(0.052, 0.17, 0.014, 0.004), KIT_2, [s * 0.088 * k, 0.4, -0.13], [0.3, 0, -s * 0.08]);
    p.add('metal', box(0.045, 0.022, 0.012, 0.003), STEEL, [s * 0.088 * k, 0.385, 0.132], [-0.3, 0, 0]);
  }
}

function strikerGear(p, t) {
  p.add('cloth', rod(0.09, 0.11, 0.09, 16, true), t.cloth, [0, 0.505, -0.004], [0.14, 0, 0]);
  p.add('plate', box(0.29, 0.2, 0.05, 0.02), KIT, [0, 0.29, 0.118], [-0.08, 0, 0]);
  p.add('plate', box(0.3, 0.27, 0.05, 0.02), KIT, [0, 0.3, -0.13]);
  p.add('cloth', box(0.33, 0.08, 0.22, 0.02), KIT, [0, 0.2, 0]);
  p.add('plate', box(0.075, 0.075, 0.014, 0.004), KIT_2, [-0.082, 0.315, 0.148], [-0.08, 0, 0]);
  p.add('metal', box(0.07, 0.032, 0.014, 0.004), STEEL, [0.02, 0.315, 0.148], [-0.08, 0, 0]);
  p.add('glow', box(0.034, 0.006, 0.004, 0.001), t.glow, [0.1, 0.345, 0.146], [-0.08, 0, 0]);
  for (const x of [-0.095, 0, 0.095]) pouch(p, x, 0.17, 0.145, 0.07, 0.1, 0.04, '#2b2d31');
  straps(p, 1);
  p.add('cloth', box(0.2, 0.2, 0.07, 0.02), '#2b2d31', [0, 0.3, -0.18]);
  p.add('metal', rod(0.004, 0.003, 0.22, 6), BLACK, [0.085, 0.5, -0.17]);
}

function wardenGear(p, t) {
  p.add('plate', rod(0.115, 0.15, 0.1, 10, true), KIT, [0, 0.5, 0.0], [0.1, 0, 0]);
  p.add('plate', wedge(0.33, 0.25, 0.08, 0.27, 0.06), '#2c2e2c', [0, 0.3, 0.125], [-0.06, 0, 0]);
  p.add('plate', box(0.36, 0.31, 0.07, 0.024), '#2c2e2c', [0, 0.29, -0.145]);
  p.add('cloth', box(0.4, 0.12, 0.27, 0.03), '#2a2c2b', [0, 0.18, 0]);
  for (let y = 0.27; y < 0.4; y += 0.036) p.add('cloth', box(0.2, 0.014, 0.012, 0.003), '#454740', [-0.03, y, 0.168], [-0.06, 0, 0]);
  for (const x of [0.085, 0.125]) p.add('cloth', box(0.034, 0.11, 0.03, 0.006), STRAP, [x, 0.33, 0.17], [-0.06, 0, 0]);
  for (const x of [-0.125, -0.042, 0.042, 0.125]) pouch(p, x, 0.15, 0.165, 0.074, 0.11, 0.05, '#3b3c36');
  straps(p, 1.15);
  p.add('glow', box(0.045, 0.007, 0.004, 0.001), t.glow, [-0.09, 0.42, 0.163]);
  // Pack with a shield generator
  p.add('cloth', box(0.27, 0.29, 0.1, 0.03), '#363831', [0, 0.29, -0.21]);
  p.add('plate', box(0.15, 0.12, 0.03, 0.01), t.plate, [0, 0.34, -0.265]);
  p.add('glow', box(0.08, 0.01, 0.006, 0.002), t.glow, [0, 0.34, -0.282]);
}

function opticGear(p, t) {
  p.add('plate', wedge(0.15, 0.15, 0.05, 0.2, 0.06), STEEL, [0, 0.32, 0.112], [-0.1, 0, 0]);
  for (const s of [-1, 1]) p.add('plate', wedge(0.1, 0.1, 0.03, 0.13, 0.04), '#454d56', [s * 0.07, 0.35, 0.132], [-0.12, s * 0.25, 0]);
  p.add('plate', wedge(0.1, 0.1, 0.03, 0.15, 0.04), '#3b434b', [0, 0.19, 0.12]);
  p.add('cloth', box(0.05, 0.42, 0.014, 0.004), '#4a4234', [0.01, 0.28, 0.146], [-0.08, 0, 0.72]);
  // Cloak around the shoulders; the long back part is its own piece
  p.add('hood', rod(0.105, 0.245, 0.17, 22, true), t.cloth, [0, 0.445, -0.012], [0.08, 0, 0], [1, 1, 0.82]);
  p.add('hood', rod(0.1, 0.15, 0.09, 20, true), t.dark, [0, 0.505, 0.004], [0.14, 0, 0]);
  p.add('metal', ball(0.02, 10), t.plate, [0.06, 0.44, 0.15]);
  pouch(p, -0.13, 0.1, 0.1, 0.06, 0.08, 0.04, '#4a4234', -0.5);
}

function sparkGear(p, t) {
  p.add('plate', wedge(0.2, 0.17, 0.06, 0.25, 0.07), t.plate, [0, 0.325, 0.1], [-0.08, 0, 0]);
  for (const s of [-1, 1]) p.add('plate', wedge(0.075, 0.1, 0.03, 0.115, 0.036), t.cloth, [s * 0.062, 0.33, 0.13], [-0.1, s * 0.22, s * 0.08]);
  for (const y of [0.225, 0.18]) p.add('plate', box(0.15, 0.032, 0.03, 0.008), KIT_2, [0, y, 0.108]);
  p.add('plate', wedge(0.05, 0.075, 0.03, 0.15, 0.04), '#8b929c', [0, 0.405, 0.13], [-0.25, 0, 0]);
  p.add('glow', box(0.026, 0.026, 0.006, 0.004), '#22c8f0', [0.07, 0.36, 0.148], [-0.15, 0.2, 0]);
  p.add('cloth', box(0.25, 0.14, 0.17, 0.03), '#26292f', [0, 0.16, 0]);
  straps(p, 0.92);
  // Exoskeleton: spine and shoulder joints
  for (let y = 0.06; y < 0.46; y += 0.062) p.add('metal', box(0.05, 0.042, 0.032, 0.007), '#8b929c', [0, y, -0.135]);
  p.add('plate', box(0.17, 0.17, 0.07, 0.02), KIT_2, [0, 0.33, -0.165]);
  p.add('glow', rod(0.03, 0.03, 0.004), '#22c8f0', [0, 0.34, -0.202], [X, 0, 0]);
  for (const s of [-1, 1]) p.add('metal', rod(0.011, 0.011, 0.2, 8), '#a3aab4', [s * 0.11, 0.455, -0.09], [0, 0, X - s * 0.2]);
}

function ghostGear(p, t) {
  p.add('plate', wedge(0.23, 0.17, 0.05, 0.29, 0.06), t.plate, [0, 0.335, 0.1], [-0.08, 0, 0]);
  p.add('plate', box(0.008, 0.17, 0.02, 0.002), BLACK, [0, 0.335, 0.126], [-0.08, 0, 0]);
  for (const s of [-1, 1]) {
    p.add('glow', box(0.05, 0.005, 0.004, 0.001), t.glow, [s * 0.075, 0.3, 0.13], [-0.08, 0, s * 0.45]);
    for (const [y, w] of [[0.215, 0.066], [0.15, 0.06], [0.088, 0.052]]) p.add('plate', box(w, 0.055, 0.024, 0.008), t.cloth, [s * (w / 2 + 0.004), y, 0.112]);
    p.add('plate', wedge(0.03, 0.17, 0.12, 0.05, 0.15), BLACK, [s * 0.145, 0.17, 0.02], [0, 0, -s * 0.12]);
  }
  p.add('plate', box(0.24, 0.27, 0.036, 0.016), KIT, [0, 0.3, -0.118]);
  p.add('glow', box(0.006, 0.18, 0.005, 0.001), t.glow, [0, 0.3, -0.138]);
  p.add('cloth', box(0.045, 0.46, 0.012, 0.004), KIT_2, [0, 0.29, 0.13], [-0.06, 0, -0.75]);
}

function torso(look, t) {
  const p = new Parts();
  const k = look.wide;
  const jacket = look === LOOKS.striker ? t.cloth : look === LOOKS.ghost ? t.dark : look === LOOKS.optic ? '#2b3134' : '#24272d';
  p.add('cloth', rod(0.15 * k, 0.142 * k, 0.2), jacket, [0, 0.09, 0], [0, 0, 0], [1, 1, 0.72]);
  p.add('cloth', rod(0.184 * k, 0.15 * k, 0.2), jacket, [0, 0.27, 0], [0, 0, 0], [1, 1, 0.68]);
  p.add('cloth', ball(0.184), jacket, [0, 0.37, -0.004], [0, 0, 0], [k, 0.62, 0.7]);
  p.add('cloth', rod(0.06, 0.12 * k, 0.09), jacket, [0, 0.475, -0.01], [0.1, 0, 0], [1, 1, 0.8]);
  look.gear(p, t);
  return p;
}

function hips(look, t, pants) {
  const p = new Parts();
  const k = 0.94 * look.wide;
  p.add('cloth', rod(0.146 * k, 0.15 * k, 0.12), pants, [0, -0.005, 0], [0, 0, 0], [1, 1, 0.76]);
  p.add('cloth', ball(0.145), pants, [0, -0.045, -0.006], [0, 0, 0], [k, 0.6, 0.72]);
  p.add('cloth', rod(0.158 * k, 0.158 * k, 0.045), '#3a3833', [0, 0.045, 0], [0, 0, 0], [1, 1, 0.78]);
  p.add('metal', box(0.06, 0.04, 0.016, 0.005), STEEL, [0, 0.045, 0.125 * k]);
  if (look !== LOOKS.ghost) {
    pouch(p, 0.14 * k, 0.0, 0.052, 0.05, 0.09, 0.07, '#403d36', 0.5);
    pouch(p, -0.14 * k, 0.0, 0.052, 0.05, 0.09, 0.07, '#403d36', -0.5);
    if (look !== LOOKS.optic) pouch(p, 0.085, 0.01, -0.13 * k, 0.09, 0.08, 0.045, '#403d36');
  }
  if (look === LOOKS.warden) p.add('plate', wedge(0.09, 0.17, 0.024, 0.19, 0.03), '#33352f', [0, -0.075, 0.135], [0.06, 0, 0]);
  if (look === LOOKS.ghost) for (const s of [-1, 1]) p.add('plate', wedge(0.05, 0.13, 0.1, 0.03, 0.14), t.cloth, [s * 0.142, -0.02, 0], [0, 0, s * 0.12]);
  return p;
}

/* Arms and legs hang down from their joint. Their +z side is the elbow or the knee. */

function upperArm(look, t, s) {
  const p = new Parts();
  const k = look.arm;
  p.add('cloth', limb(0.063 * k, 0.05 * k, UPPER_ARM), t[look.sleeve] || look.sleeve);
  if (look === LOOKS.warden) p.add('plate', box(0.09, 0.09, 0.04, 0.012), KIT_2, [0, -0.19, 0.05]);
  else if (look === LOOKS.spark) {
    p.add('metal', rod(0.012, 0.012, UPPER_ARM - 0.03, 10), '#8b929c', [0, -0.135, 0.062]);
    p.add('metal', rod(0.007, 0.007, UPPER_ARM - 0.05, 10), '#c4cad2', [0.026, -0.14, 0.056]);
  } else if (look === LOOKS.ghost) p.add('glow', box(0.005, 0.06, 0.004, 0.001), t.glow, [0, -0.18, 0.0525]);
  else if (look === LOOKS.optic) {
    p.add('plate', wedge(0.1, 0.11, 0.05, 0.11, 0.06), '#454d56', [0, -0.13, 0.036]);
    p.add('cloth', rod(0.061, 0.059, 0.022), '#4a4234', [0, -0.21, 0]);
  }
  return p;
}

/** Shoulder plates. They follow the shoulder and only partly the arm; +x (times s) is outside. */
function shoulderPad(look, t, s) {
  const p = new Parts();
  const out = s > 0 ? 180 : 0;
  if (look === LOOKS.warden) {
    p.add('plate', wedge(0.17, 0.08, 0.2, 0.09, 0.13), t.plate, [s * 0.022, 0.07, 0], [0, 0, -s * 0.4]);
    p.add('plate', wedge(0.06, 0.13, 0.17, 0.075, 0.2), t.plate, [s * 0.096, -0.018, 0], [0, 0, s * 0.16]);
    p.add('plate', wedge(0.04, 0.07, 0.12, 0.055, 0.15), t.cloth, [s * 0.108, -0.1, 0], [0, 0, s * 0.1]);
    p.add('plate', box(0.02, 0.05, 0.1, 0.006), KIT, [s * 0.13, -0.004, 0], [0, 0, s * 0.16]);
    p.add('glow', box(0.004, 0.008, 0.06, 0.001), t.glow, [s * 0.1425, -0.004, 0], [0, 0, s * 0.16]);
  } else if (look === LOOKS.spark) {
    p.add('plate', shell(0.08, 200, 0, 100, out), t.plate, [s * 0.006, 0, 0], [0, 0, 0], [1.05, 1, 1.05]);
    p.add('metal', rod(0.036, 0.036, 0.03), '#a3aab4', [s * 0.086, -0.004, 0], [0, 0, X]);
    p.add('glow', rod(0.015, 0.015, 0.034), '#22c8f0', [s * 0.086, -0.004, 0], [0, 0, X]);
  } else if (look === LOOKS.ghost) {
    p.add('gloss', shell(0.077, 200, 0, 104, out), BLACK, [s * 0.006, 0, 0], [0, 0, 0], [1.05, 1.08, 1.05]);
    p.add('plate', shell(0.0795, 70, 40, 92, out), t.plate, [s * 0.008, 0, 0], [0, 0, 0], [1.05, 1.08, 1.05]);
  } else if (look === LOOKS.striker) {
    p.add('plate', shell(0.081, 170, 56, 128, out), KIT_2, [s * 0.008, -0.03, 0], [0, 0, 0], [1.08, 1.15, 1.05]);
    p.add('plate', shell(0.088, 180, 0, 96, out), t.plate, [s * 0.008, -0.004, 0], [0, 0, 0], [1.08, 1.05, 1.08]);
    p.add('plate', shell(0.0905, 30, 8, 92, out), KIT, [s * 0.008, -0.004, 0], [0, 0, 0], [1.08, 1.05, 1.08]);
    p.add('glow', box(0.004, 0.034, 0.007, 0.001), t.glow, [s * 0.108, -0.02, 0.03]);
  } else return null;
  return p;
}

function glove(p, s, at = -FOREARM) {
  const g = '#1c1e22';
  p.add('cloth', rod(0.038, 0.041, 0.04, 12), '#2f3238', [0, at + 0.012, 0]);
  p.add('cloth', box(0.05, 0.075, 0.066, 0.018), g, [0, at - 0.042, -0.006]);
  p.add('plate', box(0.034, 0.042, 0.012, 0.005), STEEL, [0, at - 0.036, 0.03]);
  // Fingers closed around something in front of the palm
  for (let i = 0; i < 4; i++) p.add('cloth', box(0.052, 0.0155, 0.034, 0.006), g, [-s * 0.006, at - 0.052 - (i % 2) * 0.002 - i * 0.0125, -0.036], [0.35, 0, 0]);
  p.add('cloth', box(0.02, 0.05, 0.022, 0.008), g, [-s * 0.028, at - 0.036, -0.03], [0.5, 0, 0]);
}

function foreArm(look, t, s) {
  const p = new Parts();
  const k = look.arm;
  const sleeve = t[look.fore] || look.fore;
  p.add('cloth', limb(0.0455 * k, 0.035, FOREARM - 0.02), look === LOOKS.spark ? '#26292f' : sleeve);
  if (look === LOOKS.warden) {
    p.add('plate', wedge(0.1, 0.17, 0.1, 0.13, 0.13), t.plate, [s * 0.008, -0.12, 0.016]);
    p.add('plate', box(0.05, 0.07, 0.02, 0.005), KIT, [s * 0.01, -0.12, 0.078]);
  } else if (look === LOOKS.spark) {
    p.add('plate', wedge(0.076, 0.16, 0.078, 0.1, 0.104), t.plate, [0, -0.14, 0.006]);
    p.add('metal', rod(0.03, 0.03, 0.022, 12), '#a3aab4', [s * 0.06, -0.012, 0], [0, 0, X]);
    p.add('metal', rod(0.009, 0.009, 0.17, 8), '#8b929c', [s * 0.058, -0.1, 0]);
    p.add('glow', box(0.03, 0.045, 0.006, 0.003), '#22c8f0', [0, -0.13, 0.054]);
  } else if (look === LOOKS.ghost) {
    p.add('plate', wedge(0.07, 0.15, 0.05, 0.09, 0.06), KIT, [0, -0.13, 0.026]);
    p.add('glow', box(0.005, 0.08, 0.004, 0.001), t.glow, [0, -0.13, 0.055]);
  } else if (look === LOOKS.optic) {
    p.add('plate', wedge(0.074, 0.17, 0.06, 0.1, 0.075), '#454d56', [0, -0.12, 0.022]);
  } else {
    p.add('plate', ball(0.05, 12), KIT, [0, 0.0, 0.016]);
    p.add('plate', box(0.05, 0.09, 0.022, 0.008), KIT, [0, -0.13, 0.04]);
  }
  glove(p, s);
  return p;
}

function thigh(look, t, s, pants) {
  const p = new Parts();
  const k = look.leg;
  p.add('cloth', limb(0.092 * k, 0.066 * k, THIGH), pants);
  if (look === LOOKS.striker) p.add('cloth', box(0.012, 0.3, 0.05, 0.004), t.cloth, [s * 0.077, -0.2, 0], [0, 0, -s * 0.055]);
  if (look === LOOKS.spark) for (const y of [-0.12, -0.2]) p.add('cloth', rod(0.084, 0.08, 0.022), t.cloth, [0, y, 0], [0, 0, s * 0.18]);
  if (look !== LOOKS.ghost) {
    p.add('cloth', rod(0.081 * k, 0.079 * k, 0.026), '#403d36', [0, -0.18, 0]);
    pouch(p, s * 0.086 * k, -0.17, 0, 0.04, 0.12, 0.085, s < 0 ? '#1d1f23' : '#403d36');
  } else p.add('plate', wedge(0.08, 0.2, 0.04, 0.11, 0.06), t.cloth, [0, -0.2, 0.05]);
  p.add('plate', wedge(0.075, 0.1, 0.04, 0.09, 0.05), look === LOOKS.warden ? t.plate : KIT_2, [0, -THIGH + 0.012, 0.056 * k]);
  return p;
}

function shin(look, t) {
  const p = new Parts();
  const k = look.leg;
  p.add('cloth', limb(0.055 * k, 0.046, SHIN), look === LOOKS.ghost ? BLACK : '#22252b');
  p.add('plate', wedge(0.066, 0.2, 0.04, 0.09, 0.05), look === LOOKS.ghost ? t.cloth : KIT, [0, -0.17, 0.042 * k]);
  p.add('cloth', rod(0.056, 0.052, 0.13), BLACK, [0, -SHIN + 0.05, 0]);
  for (const y of [-0.33, -0.375]) p.add('cloth', rod(0.058, 0.057, 0.012), '#33353a', [0, y, 0]);
  return p;
}

function foot(look, t) {
  const p = new Parts();
  p.add('cloth', box(0.094, 0.07, 0.24, 0.026), BLACK, [0, -0.036, 0.045]);
  p.add('cloth', box(0.1, 0.022, 0.26, 0.008), '#0f1013', [0, -0.074, 0.046]);
  p.add('plate', box(0.08, 0.04, 0.07, 0.014), look === LOOKS.warden ? t.plate : KIT_2, [0, -0.03, 0.135]);
  return p;
}

/** The long back of the cloak, bent every frame. */
function cloak(t, materials) {
  const g = new THREE.PlaneGeometry(0.5, 0.86, 8, 8);
  g.translate(0, -0.43, 0);
  const colors = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < colors.length; i += 3) {
    const shade = 0.75 + 0.4 * Math.abs(Math.sin((i / 3) % 9));
    colors.set([t.cloth.r * shade, t.cloth.g * shade, t.cloth.b * shade], i);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mesh = new THREE.Mesh(g, materials.hood);
  mesh.castShadow = true;
  mesh.userData.rest = g.attributes.position.array.slice();
  return mesh;
}

/* ---------- pose ---------- */

const V = () => new THREE.Vector3();
const axisX = V();
const axisY = V();
const axisZ = V();
const basis = new THREE.Matrix4();

/** Points a bone's length from `a` to `b`, with its +z side towards `pole`. */
function setBone(bone, a, b, pole) {
  axisY.subVectors(a, b).normalize();
  axisX.crossVectors(axisY, pole);
  if (axisX.lengthSq() < 1e-8) axisX.set(1, 0, 0);
  axisX.normalize();
  axisZ.crossVectors(axisX, axisY);
  basis.makeBasis(axisX, axisY, axisZ);
  bone.quaternion.setFromRotationMatrix(basis);
  bone.position.copy(a);
}

const dir = V();
const side = V();
const mid = V();
const end = V();

/** Bends a two-part limb so that it reaches `target`, with the joint towards `pole`. */
function reach(upper, lower, root, target, l1, l2, pole) {
  dir.subVectors(target, root);
  const d = Math.min(Math.max(dir.length(), 0.08), l1 + l2 - 0.002);
  dir.normalize();
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const out = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  side.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
  mid.copy(root).addScaledVector(dir, along).addScaledVector(side, out);
  end.copy(root).addScaledVector(dir, d);
  setBone(upper, root, mid, side);
  setBone(lower, mid, end, side);
  return end;
}

const lerp = THREE.MathUtils.lerp;
const clamp = THREE.MathUtils.clamp;
const smooth = (x) => x * x * (3 - 2 * x);

/** How a foot moves through one step: -0.5..0.5 along the way, and how high it is. */
function step(u) {
  if (u < 0.56) return [0.5 - u / 0.56, 0];
  const v = (u - 0.56) / 0.44;
  return [-0.5 + smooth(v), Math.sin(Math.PI * v)];
}

export class Operator {
  /** `bright` puts the color on the clothes too, for somebody who is only seen from very far away. */
  constructor(op, index, base, bright = false) {
    this.style = styleOf(op, index);
    this.materials = base;
    const look = bright ? { ...LOOKS[this.style], sleeve: 'cloth', fore: 'dark' } : LOOKS[this.style];
    const t = tones(op.color || [200, 200, 200], bright);
    const pants = t[look.pants] || look.pants;
    this.look = look;
    this.tones = t;
    this.accent = t.plate;
    this.root = new THREE.Group();
    this.fall = new THREE.Group();
    this.root.add(this.fall);
    const bone = (parts) => {
      const g = parts.build(base);
      this.fall.add(g);
      return g;
    };
    const head = new Parts();
    look.head(head, t);
    this.head = bone(head);
    this.torso = bone(torso(look, t));
    this.hips = bone(hips(look, t, pants));
    this.arms = [-1, 1].map((s) => ({ upper: bone(upperArm(look, t, s)), lower: bone(foreArm(look, t, s)), pad: null, s }));
    for (const arm of this.arms) {
      const pad = shoulderPad(look, t, arm.s);
      if (pad) arm.pad = bone(pad);
    }
    this.legs = [-1, 1].map((s) => ({ upper: bone(thigh(look, t, s, pants)), lower: bone(shin(look, t)), foot: bone(foot(look, t)), s }));
    if (this.style === 'optic') {
      this.cloak = cloak(t, base);
      this.fall.add(this.cloak);
    }
    this.weapons = {};
    this.weapon = null;
    this.phase = index * 0.37;
    this.crouch = 0;
    this.aim = 0;
    this.speed = 0;
    this.kick = 0;
    this.vx = 0;
    this.vz = 0;
    this.gunQ = new THREE.Quaternion();
    this.gunP = V();
    this.handR = V();
    this.handL = V();
  }

  useWeapon(name) {
    const kind = weaponKind(name);
    if (this.weapon?.kind === kind) return this.weapon;
    if (this.weapon) this.weapon.group.visible = false;
    if (!this.weapons[kind]) {
      this.weapons[kind] = makeWeapon(kind, this.materials, this.accent);
      this.fall.add(this.weapons[kind].group);
    }
    this.weapon = this.weapons[kind];
    this.weapon.group.visible = true;
    return this.weapon;
  }

  /** Where shots leave the gun, in the world. */
  muzzle(out) {
    this.weapon.group.updateWorldMatrix(true, false);
    return out.copy(this.weapon.muzzle).applyMatrix4(this.weapon.group.matrixWorld);
  }

  /**
   * s: { forward, right, speed (m/s), crouching, pitch, aiming, reloading, dead (seconds or -1), time }
   * dt is match time, so the feet stop when the replay does.
   */
  pose(s, dt) {
    const soft = (rate) => 1 - Math.exp(-rate * Math.max(dt, 0));
    const w = this.weapon;
    this.vx = lerp(this.vx, s.right, soft(12));
    this.vz = lerp(this.vz, s.forward, soft(12));
    const speed = Math.hypot(this.vx, this.vz);
    this.crouch = lerp(this.crouch, s.crouching ? 1 : 0, soft(11));
    this.aim = lerp(this.aim, s.aiming ? 1 : 0, soft(s.aiming ? 18 : 5));
    this.kick = Math.max(0, this.kick - dt * 9);
    const c = this.crouch;
    const run = clamp(speed / 5.4, 0, 1);
    const air = s.air ? 1 : 0;

    // Steps follow the way covered.
    const stride = lerp(0.95, 2.15, run) * lerp(1, 0.72, c);
    this.phase += (speed * dt) / stride;
    const breath = Math.sin(s.time * 2.1 + this.phase0()) * 0.004;
    const bob = run * (Math.cos(this.phase * Math.PI * 4) * 0.022 - 0.016);

    // Body: the head stays where the match has it, and the hips go back to balance it.
    const lean = 0.1 + run * 0.13 * clamp(this.vz / 5.4 + 0.35, -0.5, 1) + c * 0.3 + this.aim * 0.05;
    const twist = w?.melee ? 0 : lerp(0.25, 0.5, this.aim) * (w?.close ? 0.35 : 1);
    const headY = lerp(HEAD_STAND, HEAD_CROUCH, c) + bob + breath;
    const hipY = headY - Math.cos(lean) * NECK_TO_HEAD - 0.055;
    const hipZ = -Math.sin(lean) * (NECK_TO_HEAD * 0.92);
    this.hips.position.set(0, hipY, hipZ);
    this.hips.rotation.set(lean * 0.35, -twist * 0.35 + Math.sin(this.phase * Math.PI * 2) * 0.1 * run, 0);
    const waist = TMP.a.set(0, hipY + 0.055, hipZ);
    this.torso.position.copy(waist);
    this.torso.rotation.set(lean, -twist, Math.sin(this.phase * Math.PI * 2) * 0.03 * run, 'YXZ');
    this.head.position.set(0, headY, 0.012);
    this.head.rotation.set(-s.pitch * 0.75 + this.aim * 0.05, 0, w?.close || w?.melee ? 0 : this.aim * 0.1);

    // Legs
    const half = lerp(0.12, 0.42, run) * (speed > 0.25 ? 1 : 0) * lerp(1, 0.75, c);
    const ux = speed > 0.01 ? this.vx / speed : 0;
    const uz = speed > 0.01 ? this.vz / speed : 0;
    const still = 1 - clamp(speed / 1.2, 0, 1);
    for (const leg of this.legs) {
      const [along, lift] = step((((this.phase + (leg.s > 0 ? 0.5 : 0)) % 1) + 1) % 1);
      const hip = TMP.b.set(leg.s * 0.092 * this.look.wide, -0.035, 0).applyEuler(this.hips.rotation).add(this.hips.position);
      const front = leg.s > 0 ? 1 : -1;
      const foot = TMP.c.set(
        leg.s * lerp(0.115, 0.15, still) * lerp(1, 1.15, c) + ux * along * half * 2,
        ANKLE + lift * lerp(0.07, 0.17, run) * (speed > 0.25 ? 1 : 0),
        front * lerp(0.03, 0.12, still) + c * (front > 0 ? 0.16 : -0.2) + uz * along * half * 2 + hipZ * 0.25
      );
      if (air) foot.y += front > 0 ? 0.24 : 0.1;
      const kneel = c * still * (front < 0 ? 1 : 0);
      foot.y += kneel * 0.05;
      const ankle = reach(leg.upper, leg.lower, hip, foot, THIGH, SHIN, TMP.d.set(leg.s * lerp(0.12, 0.3, c), 0.0, 1));
      leg.foot.position.copy(ankle);
      const back = along < -0.2 && speed > 0.25 ? (-along - 0.2) * 2.2 : 0;
      leg.foot.rotation.set(back * run * 1.4 + kneel * 0.9 + lift * 0.35 * run + air * 0.5, leg.s * 0.16 * still, 0);
    }

    // Weapon: in the shoulder when aiming, low across the chest otherwise.
    const chestY = TMP.b.set(0, 0.4, 0.05).applyEuler(this.torso.rotation).add(waist).y;
    const a = this.aim;
    let gx;
    let gy;
    let gz;
    let pitch;
    let yaw;
    let roll;
    if (w.melee) {
      gx = -0.24; gy = chestY - 0.12 + a * 0.1; gz = 0.34 + a * 0.08; pitch = 0.35 - a * 0.25; yaw = 0.35; roll = 0;
    } else if (w.close) {
      gx = lerp(-0.07, -0.015, a); gy = lerp(chestY - 0.14, headY - 0.1, a); gz = lerp(0.3, 0.45, a); pitch = lerp(-0.5, 0, a); yaw = 0; roll = 0;
    } else {
      gx = lerp(-0.075, -0.085, a); gy = lerp(chestY - 0.2, headY - 0.165, a); gz = lerp(0.2, 0.25, a) + (w.butt > -0.27 ? 0 : 0.05);
      pitch = lerp(-0.42, 0, a); yaw = lerp(0.5, 0.0, a); roll = lerp(0.25, 0, a);
    }
    pitch += s.pitch * lerp(0.35, 1, a);
    const sway = Math.sin(this.phase * Math.PI * 4) * run;
    gy += sway * 0.012 + breath;
    gz -= this.kick * 0.045;
    pitch += this.kick * 0.05;
    let grab = 0;
    if (s.reloading) {
      // Down to the belt for a new magazine, back up and in; then the gun levels out again.
      const u = clamp(s.reloading, 0, 1);
      const tilt = Math.sin(Math.PI * clamp(u * 1.1, 0, 1));
      pitch += tilt * 0.32;
      roll += tilt * 0.55;
      gy -= tilt * 0.05;
      grab = Math.sin(Math.PI * clamp((u - 0.08) / 0.62, 0, 1));
    }
    this.gunP.set(gx, gy, gz);
    // Turns the aimed gun around the shoulder, not around its own grip.
    const lift = s.pitch * a;
    this.gunP.y += Math.sin(lift) * gz * 0.9;
    this.gunP.z -= (1 - Math.cos(lift)) * gz;
    this.gunQ.setFromEuler(TMP.e.set(-pitch, yaw, roll, 'YXZ'));
    w.group.position.copy(this.gunP);
    w.group.quaternion.copy(this.gunQ);

    // Arms
    for (const arm of this.arms) {
      const right = arm.s < 0;
      const shoulder = TMP.b.set(arm.s * 0.19 * this.look.wide, 0.405, 0).applyEuler(this.torso.rotation).add(waist);
      const hand = right ? this.handR : this.handL;
      if (right) hand.set(-0.004, -0.018, -0.05);
      else if (w.fore) hand.copy(w.fore).add(TMP.d.set(0.02, -0.035, -0.045));
      if (!right && !w.fore) hand.set(0.26, chestY - 0.28, 0.26);
      else hand.applyQuaternion(this.gunQ).add(this.gunP);
      if (!right && grab > 0) {
        const mag = TMP.f.copy(w.mag).applyQuaternion(this.gunQ).add(this.gunP);
        const belt = TMP.g.set(0.17, hipY + 0.05, hipZ + 0.17);
        const pull = smooth(grab);
        hand.lerp(mag, clamp(pull * 2.5, 0, 1)).lerp(belt, clamp(pull * 1.7 - 0.7, 0, 1));
      }
      // The wrist sits behind the glove.
      const pole = right ? TMP.d.set(-0.75, lerp(-0.65, -0.45, a), -0.45) : TMP.d.set(0.6, -0.95, -0.1);
      reach(arm.upper, arm.lower, shoulder, wrist(shoulder, hand), UPPER_ARM, FOREARM, pole);
      if (arm.pad) this.placePad(arm);
    }

    if (this.cloak) this.moveCloak(waist, speed, s);
    this.collapse(s.dead);
  }

  placePad(arm) {
    axisY.set(0, 1, 0).applyQuaternion(arm.upper.quaternion).multiplyScalar(0.4).add(TMP.d.set(0, 0.6, 0).applyQuaternion(this.torso.quaternion)).normalize();
    axisX.set(1, 0, 0).applyQuaternion(this.torso.quaternion);
    axisX.addScaledVector(axisY, -axisX.dot(axisY)).normalize();
    axisZ.crossVectors(axisX, axisY);
    arm.pad.quaternion.setFromRotationMatrix(basis.makeBasis(axisX, axisY, axisZ));
    arm.pad.position.copy(arm.upper.position);
  }

  phase0() {
    return this.look.wide * 40;
  }

  moveCloak(waist, speed, s) {
    const m = this.cloak;
    m.position.set(0, 0.475, -0.125).applyEuler(this.torso.rotation).add(waist);
    m.rotation.set(0, this.torso.rotation.y * 0.6, 0);
    const p = m.geometry.attributes.position;
    const rest = m.userData.rest;
    const blow = clamp(this.vz / 5.4, -0.25, 1);
    const floor = -m.position.y + 0.04;
    // Stays behind the hips, which move back when leaning or crouching
    const drop = Math.max(0.1, m.position.y - this.hips.position.y);
    const hipsBack = this.hips.position.z - m.position.z;
    for (let i = 0; i < p.count; i++) {
      const x = rest[i * 3];
      const down = -rest[i * 3 + 1];
      const k = down / 0.86;
      const wave = Math.sin(s.time * 7 + down * 7 + x * 5) * 0.03 * k * (0.35 + Math.min(1, speed / 3));
      const angle = 0.1 + blow * 0.75 * k;
      const bend = Math.cos(x * 5.2) * 0.075 * (0.4 + k);
      const free = 0.03 - bend - 0.05 * Math.min(1, down * 5) - down * Math.sin(angle);
      const behind = hipsBack * Math.min(1, down / drop) - 0.17 * Math.min(1, down * 6) - this.crouch * 0.05 * k;
      p.setXYZ(i, x * (0.72 + 0.4 * k) + this.vx * -0.02 * k, Math.max(floor, -down * Math.cos(angle)), Math.min(free, behind) + wave + Math.abs(x) * 0.16);
    }
    p.needsUpdate = true;
    m.geometry.computeVertexNormals();
  }

  /** Falls on its back, lies for a moment and sinks away. */
  collapse(dead) {
    const f = this.fall;
    if (dead < 0) {
      f.position.set(0, 0, 0);
      f.rotation.set(0, 0, 0);
      return;
    }
    const u = clamp(dead / 0.6, 0, 1);
    const drop = u * u;
    const bounce = dead > 0.6 ? Math.exp(-(dead - 0.6) * 9) * Math.sin((dead - 0.6) * 22) * 0.05 : 0;
    f.rotation.set(-(drop * 1.5 - bounce), 0, drop * 0.16);
    f.position.set(0, drop * 0.13 - clamp((dead - 1.35) / 0.45, 0, 1) * 0.5, drop * 0.25);
    // Limp arms, legs and head
    this.head.rotation.x -= drop * 0.45;
    this.head.rotation.y += drop * 0.5;
    const limp = smooth(u);
    for (const arm of this.arms) {
      const root = TMP.b.copy(arm.upper.position);
      const target = TMP.c.copy(root).add(TMP.d.set(arm.s * 0.4, 0.05 + (arm.s > 0 ? 0.16 : -0.1), -0.12));
      const now = arm.s < 0 ? this.handR : this.handL;
      reach(arm.upper, arm.lower, root, TMP.f.copy(now).lerp(target, limp), UPPER_ARM, FOREARM, TMP.d.set(0, -0.4, -1));
    }
    const leg = this.legs[1];
    const hip = TMP.b.copy(leg.upper.position);
    leg.foot.position.copy(reach(leg.upper, leg.lower, hip, TMP.c.copy(leg.foot.position).add(TMP.d.set(0.05, limp * 0.22, limp * 0.1)), THIGH, SHIN, TMP.f.set(0.25, 0.1, 1)));
    const g = this.weapon.group;
    g.position.x -= limp * 0.32;
    g.position.z -= limp * 0.36;
    g.rotation.z += limp * 1.4;
  }
}

const TMP = { a: V(), b: V(), c: V(), d: V(), f: V(), g: V(), h: V(), e: new THREE.Euler() };

/** The glove reaches past the wrist, so the wrist stops short of what the hand holds. */
export function wrist(shoulder, hand) {
  TMP.h.subVectors(hand, shoulder);
  const d = TMP.h.length();
  return TMP.h.multiplyScalar(Math.max(0.1, d - 0.055) / d).add(shoulder);
}

/** Arms and gun for the first-person view, in camera space (looking along -z). */
export class ViewModel {
  constructor(operator, materials) {
    this.op = operator;
    this.materials = materials;
    this.group = new THREE.Group();
    // The parts look along +z, the camera along -z.
    this.hold = new THREE.Group();
    this.hold.rotation.y = Math.PI;
    this.hold.scale.setScalar(0.42);
    this.group.add(this.hold);
    const { look, tones: t } = operator;
    this.arms = [-1, 1].map((s) => {
      const upper = upperArm(look, t, s).build(materials, false);
      const lower = foreArm(look, t, s).build(materials, false);
      this.hold.add(upper, lower);
      return { upper, lower, s };
    });
    this.weapons = {};
    this.kick = 0;
    this.q = new THREE.Quaternion();
    this.p = V();
  }

  update(name, state, dt) {
    const kind = weaponKind(name);
    for (const [k, w] of Object.entries(this.weapons)) w.group.visible = k === kind;
    if (!this.weapons[kind]) {
      this.weapons[kind] = makeWeapon(kind, this.materials, this.op.accent, false);
      this.hold.add(this.weapons[kind].group);
    }
    const w = this.weapons[kind];
    this.weapon = w;
    this.kick = Math.max(0, this.kick - dt * 8);
    const run = clamp(state.speed / 5.4, 0, 1);
    const ph = this.op.phase * Math.PI * 2;
    const u = clamp(state.reloading || 0, 0, 1);
    const tilt = Math.sin(Math.PI * clamp(u * 1.1, 0, 1));
    const breathe = Math.sin(state.time * 1.9) * 0.0025;
    this.p.set(
      -0.15 + Math.sin(ph) * 0.014 * run,
      -0.2 - Math.abs(Math.cos(ph)) * 0.016 * run + breathe - tilt * 0.05,
      0.33 - this.kick * 0.055 + (w.close ? 0.14 : 0)
    );
    this.q.setFromEuler(TMP.e.set(-this.kick * 0.045 - tilt * 0.35, 0.045 - tilt * 0.1, tilt * 0.6 + Math.sin(ph) * 0.02 * run, 'YXZ'));
    w.group.position.copy(this.p);
    w.group.quaternion.copy(this.q);
    const grab = u ? Math.sin(Math.PI * clamp((u - 0.08) / 0.62, 0, 1)) : 0;
    for (const arm of this.arms) {
      const right = arm.s < 0;
      const shoulder = TMP.a.set(arm.s * 0.25, -0.33, right ? -0.06 : 0.02);
      const hand = TMP.b;
      if (right) hand.set(-0.004, -0.018, -0.05).applyQuaternion(this.q).add(this.p);
      else if (w.fore) hand.copy(w.fore).add(TMP.d.set(0.024, -0.03, -0.04)).applyQuaternion(this.q).add(this.p);
      else hand.set(0.2, -0.3, 0.3);
      if (!right && grab > 0) {
        const mag = TMP.f.copy(w.mag).applyQuaternion(this.q).add(this.p);
        hand.lerp(mag, clamp(grab * 2.5, 0, 1)).lerp(TMP.g.set(0.1, -0.5, 0.2), clamp(grab * 1.7 - 0.7, 0, 1));
      }
      reach(arm.upper, arm.lower, shoulder, wrist(shoulder, hand), UPPER_ARM, FOREARM, right ? TMP.d.set(-0.5, -0.8, -0.2) : TMP.d.set(0.7, -0.8, 0));
    }
  }

  muzzle(out) {
    this.weapon.group.updateWorldMatrix(true, false);
    return out.copy(this.weapon.muzzle).applyMatrix4(this.weapon.group.matrixWorld);
  }
}

export function operatorMaterials(base) {
  return {
    ...base,
    hood: wear(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide, envMapIntensity: 0.6 }), 'cloth'),
    gloss: wear(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.2, metalness: 0.35, envMapIntensity: 1.3 }), 'plate')
  };
}

export { tones };
