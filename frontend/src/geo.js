// Small building blocks: parts are collected per material and merged, so a bone costs one or two draws.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const cache = new Map();
function cached(key, make) {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
}

const plain = (g) => {
  const out = g.index ? g.toNonIndexed() : g;
  for (const name of Object.keys(out.attributes)) if (name !== 'position' && name !== 'normal') out.deleteAttribute(name);
  return out;
};

export const box = (w, h, d, r = 0.012) =>
  cached(`b${w},${h},${d},${r}`, () => plain(new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w * 0.45, h * 0.45, d * 0.45))));

/** A round bar along y. */
export const rod = (r1, r2, len, n = r1 > 0.03 ? 24 : 12, open = false) => cached(`c${r1},${r2},${len},${n},${open}`, () => plain(new THREE.CylinderGeometry(r1, r2, len, n, 1, open)));
export const ball = (r, n = 24) => cached(`s${r},${n}`, () => plain(new THREE.SphereGeometry(r, n, Math.max(6, n - 4))));

/** Part of a ball's skin around the front (+z). Angles in degrees: width around, and from/to down from the top. */
export const shell = (r, width, from, to, center = 90, n = 24) =>
  cached(`h${r},${width},${from},${to},${center},${n}`, () => {
    const k = Math.PI / 180;
    return plain(new THREE.SphereGeometry(r, n, 6, (center - width / 2) * k, width * k, from * k, (to - from) * k));
  });

/** A box with bevelled edges whose top is another size than its bottom. */
export const wedge = (w, h, d, topW, topD, shiftZ = 0) =>
  cached(`w${w},${h},${d},${topW},${topD},${shiftZ}`, () => {
    const g = plain(new RoundedBoxGeometry(w, h, d, 1, Math.min(0.009, topW * 0.3, topD * 0.3, w * 0.2, h * 0.2, d * 0.2)));
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = p.getY(i) / h + 0.5;
      p.setXYZ(i, p.getX(i) * (1 + (topW / w - 1) * u), p.getY(i), p.getZ(i) * (1 + (topD / d - 1) * u) + shiftZ * u);
    }
    g.computeVertexNormals();
    return g;
  });

/** A limb from its joint down to -len, round at both ends. */
export const limb = (r1, r2, len, n = 24) =>
  cached(`l${r1},${r2},${len},${n}`, () => {
    const a = rod(r1, r2, len, n).clone().translate(0, -len / 2, 0);
    const b = ball(r1, n).clone();
    const c = ball(r2, n).clone().translate(0, -len, 0);
    return mergeGeometries([a, b, c]);
  });

const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const P = new THREE.Vector3();
const S = new THREE.Vector3();

export class Parts {
  constructor() {
    this.lists = {};
  }

  add(material, geometry, color, pos = [0, 0, 0], rot = [0, 0, 0], scale = 1) {
    const g = geometry.clone();
    if (Array.isArray(scale)) S.set(...scale);
    else S.setScalar(scale);
    M.compose(P.set(...pos), Q.setFromEuler(E.set(...rot)), S);
    g.applyMatrix4(M);
    if (M.determinant() < 0) {
      // A mirrored part would show its inside.
      for (const a of [g.attributes.position, g.attributes.normal]) {
        for (let i = 0; i < a.count; i += 3) {
          const t = [a.getX(i), a.getY(i), a.getZ(i)];
          a.setXYZ(i, a.getX(i + 2), a.getY(i + 2), a.getZ(i + 2));
          a.setXYZ(i + 2, ...t);
        }
      }
    }
    const c = new THREE.Color(color);
    const n = g.attributes.position.count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    (this.lists[material] ||= []).push(g);
    return this;
  }

  build(materials, shadow = true) {
    const group = new THREE.Group();
    for (const [name, list] of Object.entries(this.lists)) {
      const mesh = new THREE.Mesh(mergeGeometries(list), materials[name]);
      mesh.castShadow = shadow && name !== 'glow' && name !== 'glass';
      mesh.receiveShadow = shadow && name !== 'glow' && name !== 'glass';
      group.add(mesh);
    }
    return group;
  }
}

/** Adds woven fabric or worn paint to a material, from the part's own coordinates. */
export function wear(material, kind) {
  material.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLocal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocal = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vLocal;
        float h3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float n3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
          return mix(mix(mix(h3(i), h3(i+vec3(1,0,0)), f.x), mix(h3(i+vec3(0,1,0)), h3(i+vec3(1,1,0)), f.x), f.y),
                     mix(mix(h3(i+vec3(0,0,1)), h3(i+vec3(1,0,1)), f.x), mix(h3(i+vec3(0,1,1)), h3(i+vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <color_fragment>', kind === 'cloth'
        ? `#include <color_fragment>
          float fold = n3(vLocal * vec3(26.0, 13.0, 26.0));
          float patch2 = n3(vLocal * 15.0 + 7.0);
          diffuseColor.rgb *= 0.74 + 0.34 * fold;
          diffuseColor.rgb *= mix(0.78, 1.08, smoothstep(0.42, 0.52, patch2));
          float px = length(fwidth(vLocal)) * 420.0;
          float weave = sin(vLocal.y * 1500.0) * sin((vLocal.x + vLocal.z) * 1500.0);
          diffuseColor.rgb *= 1.0 + 0.1 * weave * clamp(1.0 - px, 0.0, 1.0);`
        : `#include <color_fragment>
          float dirt = n3(vLocal * 22.0) * 0.6 + n3(vLocal * 71.0) * 0.4;
          diffuseColor.rgb *= 0.72 + 0.42 * dirt;
          float chip = smoothstep(0.72, 0.8, n3(vLocal * 260.0)) * smoothstep(0.52, 0.75, n3(vLocal * 17.0 + 3.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.25, 0.27), chip * 0.22);`)
      .replace('#include <roughnessmap_fragment>', kind === 'cloth' ? '#include <roughnessmap_fragment>' : '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + (dirt - 0.5) * 0.35, 0.05, 1.0);');
  };
  material.customProgramCacheKey = () => `wear-${kind}`;
  return material;
}

/** Materials that every operator and weapon shares. The color comes from the parts themselves. */
export function makeMaterials() {
  return {
    skin: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, envMapIntensity: 0.6 }),
    cloth: wear(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.0, envMapIntensity: 0.7 }), 'cloth'),
    plate: wear(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.25 }), 'plate'),
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.75, envMapIntensity: 1.2 }),
    glass: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.08, metalness: 0.0, transparent: true, opacity: 0.45, depthWrite: false }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(2.4, 2.4, 2.4) })
  };
}
