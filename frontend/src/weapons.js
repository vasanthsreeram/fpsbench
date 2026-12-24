// Every weapon points along +z with its grip at the origin. The barrel runs at height BORE.
import * as THREE from 'three';
import { Parts, box, rod, ball, wedge } from './geo.js';

const BORE = 0.062;
const X = Math.PI / 2;
const GUN = '#2b2f36';
const DARK = '#1a1d22';
const EDGE = '#4a515c';
const POLY = '#22262c';

const NAMES = { VANDAL: 'RIFLE', PHANTOM: 'CARBINE', OPERATOR: 'SNIPER', SHERIFF: 'PISTOL', SPECTRE: 'SMG' };
export const weaponKind = (name) => {
  const up = String(name || 'RIFLE').toUpperCase();
  return NAMES[up] || up;
};

function grip(p) {
  p.add('cloth', wedge(0.03, 0.1, 0.045, 0.032, 0.05, 0.022), POLY, [0, -0.045, -0.022]);
  p.add('metal', box(0.006, 0.03, 0.05, 0.002), GUN, [0, -0.012, 0.03]);
}

function rail(p, from, to, y) {
  p.add('metal', box(0.024, 0.008, to - from, 0.002), DARK, [0, y, (from + to) / 2]);
  for (let z = from + 0.012; z < to; z += 0.015) p.add('metal', box(0.025, 0.005, 0.0075, 0.001), GUN, [0, y + 0.005, z]);
}

function sight(p, z, y, accent) {
  p.add('metal', box(0.034, 0.012, 0.05, 0.003), DARK, [0, y, z]);
  p.add('metal', box(0.005, 0.034, 0.03, 0.002), DARK, [-0.016, y + 0.02, z]);
  p.add('metal', box(0.005, 0.034, 0.03, 0.002), DARK, [0.016, y + 0.02, z]);
  p.add('metal', box(0.037, 0.005, 0.03, 0.002), DARK, [0, y + 0.038, z]);
  p.add('glow', ball(0.0028, 6), accent, [0, y + 0.02, z]);
}

function magazine(p, z, h, lean = 0.12) {
  p.add('plate', box(0.024, h, 0.056, 0.005), POLY, [0, -h / 2 + 0.035, z], [-lean, 0, 0]);
  p.add('plate', box(0.028, 0.012, 0.062, 0.003), DARK, [0, -h + 0.035, z + h * lean * 0.55], [-lean, 0, 0]);
}

function barrel(p, from, to, r, brake = true) {
  p.add('metal', rod(r, r, to - from, 10), GUN, [0, BORE, (from + to) / 2], [X, 0, 0]);
  if (brake) {
    p.add('metal', rod(r * 1.7, r * 1.7, 0.055, 10), DARK, [0, BORE, to + 0.02], [X, 0, 0]);
    for (const s of [-1, 1]) p.add('metal', box(0.004, 0.01, 0.03, 0.001), EDGE, [s * r * 1.6, BORE, to + 0.02]);
  }
}

function stock(p, back, accent) {
  p.add('metal', rod(0.014, 0.014, 0.12, 10), GUN, [0, BORE - 0.008, -0.12], [X, 0, 0]);
  p.add('plate', wedge(0.032, 0.05, 0.13, 0.034, 0.15), POLY, [0, BORE - 0.012, back + 0.08]);
  p.add('plate', box(0.034, 0.115, 0.022, 0.006), POLY, [0, BORE - 0.036, back]);
  p.add('plate', box(0.03, 0.018, 0.11, 0.004), POLY, [0, BORE - 0.075, back + 0.055], [0.42, 0, 0]);
  p.add('plate', box(0.036, 0.02, 0.05, 0.004), accent, [0, BORE + 0.006, back + 0.05]);
}

