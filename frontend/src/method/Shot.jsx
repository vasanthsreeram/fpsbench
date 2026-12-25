import { createSignal, For, Show } from 'solid-js';
import { Choice, createClock, Drawing, PlayButton, Scrub } from './clock';
import { camera, COLORS, cross, line, range, text } from './draw';
import { at, chest, correction, firstTurn, hits, LOOK, rad } from './path';

const PATHS = [
  { color: 'orange', path: { way: 'walking', level: 1, reach: 6.75, speed: 2.6, start: (7.6 - 2.6 * LOOK) / 27 } },
  { color: 'green', path: { way: 'walking', level: 0, reach: 4.5, speed: 2.2, start: 0.72 } },
  { color: 'purple', path: { way: 'walking', level: 2, reach: 9, speed: 2.9, start: 0.55 } }
];
const target = PATHS[0].path;
// An example of two good answers. The first turn is a little short on purpose, as answers often are.
const goal = chest(at(target, LOOK + 1));
const first = firstTurn([goal[0] - 1.6, goal[1] + 1]);
const fix = correction(chest(at(target, LOOK + 2)), first);
const last = [first[0] + fix[0], first[1] + fix[1]];
const hit = hits(at(target, LOOK + 2), ...last);
const say = ([a, b]) => `${Math.abs(a)}° ${a < 0 ? 'left' : 'right'}, ${Math.abs(b)}° ${b < 0 ? 'down' : 'up'}`;

const FROM = -0.6, TO = 2.7, READY = 0.4, AGAIN = 1.5, LATE = 1.25;
const GOOD = [
  [FROM, 'A color is called', 'The model must hit orange. The targets are already moving, and they never stop.'],
  [0, 'First look', 'The model sees the range and starts to answer. The dashed shape stays where orange was at this moment.'],
  [READY, 'The answer waits', `The answer came after 0.4 seconds: ${say(first)}. It must wait, and orange walks on.`],
  [1, 'Turn and second look', 'At exactly 1 second the crosshair turns. The model looks again, now 2 times closer.'],
  [AGAIN, 'The correction waits', `The second answer: ${say(fix)}. It aims at the place where orange will be.`],
  [2, hit ? 'Shot: a hit' : 'Shot: a miss', 'At exactly 2 seconds the shot goes off. Orange has walked into the crosshair.']
];
const BAD = [
  GOOD[0],
  GOOD[1],
  [1, 'No answer yet', '1 second is over, and the model is still answering. The crosshair can\'t turn.'],
  [LATE, 'Too late: a miss', 'The answer came after 1.25 seconds. It no longer counts, and no shot is fired.']
];
const ease = (x) => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };

