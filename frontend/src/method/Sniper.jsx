import { createSignal, For, Show } from 'solid-js';
import { createClock, Drawing, PlayButton, Scrub } from './clock';
import { COLORS, cross, line, person, text } from './draw';

// One shot of the sniper test, with its real rules (src/sniper.blood): 100 meters away, the shot 1 second after the look,
// and a bullet at 120 meters a second.
const SPEED = 3.5, FAR = 100, FLIGHT = FAR / 120, LANDS = 1 + FLIGHT;
const at = (t) => SPEED * t; // Meters along the edge, from where the person is at the look
const GOAL = [at(LANDS), 1]; // The answer: the chest, at the landing
const SCOPE = [1.4, 2.1]; // Where the scope points before the shot
const FROM = -1.3, TO = 2.7, READY = 0.35;
const PARTS = [
  [FROM, 'A person runs past', 'Always the same way and at the same speed. The person never turns around.'],
  [0, 'The look', 'The model gets three pictures: 1 second ago, half a second ago, and now. The dashed shapes show where the person was.'],
  [READY, 'The answer waits', 'The model has picked the place where the person will be when the bullet lands. The shot must wait until 1 second is over.'],
  [1, 'Shot', 'The bullet needs time as well: 100 meters at 120 meters a second take 0.8 seconds. The person runs on.'],
  [LANDS, 'Landed: a hit', 'The person has run into the bullet. After the look they ran 6.4 meters.']
];
const ease = (x) => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };

function draw(g, w, h, t) {
  const s = w > 480 ? 36 : 25; // Pixels for one meter. A little closer than the scope, so that one can see the legs.
  const turn = ease((t - 0.88) / 0.12);
  const [cx, cy] = [0, 1].map((i) => SCOPE[i] + (GOAL[i] - SCOPE[i]) * turn);
  const X = (x) => w / 2 + (x - cx) * s, Y = (y) => h / 2 - (y - cy) * s;
  g.fillStyle = '#cdbfa6';
  g.fillRect(0, 0, w, h);
  for (let x = Math.floor((cx - w / 2 / s) / 4) * 4; X(x) < w; x += 4) line(g, [[X(x), 0], [X(x), h]], 'rgb(0 0 0 / 0.1)', 1);
  for (let y = -12; y < 14; y += 4) line(g, [[0, Y(y)], [w, Y(y)]], 'rgb(0 0 0 / 0.1)', 1);
  g.fillStyle = '#3a3f49';
  g.fillRect(0, Y(0), w, 0.6 * s);
  g.fillStyle = '#c9ecff';
  g.fillRect(0, Y(0), w, Math.max(3, 0.12 * s));

  const cam = { f: s, turn: ([x, y]) => [x, y, 1], flat: ([x, y]) => [X(x), Y(y)] };
  if (t >= 0) {
    for (const ago of [1, 0.5, 0]) {
      person(g, cam, [at(-ago), 0], '', { ghost: true });
      if (t < 1) text(g, ago ? `${ago} s` : 'now', X(at(-ago)), Y(0) + 0.6 * s + 14, { size: w > 480 ? 14 : 12, align: 'center', back: '#d7d9d7' });
    }
  }
  const down = ease((t - LANDS - 0.05) / 0.35);
  person(g, cam, [at(Math.min(t, LANDS)), 0], COLORS.orange, { side: 1, step: at(Math.min(t, LANDS)) * 2.6, down });
  if (t >= READY && t < 0.94) {
    const to = [X(GOAL[0]), Y(GOAL[1])];
    line(g, [[w / 2, h / 2], to], '#15181b', 2, [2, 5]);
    cross(g, ...to, '#6db4ff');
    text(g, 'Answer', to[0], to[1] - 34, { align: 'center', color: '#fff', back: '#15181b' });
  }
  if (t >= 1 && t < LANDS) {
    // The bullet leaves below the eye and gets to the crosshair, smaller and smaller.
    const k = (t - 1) / FLIGHT;
    const spot = (q) => [w / 2, h / 2 + h * 0.56 * (1 - q) ** 1.6];
    line(g, [spot(Math.max(0, k - 0.09)), spot(k)], '#ffb020', 3);
    g.beginPath();
    g.arc(...spot(k), 3 + 4 * (1 - k), 0, 7);
    g.fillStyle = '#ffe048';
    g.strokeStyle = '#15181b';
    g.lineWidth = 1.5;
    g.fill();
    g.stroke();
  }
  cross(g, w / 2, h / 2, '#fff', 1.25);
}

export default function Sniper() {
  const clock = createClock({ from: FROM, to: TO, rate: 0.35, still: 0.7 });
  const [part, setPart] = createSignal(0);
  const partAt = (t) => Math.max(0, PARTS.findLastIndex(([s]) => t >= s - 1e-6));
  let time;
  clock.each((t) => {
    setPart(partAt(t));
    const s = `${Math.max(0, Math.min(t, LANDS)).toFixed(1)} s`;
    if (time.textContent !== s) time.textContent = s;
  });
  const step = (n) => clock.seek(PARTS[(part() + n + PARTS.length) % PARTS.length][0]);
  const x = (t) => `${((t - FROM) / (TO - FROM)) * 100}%`;
  const Bit = (p) => <i class={p.kind} style={{ left: x(p.a), width: `${((p.b - p.a) / (TO - FROM)) * 100}%` }} />;
  return (
    <figure class="m-shot" ref={clock.root}>
      <div class="m-scene">
        <Drawing clock={clock} draw={draw} label="The view through the scope. A person runs to the right. The model aims at a place far ahead of the person. The shot goes off after 1 second, the bullet flies for 0.8 seconds, and the person runs into it." />
        <p class="m-order">Shoot <b style={{ color: COLORS.orange }}>the person</b></p>
        <p class="m-time" ref={time} aria-hidden="true" />
        <Show when={part() === PARTS.length - 1}><p class="m-stamp hit">Hit</p></Show>
      </div>
      <div class="m-deck">
        <div class="m-says">
          <For each={PARTS}>{([, name, what], i) => <p classList={{ on: part() === i() }}><b>{name}</b>{what}</p>}</For>
        </div>
        <Scrub clock={clock} name="one sniper shot" class="m-lane" say={(t) => `${Math.max(0, t).toFixed(1)} seconds: ${PARTS[partAt(t)][1]}`}>
          <span style={{ left: x(0) }}><b>0 s</b>Look</span>
          <span style={{ left: x(1) }}><b>1 s</b>Shot</span>
          <span style={{ left: x(LANDS) }}><b>1.8 s</b>Lands</span>
          <div class="m-bits">
            <Bit kind="think" a={0} b={READY} /><Bit kind="wait" a={READY} b={1} /><Bit kind="m-flies" a={1} b={LANDS} />
            <For each={[0, 1, LANDS]}>{(s) => <em style={{ left: x(s) }} />}</For>
          </div>
        </Scrub>
        <p class="m-key"><span><i class="think" />Model is answering</span><span><i class="wait" />Answer waits</span><span><i class="m-flies" />Bullet flies</span></p>
        <div class="m-tools">
          <PlayButton clock={clock} name="one sniper shot" />
          <button class="m-step" onClick={() => step(-1)} aria-label="Step back"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.500 5l-7 7 7 7" /></svg></button>
          <button class="m-step" onClick={() => step(1)} aria-label="Next step"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.500 5l7 7-7 7" /></svg></button>
        </div>
      </div>
      <figcaption>A shot at 100 meters, 3 times slower than real. The answer is only an example.</figcaption>
    </figure>
  );
}
