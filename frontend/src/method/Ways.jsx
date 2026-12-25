import { createSignal } from 'solid-js';
import { Bar, createClock, Drawing } from './clock';
import { BLUE, camera, cross, INK, LIT, line, range, text } from './draw';
import { at, chest, firstTurn, rad } from './path';

const stand = (color, level, x) => ({ color, t: 0, path: { way: 'near', level, reach: 9, speed: 0, start: (x + 9) / 36 } });
const TARGETS = [stand('orange', 1, 4.9), stand('green', 0, -3.8), stand('purple', 2, -2.2)];
const where = chest(at(TARGETS[0].path, 0));
const turn = firstTurn(where);
const COLUMNS = 96, ROWS = 54, HALF = Math.tan(rad(48));
// Where the chest is on the picture: from -1 to 1, to the right and up.
const px = Math.tan(rad(where[0])) / HALF;
const py = (Math.tan(rad(where[1])) / Math.cos(rad(where[0])) / HALF) * (COLUMNS / ROWS);
const cell = [Math.floor(((px + 1) / 2) * COLUMNS), Math.floor(((1 - py) / 2) * ROWS)];
const part = (t, a, b) => { const k = Math.min(1, Math.max(0, (t - a) / (b - a))); return k * k * (3 - 2 * k); };

function view(grid) {
  return (g, w, h, t) => {
    const f = w / 2 / HALF;
    const cam = camera(0, 0, f, w / 2, h / 2);
    range(g, w, h, cam, TARGETS);
    const mid = [w / 2, h / 2], c = w / COLUMNS;
    const goal = grid ? [(cell[0] + 0.5) * c, (cell[1] + 0.5) * c] : cam.aim(...turn);
    const one = part(t, 1, 1.8), two = part(t, 2.8, 3.6), go = part(t, 4.6, 5.2);
    const size = w > 420 ? 14 : 12;
    if (grid) {
      const edge = size + 6;
      if (one) { g.fillStyle = 'rgb(109 180 255 / 0.75)'; g.fillRect(cell[0] * c, 0, c, h * one); }
      if (two) { g.fillStyle = 'rgb(109 180 255 / 0.75)'; g.fillRect(0, cell[1] * c, w * two, c); }
      g.fillStyle = '#000';
      g.fillRect(0, 0, w, edge);
      g.fillRect(0, 0, edge + 4, h);
      for (let n = 12; n < COLUMNS; n += 12) if (!one || Math.abs(n - cell[0]) > 5) text(g, n, (n + 0.5) * c, edge / 2, { size, color: '#fff', align: 'center' });
      for (let n = 9; n < ROWS; n += 9) if (!two || Math.abs(n - cell[1]) > 4) text(g, n, (edge + 4) / 2, (n + 0.5) * c, { size, color: '#fff', align: 'center' });
      if (one) text(g, cell[0], (cell[0] + 0.5) * c, edge / 2, { size, color: INK, align: 'center', back: LIT });
      if (two) text(g, cell[1], (edge + 4) / 2, (cell[1] + 0.5) * c, { size, color: INK, align: 'center', back: LIT });
    } else {
      for (const d of [5, 10, 20, 30, 40]) {
        const r = f * Math.tan(rad(d));
        for (const s of [-1, 1]) {
          g.fillStyle = '#000'; g.fillRect(mid[0] + s * r - 2, mid[1] - 6, 4, 12);
          g.fillStyle = '#fff'; g.fillRect(mid[0] + s * r - 1, mid[1] - 5, 2, 10);
          if (d > 5) text(g, d, mid[0] + s * r, mid[1] + 17, { size, color: '#fff', align: 'center', back: 'rgb(21 24 27 / 0.75)' });
          if (r > h / 2 - 8) continue;
          g.fillStyle = '#000'; g.fillRect(mid[0] - 6, mid[1] + s * r - 2, 12, 4);
          g.fillStyle = '#fff'; g.fillRect(mid[0] - 5, mid[1] + s * r - 1, 10, 2);
        }
      }
      const corner = [mid[0] + (goal[0] - mid[0]) * one, mid[1]];
      if (one) { line(g, [mid, corner], '#fff', 6); line(g, [mid, corner], BLUE, 4); }
      if (two) { const top = [goal[0], mid[1] + (goal[1] - mid[1]) * two]; line(g, [corner, top], '#fff', 6); line(g, [corner, top], BLUE, 4); }
    }

    // The same place through a glass, 5 times larger.
    const r = h * 0.2, glass = [w * 0.21, h * 0.318], k = 5;
    const spot = cam.aim(...where);
    g.save();
    g.beginPath();
    g.arc(...glass, r, 0, 7);
    g.clip();
    const to = ([x, y]) => [glass[0] + (x - spot[0]) * k, glass[1] + (y - spot[1]) * k];
    range(g, w, h, camera(0, 0, f * k, ...to(mid)), TARGETS);
    if (grid) {
      const [x0, y0] = to([0, 0]), s = c * k;
      for (let x = x0 + Math.ceil((glass[0] - r - x0) / s) * s; x < glass[0] + r; x += s) line(g, [[x, glass[1] - r], [x, glass[1] + r]], 'rgb(255 255 255 / 0.4)', 1);
      for (let y = y0 + Math.ceil((glass[1] - r - y0) / s) * s; y < glass[1] + r; y += s) line(g, [[glass[0] - r, y], [glass[0] + r, y]], 'rgb(255 255 255 / 0.4)', 1);
      g.fillStyle = 'rgb(109 180 255 / 0.6)';
      if (one) g.fillRect(x0 + cell[0] * s, glass[1] - r, s, 2 * r * one);
      if (two) g.fillRect(glass[0] - r, y0 + cell[1] * s, 2 * r * two, s);
    } else {
      const big = camera(0, 0, f * k, ...to(mid));
      for (let a = turn[0] - 9; a < turn[0] + 10; a++) line(g, [big.aim(a, -5), big.aim(a, 16)], 'rgb(255 255 255 / 0.4)', 1);
      for (let b = turn[1] - 9; b < turn[1] + 10; b++) line(g, [big.aim(turn[0] - 10, b), big.aim(turn[0] + 10, b)], 'rgb(255 255 255 / 0.4)', 1);
      if (one) line(g, [big.aim(turn[0], -5), big.aim(turn[0], 16)], LIT, 3);
      if (two) line(g, [big.aim(turn[0] - 10, turn[1]), big.aim(turn[0] + 10, turn[1])], LIT, 3);
    }
    if (go > 0.95) cross(g, ...to(goal), '#fff', 0.8);
    g.restore();
    g.beginPath();
    g.arc(...glass, r, 0, 7);
    g.strokeStyle = '#fff';
    g.lineWidth = 2;
    g.stroke();
    g.beginPath();
    g.arc(...spot, r / k + 3, 0, 7);
    g.stroke();
    cross(g, mid[0] + (goal[0] - mid[0]) * go, mid[1] + (goal[1] - mid[1]) * go, '#fff', w > 420 ? 1.2 : 0.9);
  };
}

