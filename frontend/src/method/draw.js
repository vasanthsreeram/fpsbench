// Draws on a canvas: the range as the player sees it, and small marks that all drawings share.
import { EYE, TIERS, at, rad } from './path';

const { cos, sin, tan, PI } = Math;
export const INK = '#15181b', SOFT = '#4d5457', BLUE = '#1463d8', LIT = '#6db4ff', HIT = '#37c871', LANE = '#c5c8c6', WALL = '#d7d9d7';
export const COLORS = { orange: '#f59e0b', green: '#22c55e', purple: '#a855f7' };

export function line(g, points, color, width = 2, dash = []) {
  g.beginPath();
  points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.setLineDash(dash);
  g.strokeStyle = color;
  g.lineWidth = width;
  g.stroke();
  g.setLineDash([]);
}

export function text(g, s, x, y, { color = INK, size = 15, align = 'left', sign = false, back } = {}) {
  g.font = sign ? `700 ${size}px "Barlow Condensed", sans-serif` : `600 ${size}px Barlow, sans-serif`;
  g.textAlign = align;
  g.textBaseline = 'middle';
  if (back) {
    const w = g.measureText(s).width + 10;
    g.fillStyle = back;
    g.fillRect(align === 'center' ? x - w / 2 : align === 'right' ? x - w + 5 : x - 5, y - size * 0.68, w, size * 1.36);
  }
  g.fillStyle = color;
  g.fillText(s, x, y + size * 0.06);
}

/** The four bars of the crosshair. */
export function cross(g, x, y, color = '#fff', size = 1, edge = '#000') {
  for (const [c, o] of [[edge, 1], [color, 0]]) {
    if (!c) continue;
    g.fillStyle = c;
    for (const [a, b, w, h] of [[-13, -1, 8, 2], [5, -1, 8, 2], [-1, -13, 2, 8], [-1, 5, 2, 8]]) g.fillRect(x + a * size - o, y + b * size - o, (w === 8 ? 8 * size : 2) + 2 * o, (h === 8 ? 8 * size : 2) + 2 * o);
  }
}

/** A camera at the player's eye. `f` is the size of the picture: pixels for one meter that is one meter away. */
export function camera(yaw, pitch, f, cx, cy) {
  const [sy, cyw, sp, cp] = [sin(rad(yaw)), cos(rad(yaw)), sin(rad(pitch)), cos(rad(pitch))];
  const turn = ([x, y, z]) => {
    const [u, a, b] = [x * cyw - z * sy, x * sy + z * cyw, y - EYE];
    return [u, b * cp - a * sp, a * cp + b * sp];
  };
  const flat = ([u, v, d]) => [cx + (u / d) * f, cy - (v / d) * f];
  return { f, turn, flat, spot: (p) => flat(turn(p)), aim: (a, b) => flat(turn([sin(rad(a)) * cos(rad(b)), EYE + sin(rad(b)), cos(rad(a)) * cos(rad(b))])) };
}

const NEAR = 0.2;
function shape(g, cam, points, color) {
  const p = points.map(cam.turn);
  const out = [];
  p.forEach((a, i) => {
    const b = p[(i + 1) % p.length];
    if (a[2] > NEAR) out.push(a);
    if (a[2] > NEAR !== b[2] > NEAR) {
      const k = (NEAR - a[2]) / (b[2] - a[2]);
      out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, NEAR]);
    }
  });
  if (out.length < 2) return;
  g.beginPath();
  out.map(cam.flat).forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  if (points.length === 2) { g.strokeStyle = color; g.stroke(); } else { g.closePath(); g.fillStyle = color; g.fill(); }
}

const SIDE = 11.4, BACK = 64, FRONT = -3.4;
/** A person. `step` moves the legs, `down` is how far it has fallen, from 0 to 1. */
export function person(g, cam, foot, color, { step = 0, side = 0, down = 0, ghost = false } = {}) {
  const p = cam.turn(foot);
  if (p[2] < NEAR) return;
  const [x, y] = cam.flat(p);
  const m = cam.f / p[2];
  g.save();
  g.translate(x, y);
  if (down) { g.rotate(down * 1.45 * (side || 1)); g.globalAlpha = 1 - Math.max(0, down - 0.75) * 2; }
  g.scale(m, -m);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  if (ghost) {
    g.strokeStyle = '#fff';
    g.lineWidth = 2 / m;
    g.setLineDash([5 / m, 4 / m]);
    g.beginPath();
    g.arc(0, 1.64, 0.22, 0, 2 * PI);
    g.rect(-0.34, 0, 0.68, 1.4);
    g.stroke();
    g.restore();
    return;
  }
  const limb = (points, c, w) => {
    g.beginPath();
    points.forEach(([a, b], i) => (i ? g.lineTo(a, b) : g.moveTo(a, b)));
    g.strokeStyle = c;
    g.lineWidth = w;
    g.stroke();
  };
  const s = side ? sin(step) * 0.34 : 0.13;
  for (const k of [1, -1]) limb([[0, 0.82], [k * s * 0.5 + side * 0.09, 0.45], [k * s, 0.08 + (side ? Math.max(0, k * cos(step) * side) * 0.12 : 0)]], k > 0 ? '#1d2126' : '#30363d', 0.19);
  limb([[0, 0.92], [side * 0.04, 1.26]], color, 0.42);
  limb([[-side * 0.05, 1.24], [side * 0.2 || 0.12, 1.02], [side * 0.42 || 0.02, 1.14]], '#1d2126', 0.13);
  limb([[side * 0.2 || -0.1, 1.12], [side * 0.72 || 0.12, 1.2]], '#0f1214', 0.08);
  g.beginPath();
  g.arc(side * 0.05, 1.64, 0.21, 0, 2 * PI);
  g.fillStyle = color;
  g.fill();
  g.restore();
}

