import { createSignal } from 'solid-js';
import { Bar, Choice, createClock, Drawing } from './clock';
import { above, BLUE, cross, dot, HIT, INK, LANE, line, SOFT, text } from './draw';
import { at, guess, LOOK, robotShot } from './path';
import { WIDE } from './Moves';

const PATHS = {
  walking: { way: 'walking', level: 1, reach: 6.75, speed: 2.8, start: 0.92 },
  surging: { way: 'surging', level: 1, reach: 6.75, speed: 7, start: 0.465 }
};
const SHOTS = Object.fromEntries(Object.entries(PATHS).map(([k, p]) => [k, [0, 1, 2].map((r) => robotShot(r, p))]));

/** The three robots shoot at the same target. Each one is a strip in the table of robots. */
export function createRobots() {
  const clock = createClock({ from: -0.6, to: 1.9, rate: 0.4, still: 1.02 });
  const [way, setWay] = createSignal('surging');

  const strip = (robot) => (g, w, h, time) => {
    g.clearRect(0, 0, w, h);
    const t = Math.min(time, 1), path = PATHS[way()], m = w / WIDE, y = h - Math.max(0.55 * m, 8) - 7;
    const left = (path.reach + 0.5) * m + 1;
    const spot = (x) => left + x * m;
    const now = LOOK + 1; // The second look: the last answer before the shot.
    line(g, [[1, y], [2 * left - 1, y]], LANE, Math.max(1.1 * m, 16));
    const x = at(path, now + t)[0];
    if (t >= 0) {
      const seen = at(path, now)[0], { x: aim, hit } = SHOTS[way()][robot];
      const r = Math.max(2.5, 0.16 * m);
      const a = Math.min(1, t / 0.2);
      if (robot === 1) dot(g, spot(at(path, now - 0.25)[0]), y, r, SOFT);
      dot(g, spot(seen), y, r, SOFT);
      const top = y - Math.max(0.55 * m, 8) - 5;
      if (robot < 2) {
        const end = spot(seen) + (spot(guess(robot, path, now, 1)[0]) - spot(seen)) * a;
        line(g, [[spot(seen), y - 4], [spot(seen), top], [end, top]], BLUE, 2.5);
      }
      if (t >= 1) text(g, hit ? 'Hit' : 'Miss', 2 * left + 1.6 * m, y, { sign: true, size: 26, color: hit ? INK : '#fff', back: hit ? HIT : INK });
      above(g, spot(x), y, m);
      if (a === 1) {
        if (robot < 2) line(g, [[spot(aim), top], [spot(aim), y - 14]], BLUE, 2.5);
        cross(g, spot(aim), y, '#fff', 1);
      }
    } else above(g, spot(x), y, m);
  };
  const label = (robot) => {
    const how = ['aims where the target will be', 'aims where the target would be if it kept its speed', 'aims where the target is'][robot];
    return `Seen from above, a ${way()} target. This robot ${how}. The shot ${SHOTS[way()][robot].hit ? 'hits' : 'misses'}.`;
  };
  const say = (t) => (t < 0 ? 'Before the look' : t < 1 ? 'The robot has picked its aim and waits' : 'The shot');
  return {
    root: clock.root,
    Strip: (p) => <Drawing clock={clock} draw={strip(p.robot)} shape="215 / 24" label={label(p.robot)} />,
    Tools: () => (
      <>
        <Bar clock={clock} name="the three robots" say={say}>
          <Choice label="Movement" value={way()} pick={(w) => { setWay(w); clock.paint(); }} options={[['walking', 'Walking'], ['surging', 'Surging']]} />
        </Bar>
        <p class="m-note">The second look and the shot 1 second later, seen from above and 2.5 times slower. The crosshair is the aim that the robot picked, and the gray dots are the positions it used.</p>
      </>
    )
  };
}
