// The rules of the range, as in src/aim.blood, so the drawings on this page move, turn and hit like the real test.
// The player stands at 0, 0 and looks along z. x runs to the right. Meters, seconds and degrees.
const { atan2, cos, floor, hypot, sin, sqrt, tan } = Math;
const TAU = 2 * Math.PI;
export const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

export const EYE = 1.6;
export const LOOK = 1.1; // The first look comes this long after the targets are up.
/** How far away and how high the levels are. */
export const TIERS = [[10, 0], [15, 2], [20, 4.7], [34, 9], [46, 13], [58, 17]];
const BULLET = 120;

/** Path.at */
export function at(p, t) {
  const [far, high] = TIERS[p.level];
  if (p.way === 'surging' || p.way === 'curving') {
    const a = p.start * TAU + (p.speed / p.reach) * t;
    return [p.reach * sin(a), high, far + (p.deep || 0) * (1 + cos(a))];
  }
  const lap = 4 * p.reach;
  let s = p.start * lap + p.speed * t;
  s -= floor(s / lap) * lap;
  return [s < 2 * p.reach ? s - p.reach : 3 * p.reach - s, high, far];
}

/** Turn and height from the eye to a target's chest. */
export const chest = ([x, y, z]) => [deg(atan2(x, z)), deg(atan2(y + 1 - EYE, hypot(x, z)))];

/** How long the sniper bullet needs. All other shots arrive at once. */
export function flight(p, t) {
  if (p.way !== 'sniper') return 0;
  let s = 0;
  for (let i = 0; i < 6; i++) {
    const [x, y, z] = at(p, t + s);
    s = hypot(x, y + 1 - EYE, z) / BULLET;
  }
  return s;
}

/** Does a shot in this direction hit a target that stands here? The body is a box and the head is a ball. */
export function hits([x, y, z], yaw, pitch) {
  const d = [sin(rad(yaw)) * cos(rad(pitch)), sin(rad(pitch)), cos(rad(yaw)) * cos(rad(pitch))];
  const head = [x, y + 1.64 - EYE, z];
  const along = head[0] * d[0] + head[1] * d[1] + head[2] * d[2];
  if (sqrt(Math.max(0, head[0] ** 2 + head[1] ** 2 + head[2] ** 2 - along ** 2)) < 0.22) return true;
  let [near, far] = [0, Infinity];
  const box = [[x - 0.34, x + 0.34], [y - EYE, y + 1.44 - EYE], [z - 0.34, z + 0.34]];
  for (let i = 0; i < 3; i++) {
    const [a, b] = box[i].map((v) => v / d[i]);
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  return near <= far;
}

function sizes(steps) {
  const up = [];
  let v = 0;
  for (const [end, step] of steps) while (v + step < end + 0.01) up.push((v = Math.round((v + step) * 10) / 10));
  return [...up.map((x) => -x).reverse(), 0, ...up];
}
const FIX_TURNS = sizes([[3, 0.2], [8, 0.5], [35, 1]]);
const FIX_HEIGHTS = sizes([[2, 0.2], [5, 0.5], [12, 1]]);
const closest = (list, x) => list.reduce((best, s) => (Math.abs(s - x) < Math.abs(best - x) ? s : best));
const whole = (x, lo, hi) => Math.min(hi, Math.max(lo, Math.round(x)));
export const firstTurn = ([a, b]) => [whole(a, -35, 35), whole(b, -10, 20)];
export const correction = ([a, b], [yaw, pitch]) => [closest(FIX_TURNS, a - yaw), closest(FIX_HEIGHTS, b - pitch)];

/** Where a robot expects the target `after` seconds after its look: 0 knows the path, 1 works out the speed, 2 aims where the target is. */
export function guess(robot, p, now, after) {
  if (robot === 0) return at(p, now + after);
  const b = at(p, now);
  if (robot === 2) return b;
  let x = b[0] + (b[0] - at(p, now - 0.25)[0]) * 4 * after;
  for (let i = 0; i < 4; i++) {
    if (x > p.reach) x = 2 * p.reach - x;
    if (x < -p.reach) x = -2 * p.reach - x;
  }
  return [x, b[1], b[2]];
}

/** A whole shot of a robot: both looks, both turns, and whether it hits. */
export function robotShot(robot, p) {
  const first = firstTurn(chest(guess(robot, p, LOOK, 1)));
  const fix = correction(chest(guess(robot, p, LOOK + 1, 1)), first);
  const [yaw, pitch] = [first[0] + fix[0], first[1] + fix[1]];
  return { x: tan(rad(yaw)) * TIERS[p.level][0], hit: hits(at(p, LOOK + 2), yaw, pitch) };
}