const BUILD = {
  RIFLE(p, accent) {
    p.add('plate', box(0.04, 0.05, 0.2, 0.008), GUN, [0, BORE + 0.004, 0.02]);
    p.add('plate', box(0.036, 0.045, 0.16, 0.008), POLY, [0, 0.022, 0.03]);
    p.add('metal', box(0.004, 0.02, 0.055, 0.001), EDGE, [-0.021, BORE + 0.006, 0.04]);
    p.add('plate', box(0.044, 0.05, 0.25, 0.012), POLY, [0, BORE, 0.245]);
    for (let z = 0.16; z < 0.36; z += 0.045) for (const s of [-1, 1]) p.add('metal', box(0.004, 0.014, 0.026, 0.001), EDGE, [s * 0.0225, BORE, z]);
    p.add('plate', box(0.048, 0.01, 0.12, 0.003), accent, [0, BORE - 0.024, 0.25]);
    rail(p, -0.07, 0.36, BORE + 0.031);
    p.add('plate', wedge(0.022, 0.075, 0.03, 0.028, 0.04), POLY, [0, 0.0, 0.27]);
    p.add('metal', box(0.008, 0.035, 0.012, 0.002), DARK, [0, BORE + 0.05, 0.34]);
    barrel(p, 0.36, 0.5, 0.0095);
    grip(p);
    magazine(p, 0.095, 0.17);
    stock(p, -0.235, accent);
    sight(p, 0.04, BORE + 0.044, accent);
    return { fore: [0, 0.012, 0.27], mag: [0, -0.06, 0.1], muzzle: 0.56, butt: -0.24 };
  },
  CARBINE(p, accent) {
    p.add('plate', box(0.046, 0.075, 0.27, 0.014), GUN, [0, 0.045, 0.01]);
    p.add('plate', box(0.05, 0.03, 0.17, 0.008), accent, [0, BORE + 0.018, 0.02]);
    p.add('plate', box(0.046, 0.056, 0.16, 0.014), POLY, [0, BORE - 0.004, 0.22]);
    rail(p, -0.1, 0.29, BORE + 0.036);
    p.add('metal', rod(0.021, 0.021, 0.2, 14), DARK, [0, BORE, 0.4], [X, 0, 0]);
    for (const z of [0.32, 0.4, 0.48]) p.add('metal', rod(0.0225, 0.0225, 0.008, 14), EDGE, [0, BORE, z], [X, 0, 0]);
    grip(p);
    magazine(p, 0.1, 0.15, 0.05);
    p.add('plate', wedge(0.036, 0.09, 0.16, 0.036, 0.19), POLY, [0, 0.038, -0.2]);
    p.add('cloth', box(0.038, 0.12, 0.02, 0.006), DARK, [0, 0.03, -0.29]);
    sight(p, 0.03, BORE + 0.049, accent);
    return { fore: [0, 0.022, 0.23], mag: [0, -0.05, 0.1], muzzle: 0.5, butt: -0.29 };
  },
  SNIPER(p, accent) {
    p.add('plate', box(0.044, 0.05, 0.42, 0.012), POLY, [0, 0.03, 0.1]);
    p.add('metal', box(0.036, 0.036, 0.25, 0.01), GUN, [0, BORE + 0.005, 0.04]);
    p.add('plate', box(0.046, 0.04, 0.22, 0.012), POLY, [0, 0.036, 0.36]);
    p.add('plate', box(0.05, 0.012, 0.2, 0.003), accent, [0, 0.055, 0.34]);
    p.add('metal', rod(0.005, 0.005, 0.06, 8), EDGE, [-0.045, BORE - 0.005, -0.02], [0, 0, 1.1]);
    p.add('metal', ball(0.01, 8), DARK, [-0.072, BORE - 0.02, -0.02]);
    barrel(p, 0.3, 0.88, 0.011, false);
    p.add('metal', rod(0.0135, 0.0165, 0.2, 10), GUN, [0, BORE, 0.4], [X, 0, 0]);
    p.add('metal', box(0.034, 0.028, 0.075, 0.006), DARK, [0, BORE, 0.9]);
    // Scope
    p.add('metal', rod(0.017, 0.017, 0.22, 14), DARK, [0, BORE + 0.068, 0.06], [X, 0, 0]);
    p.add('metal', rod(0.028, 0.019, 0.08, 14), DARK, [0, BORE + 0.068, 0.2], [X, 0, 0]);
    p.add('metal', rod(0.021, 0.024, 0.06, 14), DARK, [0, BORE + 0.068, -0.07], [X, 0, 0]);
    p.add('metal', rod(0.011, 0.011, 0.03, 10), EDGE, [0, BORE + 0.093, 0.06]);
    p.add('glow', rod(0.023, 0.023, 0.003, 14), accent, [0, BORE + 0.068, 0.2405], [X, 0, 0]);
    for (const z of [0.0, 0.12]) p.add('metal', box(0.03, 0.04, 0.02, 0.003), GUN, [0, BORE + 0.036, z]);
    p.add('plate', box(0.026, 0.07, 0.075, 0.005), DARK, [0, -0.012, 0.12]);
    for (const s of [-1, 1]) p.add('metal', rod(0.006, 0.005, 0.2, 8), GUN, [s * 0.018, 0.012, 0.52], [X - 0.06, 0, 0]);
    grip(p);
    p.add('plate', wedge(0.036, 0.075, 0.2, 0.036, 0.24), POLY, [0, 0.034, -0.21]);
    p.add('plate', box(0.034, 0.03, 0.13, 0.008), POLY, [0, 0.086, -0.2]);
    p.add('cloth', box(0.038, 0.125, 0.022, 0.006), DARK, [0, 0.026, -0.325]);
    return { fore: [0, 0.008, 0.33], mag: [0, -0.04, 0.12], muzzle: 0.95, butt: -0.33 };
  },
  SMG(p, accent) {
    p.add('plate', box(0.044, 0.07, 0.24, 0.012), GUN, [0, 0.045, 0.04]);
    p.add('plate', box(0.047, 0.02, 0.13, 0.006), accent, [0, BORE + 0.012, 0.05]);
    p.add('plate', box(0.042, 0.05, 0.11, 0.012), POLY, [0, BORE - 0.01, 0.2]);
    rail(p, -0.06, 0.24, BORE + 0.028);
    barrel(p, 0.24, 0.32, 0.009);
    p.add('plate', wedge(0.024, 0.08, 0.032, 0.03, 0.04), POLY, [0, 0.005, 0.2]);
    grip(p);
    p.add('plate', box(0.022, 0.2, 0.036, 0.004), POLY, [0, -0.06, 0.085]);
    for (const s of [-1, 1]) p.add('metal', rod(0.004, 0.004, 0.16, 8), EDGE, [s * 0.016, BORE - 0.004, -0.15], [X, 0, 0]);
    p.add('plate', box(0.042, 0.08, 0.016, 0.005), POLY, [0, BORE - 0.022, -0.232]);
    sight(p, 0.05, BORE + 0.041, accent);
    return { fore: [0, 0.01, 0.2], mag: [0, -0.1, 0.085], muzzle: 0.37, butt: -0.24 };
  },
  PISTOL(p, accent) {
    p.add('metal', box(0.028, 0.032, 0.2, 0.005), GUN, [0, BORE - 0.006, 0.055]);
    p.add('plate', box(0.026, 0.024, 0.16, 0.004), POLY, [0, BORE - 0.032, 0.06]);
    for (let z = -0.035; z < -0.005; z += 0.009) for (const s of [-1, 1]) p.add('metal', box(0.002, 0.024, 0.004, 0.001), EDGE, [s * 0.0145, BORE - 0.006, z]);
    p.add('plate', box(0.03, 0.007, 0.09, 0.002), accent, [0, BORE - 0.022, 0.09]);
    p.add('metal', box(0.006, 0.01, 0.01, 0.001), DARK, [0, BORE + 0.015, 0.14]);
    p.add('metal', box(0.018, 0.01, 0.01, 0.001), DARK, [0, BORE + 0.015, -0.035]);
    p.add('metal', rod(0.0165, 0.0165, 0.15, 14), DARK, [0, BORE - 0.004, 0.235], [X, 0, 0]);
    p.add('glow', rod(0.0168, 0.0168, 0.004, 14), accent, [0, BORE - 0.004, 0.18], [X, 0, 0]);
    grip(p);
    p.add('plate', box(0.03, 0.03, 0.05, 0.006), POLY, [0, 0.008, -0.005]);
    return { fore: [0.012, -0.03, 0.012], mag: [0, -0.1, -0.02], muzzle: 0.32, butt: -0.05, close: true };
  },
  KNIFE(p, accent) {
    p.add('cloth', rod(0.014, 0.016, 0.11, 10), DARK, [0, 0, 0], [X, 0, 0]);
    p.add('metal', box(0.05, 0.012, 0.014, 0.003), GUN, [0, 0, 0.06]);
    p.add('metal', wedge(0.034, 0.19, 0.006, 0.006, 0.003), '#aeb8c4', [0, 0, 0.16], [X, 0, 0]);
    p.add('glow', box(0.003, 0.0065, 0.13, 0.001), accent, [0, 0, 0.14]);
    return { fore: null, mag: [0, 0, 0], muzzle: 0.25, butt: 0, melee: true };
  }
};

/** A finished weapon, with where the other hand goes and where the shot leaves. */
export function makeWeapon(kind, materials, accent, shadow = true) {
  const p = new Parts();
  const info = (BUILD[kind] || BUILD.RIFLE)(p, accent);
  const group = p.build(materials, shadow);
  return {
    kind,
    group,
    melee: !!info.melee,
    close: !!info.close,
    butt: info.butt,
    fore: info.fore && new THREE.Vector3(...info.fore),
    mag: new THREE.Vector3(...info.mag),
    muzzle: new THREE.Vector3(0, info.melee ? 0 : BORE, info.muzzle)
  };
}