export default function Shot() {
  const clock = createClock({ from: FROM, to: TO, rate: 0.2, still: 0.8 });
  const [late, setLate] = createSignal(false);
  const [part, setPart] = createSignal(0);
  const parts = () => (late() ? BAD : GOOD);
  const partAt = (t) => parts().findLastIndex(([s]) => t >= s - 1e-6);
  let time;
  clock.each((t) => {
    setPart(Math.max(0, partAt(t)));
    const s = `${Math.max(0, t).toFixed(1)} s`;
    if (time.textContent !== s) time.textContent = s;
  });
  const pick = (id) => { setLate(id === 'late'); setPart(Math.max(0, partAt(clock.now()))); clock.paint(); };
  const step = (n) => clock.seek(parts()[(part() + n + parts().length) % parts().length][0]);

  function draw(g, w, h, t) {
    const good = !late();
    // The hand moves in the last tenth of a second before each move counts. Then the sight comes up.
    const a = good ? ease((t - 0.9) / 0.1) : 0;
    const b = good ? ease((t - 1.9) / 0.1) : 0;
    const zoom = good ? 1 + ease((t - 1) / 0.12) : 1;
    const f = (w / 2 / Math.tan(rad(w < 480 ? 27 : 33))) * zoom;
    const cam = camera(first[0] * a + fix[0] * b, first[1] * a + fix[1] * b, f, w / 2, h * 0.56);
    const shot = good && t >= 2;
    const targets = PATHS.map((p, i) => ({ ...p, t: LOOK + (shot && !i ? 2 : t), down: shot && !i && hit ? ease((t - 2.05) / 0.35) : 0 }));
    const ghosts = [];
    if (t >= 0 && (t < 1 || !good)) ghosts.push({ level: 1, at: at(target, LOOK) });
    if (good && t >= 1 && t < 2) ghosts.push({ level: 1, at: at(target, LOOK + 1) });
    range(g, w, h, cam, targets, ghosts);

    const mid = [w / 2, h * 0.56];
    const waiting = good && (t >= READY && t < 0.9 ? first : t >= AGAIN && t < 1.9 ? last : null);
    if (waiting) {
      const to = cam.aim(...waiting);
      line(g, [mid, to], '#fff', 2, [2, 5]);
      g.beginPath();
      g.arc(...to, 17, 0, 7);
      g.strokeStyle = '#fff';
      g.lineWidth = 3;
      g.stroke();
      cross(g, ...to, '#6db4ff');
      text(g, 'Answer', to[0], to[1] + (to[1] > h * 0.7 ? -32 : 34), { align: 'center', color: '#fff', back: '#15181b' });
    }
    if (shot && t < 2.14) line(g, [[w * 0.62, h], mid], '#ffe048', 4);
    cross(g, ...mid, '#fff', 1.25);
    // A look: the edge of the picture lights up for a moment.
    for (const s of good ? [0, 1] : [0]) {
      if (t < s || t > s + 0.16) continue;
      g.strokeStyle = `rgb(255 255 255 / ${1 - Math.max(0, t - s - 0.06) * 10})`;
      g.lineWidth = 14;
      g.strokeRect(0, 0, w, h);
    }
  }
  const x = (t) => `${((t - FROM) / (TO - FROM)) * 100}%`;
  const Bit = (p) => <i class={p.kind} style={{ left: x(p.a), width: `${((p.b - p.a) / (TO - FROM)) * 100}%` }} />;

  return (
    <figure class="m-shot" ref={clock.root}>
      <div class="m-scene">
        <Drawing clock={clock} draw={draw} label={`The range as the player sees it. Orange walks to the right. ${say(first)} is the first turn at 1 second, ${say(fix)} is the correction at 2 seconds, and the shot hits.`} />
        <p class="m-order">Shoot <b style={{ color: COLORS.orange }}>orange</b></p>
        <p class="m-time" ref={time} aria-hidden="true" />
        <Show when={part() === parts().length - 1}><p class="m-stamp" classList={{ hit: !late() && hit }}>{late() ? 'Late' : hit ? 'Hit' : 'Miss'}</p></Show>
      </div>
      <div class="m-deck">
        <div class="m-says">
          <For each={parts()}>{([, name, what], i) => <p classList={{ on: part() === i() }}><b>{name}</b>{what}</p>}</For>
        </div>
        <Scrub clock={clock} name="one shot" class="m-lane" say={(t) => `${Math.max(0, t).toFixed(1)} seconds: ${parts()[Math.max(0, partAt(t))][1]}`}>
          <span style={{ left: x(0) }}><b>0 s</b>First look</span>
          <span style={{ left: x(1) }}><b>1 s</b>{late() ? 'Turn' : 'Second look'}</span>
          <span style={{ left: x(2) }}><b>2 s</b>Shot</span>
          <div class="m-bits">
            <Show when={!late()} fallback={<Bit kind="late" a={0} b={LATE} />}>
              <Bit kind="think" a={0} b={READY} /><Bit kind="wait" a={READY} b={1} /><Bit kind="think" a={1} b={AGAIN} /><Bit kind="wait" a={AGAIN} b={2} />
            </Show>
            <For each={[0, 1, 2]}>{(s) => <em style={{ left: x(s) }} />}</For>
          </div>
        </Scrub>
        <p class="m-key"><span><i class={late() ? 'late' : 'think'} />Model is answering</span><Show when={!late()}><span><i class="wait" />Answer waits</span></Show></p>
        <div class="m-tools">
          <PlayButton clock={clock} name="one shot" />
          <button class="m-step" onClick={() => step(-1)} aria-label="Step back"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.500 5l-7 7 7 7" /></svg></button>
          <button class="m-step" onClick={() => step(1)} aria-label="Next step"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.500 5l7 7-7 7" /></svg></button>
          <Choice label="Which answer" value={late() ? 'late' : 'good'} pick={pick} options={[['good', 'In time'], ['late', 'Too late']]} />
        </div>
      </div>
      <figcaption>A shot with 1 second for each answer, 5 times slower than real. The answers are only an example.</figcaption>
    </figure>
  );
}