/** The range with its targets: [{ path, color, t, down, still }]. `ghosts` are places to mark. */
export function range(g, w, h, cam, targets, ghosts = []) {
  const sky = g.createLinearGradient(0, 0, 0, h * 0.6);
  sky.addColorStop(0, '#86a9cb');
  sky.addColorStop(1, '#ccd7df');
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
  shape(g, cam, [[-SIDE, 17, BACK], [SIDE, 17, BACK], [SIDE, 23, BACK], [-SIDE, 23, BACK]], '#a59d8f');
  const put = (level) => {
    for (const x of ghosts) if (x.level === level) person(g, cam, x.at, '', { ghost: true });
    for (const x of targets) {
      if (x.path.level !== level) continue;
      const a = at(x.path, x.t), b = at(x.path, x.t + 0.02);
      const side = Math.sign(b[0] - a[0]);
      person(g, cam, a, COLORS[x.color], { side, step: a[0] * 2.6, down: x.down });
    }
  };
  // The walls at the sides, from one step to the next. The high steps rise above them.
  const sides = (low, z0, z1) => {
    if (low >= 8) return;
    for (const s of [-SIDE, SIDE]) {
      const band = (a, b, color) => shape(g, cam, [[s, a, z0], [s, b, z0], [s, b, z1], [s, a, z1]], color);
      band(low, 8, s < 0 ? '#b0a797' : '#9b9384');
      g.lineWidth = 1;
      for (let z = Math.ceil(z0 / 4) * 4; z < z1; z += 4) shape(g, cam, [[s, low, z], [s, 8, z]], 'rgb(0 0 0 / 0.12)');
      band(6.9, 7.3, '#4f8ed6');
      if (!low) band(0, 0.35, '#33383c');
    }
  };
  const tones = ['', '#77726a', '#827c73', '#8d877d', '#979187', '#a19a8f'];
  for (let k = 5; k > 0; k--) {
    const z = TIERS[k][0] - 1, top = TIERS[k][1], low = TIERS[k - 1][1];
    sides(top, z, k < 5 ? TIERS[k + 1][0] - 1 : BACK);
    put(k);
    shape(g, cam, [[-SIDE, low, z], [SIDE, low, z], [SIDE, top, z], [-SIDE, top, z]], tones[k]);
    g.lineWidth = 1;
    for (let x = -9; x <= 9; x += 3) shape(g, cam, [[x, low, z], [x, top, z]], 'rgb(0 0 0 / 0.13)');
    shape(g, cam, [[-SIDE, top - 0.28, z], [SIDE, top - 0.28, z], [SIDE, top - 0.14, z], [-SIDE, top - 0.14, z]], '#2f6fc4');
    shape(g, cam, [[-SIDE, top - 0.14, z], [SIDE, top - 0.14, z], [SIDE, top, z], [-SIDE, top, z]], '#c9ecff');
  }
  shape(g, cam, [[-SIDE, 0, FRONT], [SIDE, 0, FRONT], [SIDE, 0, 14], [-SIDE, 0, 14]], '#959ba2');
  g.lineWidth = 1;
  for (let x = -9; x <= 9; x += 3) shape(g, cam, [[x, 0, FRONT], [x, 0, 14]], 'rgb(0 0 0 / 0.16)');
  for (let z = 2; z <= 13; z += 3) shape(g, cam, [[-SIDE, 0, z], [SIDE, 0, z]], 'rgb(0 0 0 / 0.16)');
  sides(0, FRONT, 14);
  // The near level stands on the floor, in front of all steps.
  put(0);
}

/** A target from above, at its real size: 0.68 meters wide. */
export function above(g, x, y, m, color = COLORS.orange) {
  const r = Math.max(0.34 * m, 5);
  g.fillStyle = INK;
  g.fillRect(x - r - 1.5, y - r - 1.5, 2 * r + 3, 2 * r + 3);
  g.fillStyle = color;
  g.fillRect(x - r, y - r, 2 * r, 2 * r);
}
export function dot(g, x, y, r, color) {
  g.beginPath();
  g.arc(x, y, r, 0, 2 * PI);
  g.fillStyle = color;
  g.fill();
}
