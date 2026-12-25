/** The 3D view swaps left and right against the game (docs/range.md). On the range "left" has to be left, so there the
 *  whole replay is mirrored before it is shown. The programs that draw pictures for the models load the replay
 *  themselves and mirror it on their own, so this must stay out of the engine. */
export function mirror(replay) {
  const W = replay.map.width;
  for (const b of replay.map.boxes) [b.min[0], b.max[0]] = [W - b.max[0], W - b.min[0]];
  for (const f of replay.frames) for (const a of f.agents) { a.pos[0] = W - a.pos[0]; a.yaw = -a.yaw; }
  for (const s of replay.shots) { s.start[0] = W - s.start[0]; s.end[0] = W - s.end[0]; }
  return replay;
}
