#!/usr/bin/env node
// Draws the pictures for `fpsbench aim` and `fpsbench sniper` with `--input picture`, with the website's own 3D engine.
//   CHROME=/path/to/chrome node frontend/scripts/view_server.mjs [SITE] [PORT]       needs `playwright-core`; SITE is a running `fpsbench site`
// The benchmark sends where the targets are and where the player looks, and gets one JPEG for each moment. The game's
// clock stands still meanwhile. It listens on this computer only. The sniper test has its own range, so its requests say
// "range":"sniper" and are drawn on a page of their own, which opens at the first one. The other page never notices.
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
const [site = 'http://127.0.0.1:8790', port = '18793'] = process.argv.slice(2);
const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' }), args: ['--ignore-gpu-blocklist', '--enable-gpu', '--enable-unsafe-swiftshader'] });
browser.on("disconnected", () => process.exit(1)); // Never stay around without a browser.
async function open(range) {
const page = await browser.newPage({ viewport: { width: 1200, height: 700 }, deviceScaleFactor: 1 });
await page.goto(`${site}/?debug&q=2&tab=range`);
await page.waitForFunction(() => window.arena?.st.replay, null, { timeout: 90000 });
await page.waitForTimeout(3000);
await page.evaluate(async (range) => {
  const { engine, st, renderer, operators, step, draw } = window.arena;
  const lone = range === 'sniper'; // One person, on the long range.
  const answer = await fetch(lone ? '/api/sniper/robot-0-coords' : '/api/aim/robot-1');
  if (!answer.ok) throw new Error(`the site has no ${range} range`);
  const replay = await answer.json();
  // The website's view swaps left and right against the game, so the scene is mirrored first (see docs/range.md).
  const W = replay.map.width;
  for (const b of replay.map.boxes) [b.min[0], b.max[0]] = [W - b.max[0], W - b.min[0]];
  const me = lone ? replay.frames[0].agents[0].pos[0] : 12; // Where the player stands.
  const at = (drill) => { const c = replay.calls.find((c) => c.drill === drill); return structuredClone(replay.frames.find((f) => f.time >= c.look)); };
  const kinds = lone ? { near: at(replay.calls[0].drill) } : { near: at('walking') };
  if (!lone) {
    // The player with the scoped rifle: from the still test, the only one of these two that has far targets.
    const { calls, frames } = await (await fetch('/api/still/robot-1')).json(), far = calls.find((c) => c.drill === 'far');
    kinds.sniper = frames.find((f) => f.time >= far.look);
  }
  const [w, h] = [768, 432];
  document.querySelector('.view').style.cssText = `position:fixed;left:0;top:0;width:${w}px;height:${h}px;z-index:9`;
  Object.assign(replay, { frames: [structuredClone(kinds.near), structuredClone(kinds.near)], shots: [], kills: [], duration: 1 });
  engine.loadReplay(replay); engine.setPlaying(false); engine.setSelectedAgent(0); engine.setCameraMode('pov');
  engine.setZoom = () => {}; // The page sets the zoom for people who watch. Here only the request does.
  await new Promise((r) => setTimeout(r, 1500));
  engine.resize();
  if (lone) window.requestAnimationFrame = () => 0; // Only a request draws here. Drawing all the time would slow both pages down.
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
  // Columns and rows of 8 by 8 along the edges, for a model that names a place and not an angle. The sniper test has its
  // degrees there too, so that no number is ever drawn over the person.
  function grid(degrees) {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, 16); g.fillRect(0, h - 16, w, 16); g.fillRect(0, 0, 22, h); g.fillRect(w - 22, 0, 22, h);
    if (degrees) {
      const focal = (w / 2 / Math.tan((48 * Math.PI) / 180)) * degrees;
      for (let d = -7; d <= 7; d++) {
        const p = focal * Math.tan((d * Math.PI) / 180);
        for (const y of [8, h - 8]) label(`${Math.abs(d)}`, w / 2 + p, y, 'center');
        for (const y of [16, h - 20]) g.fillRect(Math.round(w / 2 + p) - 1, y, 2, 4);
        if (Math.abs(d) > 4) continue;
        for (const x of [11, w - 11]) label(`${Math.abs(d)}`, x, h / 2 + p, 'center');
        for (const x of [22, w - 26]) g.fillRect(x, Math.round(h / 2 + p) - 1, 4, 2);
      }
    } else for (let n = 4; n < w / 8 - 2; n += 4) for (const y of [8, h - 8]) label(`${n}`, n * 8 + 4, y, 'center');
    if (!degrees) for (let n = 3; n < h / 8 - 1; n += 3) for (const x of [11, w - 11]) label(`${n}`, x, n * 8 + 4, 'center');
    const [X, Y] = [w / 2, h / 2];
    for (const [c, o] of [['#000', 1], ['#fff', 0]]) { g.fillStyle = c; for (const [x, y, a, b] of [[X - 11, Y - 1, 7, 2], [X + 4, Y - 1, 7, 2], [X - 1, Y - 11, 2, 7], [X - 1, Y + 4, 2, 7]]) g.fillRect(x - o, y - o, a + 2 * o, b + 2 * o); }
  }
  const pictures = ({ yaw, pitch, zoom, sniper, frames, ago = [], grid: cells, quality = 0.6, fit }) => frames.map((spots, n) => {
    const two = [0, 1].map((k) => {
      const f = structuredClone(sniper ? kinds.sniper : kinds.near);
      Object.assign(f.agents[0], { yaw: (-yaw * Math.PI) / 180, pitch: (pitch * Math.PI) / 180, reloading: false, alive: true });
      f.agents[0].pos[0] = W - me;
      spots.forEach((s, i) => Object.assign(f.agents[i + 1], { alive: true, yaw: -s[3], pos: k ? [W - s[4], s[5], s[6]] : [W - s[0], s[1], s[2]] }));
      f.time = k / replay.tick_rate;
      return f;
    });
    replay.frames = two;
    st.zoom = zoom;
    engine.seek(0);
    if (lone) {
      // The legs follow the way covered, so the three pictures show three moments of one run. (See Operator.pose.)
      const [s] = spots, speed = Math.hypot(s[4] - s[0], s[6] - s[2]) * replay.tick_rate;
      const stride = 0.95 + 1.2 * Math.min(1, speed / 5.4);
      // The rest is set back, so nothing is left of the pictures before.
      Object.assign(operators()[1], { phase: (100 + s[0] * Math.sign(s[4] - s[0]) - speed) / stride, vx: 0, vz: 0, crouch: 0, aim: 0, kick: 0 });
    }
    for (let i = 0; i < 2; i++) step(0);
    if (st.zoom !== zoom) throw new Error("the zoom was changed");
    draw();
    g.drawImage(renderer.domElement, 0, 0, w, h);
    if (cells) grid(); else if (lone) grid(zoom); else marks(zoom);
    if (ago[n] !== undefined) {
      const s = ago[n] ? `${ago[n].toFixed(2)} s AGO` : 'NOW';
      g.font = '700 26px sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
      g.fillStyle = '#000'; g.fillRect(26, 20, g.measureText(s).width + 20, 38); g.fillStyle = '#fff'; g.fillText(s, 36, 40);
    }
    if (fit) {
      const copy = Object.assign(document.createElement('canvas'), { width: w, height: h });
      copy.getContext('2d').drawImage(flat, 0, 0);
      return copy;
    }
    return flat.toDataURL('image/jpeg', quality).split(',')[1];
  });
  // With `fit`, all pictures of a request get the same quality: the best one with which they are no longer than that together.
  window.look = (ask) => {
    const drawn = pictures(ask);
    if (!ask.fit) return drawn;
    for (let q = 95; q >= 40; q--) {
      const out = drawn.map((c) => c.toDataURL('image/jpeg', q / 100).split(',')[1]);
      if (out.reduce((n, s) => n + s.length, 0) <= ask.fit) return out;
    }
    throw new Error('the pictures do not fit');
  };
}, range);
return page;
}
const pages = { aim: await open('aim') };
let line = Promise.resolve();
createServer((q, r) => {
  let body = '';
  q.on('data', (d) => (body += d));
  q.on('end', () => (line = line.then(async () => {
    let out;
    try {
      const ask = JSON.parse(body), range = ask.range === 'sniper' ? 'sniper' : 'aim';
      pages[range] ??= await open(range);
      out = { images: await pages[range].evaluate((x) => window.look(x), ask) };
    } catch (e) { out = { error: String(e).slice(0, 300) }; }
    r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify(out));
  })));
}).listen(+port, '127.0.0.1', () => console.log('view server ready'));
