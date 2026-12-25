#!/usr/bin/env node
// Draws the pictures for `fpsbench aim --input picture`, with the website's own 3D engine.
//   CHROME=/path/to/chrome node frontend/scripts/view_server.mjs [SITE] [PORT]       needs `playwright-core`; SITE is a running `fpsbench site`
// The benchmark sends where the targets are and where the player looks, and gets one JPEG for each moment. The game's
// clock stands still meanwhile. It listens on this computer only.
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
const [site = 'http://127.0.0.1:8790', port = '18793'] = process.argv.slice(2);
const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' }), args: ['--ignore-gpu-blocklist', '--enable-gpu', '--enable-unsafe-swiftshader'] });
browser.on("disconnected", () => process.exit(1)); // Never stay around without a browser.
const page = await browser.newPage({ viewport: { width: 1200, height: 700 }, deviceScaleFactor: 1 });
await page.goto(`${site}/?debug&q=2&tab=range`);
await page.waitForFunction(() => window.arena?.st.replay, null, { timeout: 90000 });
await page.waitForTimeout(3000);
await page.evaluate(async () => {
  const { engine, st, renderer, step, draw } = window.arena;
  const replay = await (await fetch('/api/aim/robot-1')).json();
  // The website's view swaps left and right against the game, so the scene is mirrored first (see docs/range.md).
  const W = replay.map.width;
  for (const b of replay.map.boxes) [b.min[0], b.max[0]] = [W - b.max[0], W - b.min[0]];
  const at = (drill) => { const c = replay.calls.find((c) => c.drill === drill); return structuredClone(replay.frames.find((f) => f.time >= c.look)); };
  const kinds = { near: at('walking'), sniper: at('sniper') };
  const [w, h] = [768, 432];
  document.querySelector('.view').style.cssText = `position:fixed;left:0;top:0;width:${w}px;height:${h}px;z-index:9`;
  Object.assign(replay, { frames: [structuredClone(kinds.near), structuredClone(kinds.near)], shots: [], kills: [], duration: 1 });
  engine.loadReplay(replay); engine.setPlaying(false); engine.setSelectedAgent(0); engine.setCameraMode('pov');
  engine.setZoom = () => {}; // The page sets the zoom for people who watch. Here only the request does.
  await new Promise((r) => setTimeout(r, 1500));
  engine.resize();
  const flat = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const g = flat.getContext('2d');
  const label = (s, x, y, align) => { g.font = '600 12px sans-serif'; g.textAlign = align; g.textBaseline = 'middle'; g.lineWidth = 3; g.strokeStyle = '#000'; g.fillStyle = '#fff'; g.strokeText(s, x, y); g.fillText(s, x, y); };
  function marks(zoom) {
    const focal = (w / 2 / Math.tan((48 * Math.PI) / 180)) * zoom, [X, Y] = [w / 2, h / 2];
    const bars = [];
    for (const d of { 1: [5, 10, 20, 30, 40], 2: [2, 5, 10, 15, 20], 4: [1, 2, 3, 5, 10] }[zoom]) {
      const p = Math.round(focal * Math.tan((d * Math.PI) / 180));
      if (p < X - 14) for (const s of [-1, 1]) { bars.push([X + s * p - 1, Y - 6, 2, 12]); label(`${d}`, X + s * p, Y + 15, 'center'); }
      if (p < Y - 10) for (const s of [-1, 1]) { bars.push([X - 6, Y + s * p - 1, 12, 2]); label(`${d}`, X + 12, Y + s * p, 'left'); }
    }
    bars.push([X - 11, Y - 1, 7, 2], [X + 4, Y - 1, 7, 2], [X - 1, Y - 11, 2, 7], [X - 1, Y + 4, 2, 7]);
    for (const [c, o] of [['#000', 1], ['#fff', 0]]) { g.fillStyle = c; for (const [x, y, a, b] of bars) g.fillRect(x - o, y - o, a + 2 * o, b + 2 * o); }
  }
  // Columns and rows of 8 by 8 along the edges, for a model that names a place and not an angle.
  function grid() {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, 16); g.fillRect(0, h - 16, w, 16); g.fillRect(0, 0, 22, h); g.fillRect(w - 22, 0, 22, h);
    for (let n = 4; n < w / 8 - 2; n += 4) for (const y of [8, h - 8]) label(`${n}`, n * 8 + 4, y, 'center');
    for (let n = 3; n < h / 8 - 1; n += 3) for (const x of [11, w - 11]) label(`${n}`, x, n * 8 + 4, 'center');
    const [X, Y] = [w / 2, h / 2];
    for (const [c, o] of [['#000', 1], ['#fff', 0]]) { g.fillStyle = c; for (const [x, y, a, b] of [[X - 11, Y - 1, 7, 2], [X + 4, Y - 1, 7, 2], [X - 1, Y - 11, 2, 7], [X - 1, Y + 4, 2, 7]]) g.fillRect(x - o, y - o, a + 2 * o, b + 2 * o); }
  }
  window.look = ({ yaw, pitch, zoom, sniper, frames, ago = [], grid: cells, quality = 0.6 }) => frames.map((spots, n) => {
    const two = [0, 1].map((k) => {
      const f = structuredClone(sniper ? kinds.sniper : kinds.near);
      Object.assign(f.agents[0], { yaw: (-yaw * Math.PI) / 180, pitch: (pitch * Math.PI) / 180, reloading: false, alive: true });
      f.agents[0].pos[0] = W - 12;
      spots.forEach((s, i) => Object.assign(f.agents[i + 1], { alive: true, yaw: -s[3], pos: k ? [W - s[4], s[5], s[6]] : [W - s[0], s[1], s[2]] }));
      f.time = k / replay.tick_rate;
      return f;
    });
    replay.frames = two;
    st.zoom = zoom;
    engine.seek(0);
    for (let i = 0; i < 2; i++) step(0);
    if (st.zoom !== zoom) throw new Error("the zoom was changed");
    draw();
    g.drawImage(renderer.domElement, 0, 0, w, h);
    if (cells) grid(); else marks(zoom);
    if (ago[n] !== undefined) {
      const s = ago[n] ? `${ago[n].toFixed(2)} s AGO` : 'NOW';
      g.font = '700 26px sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
      g.fillStyle = '#000'; g.fillRect(26, 20, g.measureText(s).width + 20, 38); g.fillStyle = '#fff'; g.fillText(s, 36, 40);
    }
    return flat.toDataURL('image/jpeg', quality).split(',')[1];
  });
});
let line = Promise.resolve();
createServer((q, r) => {
  let body = '';
  q.on('data', (d) => (body += d));
  q.on('end', () => (line = line.then(async () => {
    let out;
    try { out = { images: await page.evaluate((x) => window.look(x), JSON.parse(body)) }; } catch (e) { out = { error: String(e).slice(0, 300) }; }
    r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify(out));
  })));
}).listen(+port, '127.0.0.1', () => console.log('view server ready'));
