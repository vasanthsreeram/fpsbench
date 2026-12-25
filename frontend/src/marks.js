// The marks on the pictures that the models get. The same as in frontend/scripts/view_server.mjs, which drew the
// originals: a change there belongs here too.
const [W, H] = [768, 432];
const [X, Y] = [W / 2, H / 2];
const CROSS = [[X - 11, Y - 1, 7, 2], [X + 4, Y - 1, 7, 2], [X - 1, Y - 11, 2, 7], [X - 1, Y + 4, 2, 7]];
const STEPS = { 1: [5, 10, 20, 30, 40], 2: [2, 5, 10, 15, 20], 4: [1, 2, 3, 5, 10] };

function label(g, s, x, y, align) {
  Object.assign(g, { font: '600 12px sans-serif', textAlign: align, textBaseline: 'middle', lineWidth: 3, strokeStyle: '#000', fillStyle: '#fff' });
  g.strokeText(s, x, y);
  g.fillText(s, x, y);
}
function bars(g, all) {
  for (const [color, more] of [['#000', 1], ['#fff', 0]]) {
    g.fillStyle = color;
    for (const [x, y, w, h] of all) g.fillRect(x - more, y - more, w + 2 * more, h + 2 * more);
  }
}
/** Lines through the crosshair that count degrees. */
function degrees(g, zoom) {
  const focal = (W / 2 / Math.tan((48 * Math.PI) / 180)) * zoom;
  const all = [];
  for (const d of STEPS[zoom]) {
    const p = Math.round(focal * Math.tan((d * Math.PI) / 180));
    if (p < X - 14) for (const s of [-1, 1]) { all.push([X + s * p - 1, Y - 6, 2, 12]); label(g, `${d}`, X + s * p, Y + 15, 'center'); }
    if (p < Y - 10) for (const s of [-1, 1]) { all.push([X - 6, Y + s * p - 1, 12, 2]); label(g, `${d}`, X + 12, Y + s * p, 'left'); }
  }
  bars(g, [...all, ...CROSS]);
}
/** The numbers of the columns and rows along the edges, or through the big scope the degrees from the crosshair. */
function grid(g, zoom) {
  g.fillStyle = '#000';
  for (const [x, y, w, h] of [[0, 0, W, 16], [0, H - 16, W, 16], [0, 0, 22, H], [W - 22, 0, 22, H]]) g.fillRect(x, y, w, h);
  if (zoom) {
    const focal = (W / 2 / Math.tan((48 * Math.PI) / 180)) * zoom;
    for (let d = -7; d <= 7; d++) {
      const p = focal * Math.tan((d * Math.PI) / 180);
      for (const y of [8, H - 8]) label(g, `${Math.abs(d)}`, X + p, y, 'center');
      for (const y of [16, H - 20]) g.fillRect(Math.round(X + p) - 1, y, 2, 4);
      if (Math.abs(d) > 4) continue;
      for (const x of [11, W - 11]) label(g, `${Math.abs(d)}`, x, Y + p, 'center');
      for (const x of [22, W - 26]) g.fillRect(x, Math.round(Y + p) - 1, 4, 2);
    }
    return bars(g, CROSS);
  }
  for (let n = 4; n < W / 8 - 2; n += 4) for (const y of [8, H - 8]) label(g, `${n}`, n * 8 + 4, y, 'center');
  for (let n = 3; n < H / 8 - 1; n += 3) for (const x of [11, W - 11]) label(g, `${n}`, x, n * 8 + 4, 'center');
  bars(g, CROSS);
}
/** `ago` is written on the picture when there are several. */
export function mark(g, { zoom, cells, ago }) {
  if (cells) grid(g);
  else if (zoom === 8) grid(g, zoom);
  else degrees(g, zoom);
  if (ago === undefined) return;
  const s = ago ? `${ago.toFixed(2)} s AGO` : 'NOW';
  Object.assign(g, { font: '700 26px sans-serif', textAlign: 'left', textBaseline: 'middle', fillStyle: '#000' });
  g.fillRect(26, 20, g.measureText(s).width + 20, 38);
  g.fillStyle = '#fff';
  g.fillText(s, 36, 40);
}
