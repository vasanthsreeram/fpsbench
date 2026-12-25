import { Bar, createClock, Drawing } from './clock';
import { above, BLUE, HIT, INK, LANE, line, SOFT, text } from './draw';
import { at, chest, hits, LOOK, rad } from './path';

const path = { way: 'walking', level: 0, reach: 4.5, speed: 2.5, start: (3 - 2.5 * LOOK) / 18 };
const was = at(path, LOOK), will = at(path, LOOK + 1);

function side(aim) {
  const [yaw, pitch] = chest(aim);
  const hit = hits(will, yaw, pitch);
  return (g, w, h, t) => {
    g.clearRect(0, 0, w, h);
    const m = w / 10.8;
    const spot = ([x, , z]) => [w / 2 + x * m, h - 0.75 * m - z * m];
    const me = spot([0, 0, 0]), now = spot(at(path, LOOK + t)), old = spot(was);
    const lane = spot([0, 0, 10])[1];
    g.fillStyle = LANE;
    g.fillRect(w / 2 - 4.9 * m, lane - 0.62 * m, 9.8 * m, 1.24 * m);
    if (t >= 0) {
      const end = [Math.sin(rad(yaw)), Math.cos(rad(yaw))];
      const far = spot([end[0] * 11.2, 0, end[1] * 11.2]);
      const to = spot(aim);
      const fired = t >= 1;
      line(g, [me, fired ? far : to], fired ? BLUE : SOFT, fired ? 3 : 2, fired ? [] : [6, 6]);
      const r = Math.max(0.34 * m, 5);
      g.setLineDash([4, 3]);
      g.strokeStyle = SOFT;
      g.lineWidth = 2;
      g.strokeRect(old[0] - r, old[1] - r, 2 * r, 2 * r);
      g.setLineDash([]);
      g.beginPath();
      g.arc(...to, r + 7, 0, 7);
      g.strokeStyle = BLUE;
      g.lineWidth = 2.5;
      g.stroke();
    }
    above(g, ...now, m);
    if (t >= 1) text(g, hit ? 'Hit' : 'Miss', w / 2, h * 0.5, { sign: true, size: 34, align: 'center', color: hit ? INK : '#fff', back: hit ? HIT : INK });
    else if (t >= 0) text(g, 'waiting', w / 2, h * 0.5, { align: 'center', back: '#d7d9d7' });
    g.beginPath();
    g.arc(...me, 8, 0, 7);
    g.fillStyle = INK;
    g.fill();
    text(g, 'Model', me[0] + 15, me[1]);
  };
}

export default function Ahead() {
  const clock = createClock({ from: -0.5, to: 2, rate: 0.5, still: 1.02 });
  const say = (t) => (t < 0 ? 'Before the look' : t < 1 ? `${t.toFixed(1)} seconds after the look, the answer waits` : 'The shot: aiming at the old place misses, aiming ahead hits');
  // The target stops for the eye when the shot goes off, so one can see who was right.
  const held = (draw) => (g, w, h, t) => draw(g, w, h, t < 1 ? t : 1);
  return (
    <figure ref={clock.root}>
      <div class="m-pair">
        <div><h5>Aims where it is</h5><Drawing clock={clock} draw={held(side(was))} shape="108 / 116" label="Seen from above. The model aims at the place where the target is at the look. One second later the target has walked on, and the shot misses." /></div>
        <div><h5>Aims where it will be</h5><Drawing clock={clock} draw={held(side(will))} shape="108 / 116" label="Seen from above. The model aims at the place where the target will be one second after the look. The target walks into the line, and the shot hits." /></div>
      </div>
      <Bar clock={clock} name="why aim ahead" say={say} />
      <figcaption>Why the model must aim ahead, seen from above and to scale. The target is 10 meters away and walks 2.5 meters a second. Shown 2 times slower. The dashed box is where it was at the look.</figcaption>
    </figure>
  );
}
