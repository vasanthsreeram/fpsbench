// Draws what a player sees at each call of the range, with the website's own 3D engine.
//   node range_pictures.mjs SITE OUT [QUALITY]      needs `playwright-core` and Chrome
// Two pictures a call: 0.2 seconds before the player has to decide, and at that moment. No text or map is on
// them, only the crosshair. Every model gets the same files.
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
const [site, out, quality = '0.6'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' }), args: ['--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
await page.goto(`${site}/?debug&q=2`);
await page.waitForFunction(() => window.arena?.st.replay);
await page.waitForTimeout(3000);
const shots = await page.evaluate(async (quality) => {
  const { engine, st, renderer, step, draw } = window.arena;
  // The robot waits 0.25 seconds, so the view still stands still when the picture is taken.
  const replay = await (await fetch('/api/range/robot-1')).json();
  // The website's view swaps left and right against the game (x grows to the right there, to the left here).
  // Nobody sees that when watching, but a model has to answer "left" or "right". So the scene is mirrored first.
  const W = replay.map.width;
  for (const b of replay.map.boxes) [b.min[0], b.max[0]] = [W - b.max[0], W - b.min[0]];
  for (const f of replay.frames) for (const a of f.agents) { a.pos[0] = W - a.pos[0]; a.yaw = -a.yaw; }
  for (const x of replay.shots) { x.start[0] = W - x.start[0]; x.end[0] = W - x.end[0]; }
  const view = document.querySelector('.view');
  view.style.cssText = 'position:fixed;left:0;top:0;width:1024px;height:576px;z-index:9';
  engine.loadReplay(replay); engine.setPlaying(false); engine.setSelectedAgent(0); engine.setCameraMode('pov');
  await new Promise((r) => setTimeout(r, 1500));
  engine.resize();
  const flat = Object.assign(document.createElement('canvas'), { width: 1024, height: 576 });
  const g = flat.getContext('2d');
  const files = [];
  for (const c of replay.calls) for (const back of [0.2, 0]) {
    engine.seek(c.look - back);
    for (let i = 0; i < 3; i++) step(0);
    draw();
    g.drawImage(renderer.domElement, 0, 0, 1024, 576);
    for (const [fill, grow] of [['#000', 1], ['#fff', 0]]) {
      g.fillStyle = fill;
      for (const [x, y, w, h] of [[-15, -1, 9, 2], [6, -1, 9, 2], [-1, -15, 2, 9], [-1, 6, 2, 9]]) g.fillRect(512 + x - grow, 288 + y - grow, w + 2 * grow, h + 2 * grow);
    }
    files.push(flat.toDataURL('image/jpeg', +quality).split(',')[1]);
  }
  return { files, quality: window.arena.quality(), size: [renderer.domElement.width, renderer.domElement.height], camera: st.camMode };
}, quality);
shots.files.forEach((f, i) => writeFileSync(`${out}/${Math.floor(i / 2)}-${i % 2}.jpg`, Buffer.from(f, 'base64')));
console.log(shots.files.length, 'pictures', shots.size, 'quality', shots.quality, 'largest', Math.max(...shots.files.map((f) => f.length)), 'letters');
await browser.close();