export default function Ways() {
  const clock = createClock({ from: 0, to: 8, still: 6 });
  const [step, setStep] = createSignal(0);
  clock.each((t) => setStep(t < 1 ? 0 : t < 2.8 ? 1 : t < 4.6 ? 2 : 3));
  const Out = (p) => <p class="m-out"><span classList={{ on: step() > 0 }}>{p.one}</span><span classList={{ on: step() > 1 }}>{p.two}</span></p>;
  const angles = [`${turn[0]}° right`, `${turn[1]}° up`];
  const names = [`Column ${cell[0]}`, `Row ${cell[1]}`];
  const say = () => ['The picture', 'First choice: left and right', 'Second choice: up and down', 'The crosshair turns there'][step()];
  return (
    <figure ref={clock.root}>
      <div class="m-pair m-wide">
        <div><h5>Angles</h5><Drawing clock={clock} draw={view(false)} shape="16 / 9" label={`The model picks how far to turn: ${angles.join(' and ')}. The crosshair goes there.`} /><Out one={angles[0]} two={angles[1]} /></div>
        <div><h5>Column and row</h5><Drawing clock={clock} draw={view(true)} shape="16 / 9" label={`The model picks a place on the picture: ${names.join(' and ')}. The crosshair goes to the middle of that cell.`} /><Out one={names[0]} two={names[1]} /></div>
      </div>
      <Bar clock={clock} name="two ways to answer" step={5} say={say} />
      <figcaption>The first turn in the still test, answered in two ways. The orange target is called. The round glass shows its place 5 times larger, with the steps the model can pick from.</figcaption>
    </figure>
  );
}
