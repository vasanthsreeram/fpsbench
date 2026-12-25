import { For } from 'solid-js';
import { Bar, createClock, Drawing } from './clock';
import { above, BLUE, dot, LANE, line, SOFT, text } from './draw';
import { at, flight } from './path';

// Every speed is one that the test can pick, and all five paths are back at their start after 21.6 seconds.
export const LOOP = 21.6;
const ROWS = [
  { name: 'Walking', what: 'There and back at one speed.', speed: '2 to 3', path: { way: 'walking', level: 1, reach: 6.75, speed: 2.5, start: 0.1 } },
  { name: 'Running', what: 'There and back at one speed.', speed: '5.5 to 7', path: { way: 'running', level: 1, reach: 6.75, speed: 6.25, start: 0.3 } },
  { name: 'Surging', what: 'There and back, but it speeds up and slows down.', speed: 'up to 6 to 8', path: { way: 'surging', level: 1, reach: 6.75, speed: (6.75 * 2 * Math.PI * 4) / LOOP, start: 0.8 } },
  { name: 'Curving', what: 'Around a flat loop, so it also comes closer and goes away again.', speed: 'up to 4 to 6', path: { way: 'curving', level: 1, reach: 6.75, speed: (6.75 * 2 * Math.PI * 3) / LOOP, start: 0.05, deep: 1.5 } },
  { name: 'Sniper', what: 'There and back at one speed, far away. The bullet needs time to arrive.', speed: '4 to 6.5', path: { way: 'sniper', level: 4, reach: 9.5, speed: 38 / 7.2, start: 0.2 } }
];
/** All strips have this width in meters, so the speeds can be compared. */
export const WIDE = 21.5;

function strip(path) {
  return (g, w, h, t) => {
    g.clearRect(0, 0, w, h);
    const m = w / WIDE;
    const far = at({ ...path, deep: 0 }, 0)[2] + (path.deep || 0);
    const spot = (s) => { const [x, , z] = at(path, s); return [w / 2 + x * m, h / 2 - (z - far) * m]; };
    if (path.deep) {
      g.beginPath();
      g.ellipse(w / 2, h / 2, path.reach * m, path.deep * m, 0, 0, 7);
      g.strokeStyle = LANE;
      g.lineWidth = Math.max(m, 12);
      g.stroke();
    } else line(g, [[w / 2 - (path.reach + 0.5) * m, h / 2], [w / 2 + (path.reach + 0.5) * m, h / 2]], LANE, Math.max(1.1 * m, 16));
    for (const ago of [1, 0.75, 0.5, 0.25]) dot(g, ...spot(t - ago), Math.max(2.5, 0.16 * m), SOFT);
    if (path.way === 'sniper') {
      const to = spot(t + flight(path, t));
      g.beginPath();
      g.arc(...to, Math.max(0.34 * m, 5) + 4, 0, 7);
      g.strokeStyle = BLUE;
      g.lineWidth = 2.5;
      g.stroke();
    }
    above(g, ...spot(t), m);
  };
}

export default function Moves() {
  const clock = createClock({ from: 0, to: LOOP, still: 4.6 });
  return (
    <div class="m-moves" ref={clock.root}>
      <table>
        <thead><tr><th>Movement</th><th>What the target does</th><th class="num">Meters a second</th></tr></thead>
        <tbody>
          <For each={ROWS}>{(r) => (
            <>
              <tr class="m-over"><th>{r.name}</th><td>{r.what}</td><td class="num">{r.speed}</td></tr>
              <tr><td colspan="3"><Drawing clock={clock} draw={strip(r.path)} shape={r.path.deep ? '215 / 48' : '215 / 17'} label={`${r.name}, seen from above. ${r.what}`} /></td></tr>
            </>
          )}</For>
        </tbody>
      </table>
      <Bar clock={clock} name="the five movements" />
      <p class="m-note">Seen from above, in real time and all at the same scale. The gray dots show where the target was 0.25, 0.5, 0.75 and 1 second ago: the further apart, the faster. For the sniper shot, the blue ring is the place to aim at when the bullet leaves now.</p>
    </div>
  );
}
