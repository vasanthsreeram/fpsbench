// Below the range: how the round was played, and for the shot on screen what the model got, what it answered and how
// that turned out. Each part appears at its moment. The places are kept free, so nothing jumps.
import { createEffect, createMemo, createSignal, onCleanup, For, Show } from 'solid-js';
import { mark } from './marks';
import './info.css';

const NAMES = ['Orange', 'Green', 'Purple'];
const AGO = ['1 s ago', '0.75 s', '0.5 s', '0.25 s', 'now'];
const ROBOT = [
  'It gets no text. It knows the whole path of the target and picks the answer closest to where the target will be.',
  'It gets no text. It works out the speed from the last two places, a quarter second apart, and aims ahead.',
  'It gets no text. It picks the answer closest to where the target is now, so it is always behind a moving one.'
];
const SNIPER_ROBOT = [
  'It gets no text. It knows the whole path and picks the answer closest to where the person will be when the bullet lands.',
  'It gets no text, only the places that a model gets. It works out the speed and adds the second of waiting and the flight of the bullet.',
  'It gets no text. It sees all but the speed, always takes 3.5 meters a second, and does the rest right.',
  'It gets no text. It works out the speed and aims one second ahead. It forgets that the bullet needs time.',
  'It gets no text. It picks the answer closest to where the person is now, so it is always behind.',
  'It gets no text. It never turns.'
];
/** -1.62 as "1.6 m behind": the person had run on. */
export const metersOff = (m) => Math.abs(m) < 0.05 ? 'right on' : `${Math.abs(m).toFixed(1)} m ${m < 0 ? 'behind' : 'ahead'}`;
const secs = (ms) => `${+(ms / 1000).toFixed(2)} s`;
const below0 = (x) => x < 0 || Object.is(x, -0);
const side = (x, digits = 1) => `${below0(x) ? '←' : '→'}${Math.abs(x).toFixed(digits)}`;
const rise = (x, digits = 1) => `${below0(x) ? '↓' : '↑'}${Math.abs(x).toFixed(digits)}`;
/** [-12, 3] as "12° left, 3° up" */
const turnText = ([x, y]) => {
  const n = (v) => `${+Math.abs(v).toFixed(1)}°`;
  return `${+x.toFixed(1) ? `${n(x)} ${x < 0 ? 'left' : 'right'}` : 'no turn'}, ${+y.toFixed(1) ? `${n(y)} ${y < 0 ? 'down' : 'up'}` : 'same height'}`;
};
const cellText = ([c, r]) => `column ${c}, row ${r}`;
const when = (ago) => (ago ? `${ago} s ago` : 'now');

/** The settings of a round, from its result: that is there for every round, however old its replay is. */
export function settingsOf(kind, result, input, robot) {
  const pictures = kind === 'range' ? 2 : result.still ? 1 : 3;
  const seen = `${pictures} picture${pictures > 1 ? 's' : ''}`;
  const gets = robot ? 'No text, it is a robot' : input.startsWith('both') ? `Numbers and ${seen}` : input.startsWith('picture') ? seen : 'Numbers';
  return [
    ['Test', { aim: 'Moving targets', still: 'Targets stand still', sniper: 'One person, one shot', range: 'Easy, one turn a shot' }[kind]],
    ['Time', kind === 'range' ? 'As long as it takes' : kind === 'still' ? 'No delay' : `${secs(result.react_ms ?? 1000)}, later is a miss`],
    ['Sees', kind === 'range' && !robot && !input.startsWith('picture') ? `${gets}, with speed` : gets],
    ['Answers in', input?.includes('coordinates') ? 'Coordinates' : 'Angles'],
    ['Shots', result.calls],
    ['Seed', result.seed]
  ];
}

function Table(props) {
  return (
    <table>
      <thead><tr><th>{props.lone ? '' : 'Target'}</th><th>Far</th><For each={AGO}>{(a) => <th>{a}</th>}</For><Show when={props.look.targets[0].ends}><th>turns at</th></Show></tr></thead>
      <tbody>
        <For each={props.look.targets}>
          {(t, i) => (
            <tr classList={{ mine: i() === props.target }}>
              <th scope="row"><i style={{ background: props.colors[i()] }} />{props.lone ? 'Person' : NAMES[i()]}</th>
              <td>{t.far} m</td>
              <For each={t.seen}>{([x, y]) => <td>{side(x, props.lone ? 2 : 1)}<br />{rise(y, props.lone ? 2 : 1)}</td>}</For>
              <Show when={t.ends}><td>{side(t.ends[0])}<br />{side(t.ends[1])}</td></Show>
            </tr>
          )}
        </For>
      </tbody>
    </table>
  );
}

function Answer(props) {
  const l = () => props.look;
  const limit = () => props.asked.react_ms; // null when every move happens as soon as the answer is there
  const took = () => {
    const ms = l().took_ms;
    if (ms === undefined) return limit() === null ? 'None, it answers at once' : `Acts after ${secs(limit())}`;
    if (!l().picked) return props.asked.kind === 'sniper' ? 'No shot was fired' : 'The turn was not made';
    if (l().acts_ms === null) return `Took ${secs(ms)}: too late, the limit is ${secs(limit())}`;
    return limit() === null ? `Took ${secs(ms)}` : `Took ${secs(ms)}, waited until ${secs(limit())}`;
  };
  const cells = () => props.asked.answer === 'coordinates';
  return (
    <dl class="answer">
      <div><dt>Answer</dt><dd><b>{!l().picked ? 'no usable answer' : cells() ? cellText(l().picked.map((x) => x.split('_')[1])) : turnText(l().move)}</b><Show when={cells() && l().picked}><small>{turnText(l().move)}</small></Show></dd></div>
      <div><dt>Needed</dt><dd><b>{cells() ? (l().need_cell ? cellText(l().need_cell) : 'not on the picture') : turnText(l().need)}</b><Show when={cells()}><small>{turnText(l().need)}</small></Show></dd></div>
      <div><dt>Time</dt><dd>{took()}</dd></div>
    </dl>
  );
}

/** What happened after the answer, from above: where the person was at the look and at the shot, and where the bullet landed. */
function Landing(props) {
  const c = () => props.shot;
  const ran = () => { const at = (c().shot - c().look) * c().speed; return [0, at, at + c().flight * c().speed]; };
  const fired = () => c().ahead_m !== null;
  const place = () => {
    const [, shot, land] = ran();
    const all = fired() ? [0, land, land + c().ahead_m] : [0, land];
    const [lo, hi] = [Math.min(...all) - 1.2, Math.max(...all) + 1.2];
    const at = (x) => `${((c().runs === 'left' ? hi - x : x - lo) / (hi - lo)) * 100}%`;
    return { look: at(0), shot: at(shot), land: at(land), aim: fired() ? at(land + c().ahead_m) : null, tight: (land - shot) / (hi - lo) < 0.13 };
  };
  const far = (m) => `${m.toFixed(1)} m`;
  return (
    <>
      <div class="flight-lane" aria-hidden="true">
        <i class="flight-was" style={{ left: place().look }} /><small style={{ left: place().look }}>look</small>
        <i class="flight-was" style={{ left: place().shot }} classList={{ hide: !props.fired }} /><small style={{ left: place().shot }} classList={{ hide: !props.fired || place().tight }}>shot</small>
        <i class="flight-now" style={{ left: place().land }} classList={{ hide: !props.landed }} /><small style={{ left: place().land }} classList={{ hide: !props.landed }}>person</small>
        <Show when={place().aim}><b style={{ left: place().aim }} classList={{ hide: !props.landed }} /><small class="flight-top" style={{ left: place().aim }} classList={{ hide: !props.landed }}>bullet</small></Show>
      </div>
      <dl class="answer flight-list">
        <div classList={{ hide: !props.fired }}><dt>Shot</dt><dd>{fired() ? `${secs((c().shot - c().look) * 1000)} after the look. The person had run ${far(ran()[1])}` : c().late ? 'The answer came too late, so none was fired' : 'No usable answer, so none was fired'}</dd></div>
        <Show when={fired()}>
          <div classList={{ hide: !props.landed }}><dt>Flight</dt><dd>{`${c().flight.toFixed(2)} s for ${c().distance} m. The person ran ${far(ran()[2] - ran()[1])} more`}</dd></div>
          <div classList={{ hide: !props.landed }}><dt>Landed</dt><dd><b>{metersOff(c().ahead_m)}</b><small>{`${Math.abs(c().up_m).toFixed(1)} m ${c().up_m < 0 ? 'low' : 'high'}, ${c().error_deg.toFixed(1)}° off`}</small></dd></div>
        </Show>
      </dl>
    </>
  );
}

export default function Info(props) {
  let box, asking = 0, goOn = false;
  const [open, setOpen] = createSignal(null); // Which look is shown word for word
  const [drawn, setDrawn] = createSignal([]); // The pictures of this shot, by look: canvases, or null if it can't be done
  const shot = createMemo(() => props.calls?.[props.at] || null);
  const asked = () => props.asked;
  const robot = () => asked()?.robot;
  const look = (k) => shot().looks[k];
  const looks = () => (shot()?.looks && asked() ? shot() : null);
  const target = () => shot().target_id - 1;

  /* The moments: each part shows once the game has got there. */
  const answerAt = (k) => (k ? shot().turned : shot().look) + Math.min(look(k)?.took_ms ?? look(k)?.acts_ms ?? 0, look(k)?.acts_ms ?? 3900) / 1000;
  const lone = () => asked()?.kind === 'sniper'; // One look, and then the flight of the bullet in place of the second one
  const secondAt = () => (lone() ? shot().shot : look(1) || asked().react_ms === null ? shot().turned : shot().look + asked().react_ms / 1000);
  const reached = createMemo(() => {
    if (!looks()) return {};
    const t = props.time + 0.001;
    return {
      first: t >= shot().look, answer0: t >= answerAt(0),
      second: t >= secondAt(), answer1: !!look(1) && t >= answerAt(1),
      done: t >= shot().lands
    };
  }, null, { equals: (a, b) => a && b && ['first', 'answer0', 'second', 'answer1', 'done'].every((k) => a[k] === b[k]) });
  const now = () => (reached().done ? 2 : reached().second ? 1 : 0);

  const end = () => {
    const c = shot();
    if (c.late) return ['Too late', 'No shot was fired'];
    if (c.error) return ['Miss', 'No usable answer'];
    if (lone()) return [c.hit ? 'Hit' : 'Miss', `${c.error_deg.toFixed(1)}° off, ${metersOff(c.ahead_m)}`];
    if (c.hit) return ['Hit', `${c.error_deg.toFixed(1)}° from the middle`];
    if (c.hit_id) return ['Wrong target', `It hit ${NAMES[c.hit_id - 1].toLowerCase()}, not ${NAMES[target()].toLowerCase()}`];
    return ['Miss', `${c.error_deg.toFixed(1)}° off`];
  };

  // Draws the pictures again, one a frame, so the game keeps running.
  createEffect(() => {
    const c = looks();
    const mine = ++asking;
    setDrawn([]);
    if (!c?.looks[0].spots) return;
    const todo = c.looks.flatMap((l, k) => l.spots.map((spots, n) => ({ l, k, n, spots })));
    const out = c.looks.map(() => []);
    const next = () => {
      if (mine !== asking) return;
      const job = todo.shift();
      if (!job) return;
      try {
        const canvas = props.engine().picture({ yaw: job.l.view[0], pitch: job.l.view[1], zoom: job.l.zoom, spots: job.spots, time: c.look });
        mark(canvas.getContext('2d'), { zoom: job.l.zoom, cells: asked().answer === 'coordinates', ago: asked().pictures.length > 1 ? asked().pictures[job.n] : undefined });
        out[job.k].push(canvas);
        setDrawn(out.map((x) => [...x]));
      } catch {
        return setDrawn(c.looks.map(() => null)); // Then the words say what was on them.
      }
      requestAnimationFrame(next);
    };
    requestAnimationFrame(next);
  });
  onCleanup(() => asking++);

  /** A copy, because a canvas can only be in one place. */
  const Picture = (p) => {
    const paint = (el) => createEffect(() => {
      const g = el.getContext('2d');
      if (p.from) g.drawImage(p.from, 0, 0);
      else g.clearRect(0, 0, 768, 432); // Never the picture of another shot
    });
    return <canvas width="768" height="432" ref={paint} role="img" aria-label={p.label} />;
  };
  const about = (k) => `${look(k).zoom === 1 ? '' : `${look(k).zoom} times closer, `}${asked().pictures.map(when).join(', ')}`;
  const Pictures = (p) => (
    <Show when={drawn()[p.k] !== null} fallback={<p class="words">{asked().pictures.length} of 768 by 432 points: {about(p.k)}. They can't be drawn again on this device.</p>}>
      <div class="pictures" classList={{ one: asked().pictures.length === 1 }}>
        <For each={asked().pictures}>{(ago, n) => <Picture from={drawn()[p.k]?.[n()]} label={`What the model saw, ${when(ago)}, drawn again`} />}</For>
      </div>
      <Show when={!p.big}><p class="words">Drawn again, the originals were not saved.</p></Show>
    </Show>
  );

  function read(k) {
    goOn = props.playing;
    if (goOn) props.toggle();
    setOpen(k);
    box.showModal();
    box.scrollTop = 0;
  }
  function closed() {
    setOpen(null);
    if (goOn && !props.playing) props.toggle();
  }
  const stop = (t) => {
    if (props.playing) props.toggle();
    props.jump(t);
  };

  const Look = (p) => (
    <section classList={{ on: now() === p.k, last: now() === 2 && p.k === 1 }}>
      <h4><button onClick={() => stop(p.k ? secondAt() : shot().look)} aria-current={now() === p.k ? 'step' : undefined} title="Stop at this moment">{p.name}</button><small>{look(p.k)?.targets ? 'degrees from the crosshair' : look(p.k)?.spots && (p.k || lone()) ? `${look(p.k).zoom} times closer` : ''}</small>
        <Show when={look(p.k)?.text}><button class="exact" classList={{ hide: !p.seen }} onClick={() => read(p.k)}>Exact text</button></Show>
      </h4>
      <Show when={look(p.k)} fallback={<p class="words" classList={{ hide: !p.seen }}>There was no second look: the first answer {look(0).picked ? 'came too late' : 'could not be used'}.</p>}>
        <div class="got" classList={{ hide: !p.seen }}>
          <Show when={robot() !== undefined}><p class="words">{(lone() ? SNIPER_ROBOT : ROBOT)[robot()]}</p></Show>
          <Show when={look(p.k).targets}><Table lone={lone()} look={look(p.k)} target={target()} colors={props.colors} /></Show>
          <Show when={look(p.k).spots && !look(p.k).targets}><Pictures k={p.k} /></Show>
        </div>
        <div classList={{ hide: !p.answered }}><Answer look={look(p.k)} asked={asked()} /></div>
      </Show>
    </section>
  );

  return (
    <div class="info" classList={{ plain: !looks() }}>
      <Show when={looks()}>
        <div class="looks">
          <Look k={0} name={lone() ? 'The look' : 'First look'} seen={reached().first} answered={reached().answer0} />
          <Show when={lone()} fallback={<Look k={1} name="Second look" seen={reached().second} answered={reached().answer1} />}>
            <section classList={{ on: now() === 1, last: now() === 2 }}>
              <h4><button onClick={() => stop(shot().shot)} aria-current={now() === 1 ? 'step' : undefined} title="Stop at this moment">The shot</button><small>seen from above</small></h4>
              <Landing shot={shot()} fired={reached().second} landed={reached().done} />
            </section>
          </Show>
        </div>
      </Show>
      <div class="side">
        <Show when={looks()}>
          <section class="end" classList={{ on: now() === 2 }}>
            <h4><button onClick={() => stop(shot().lands)} aria-current={now() === 2 ? 'step' : undefined} title="Stop at this moment">Shot {props.at + 1} of {props.calls.length}</button></h4>
            <p classList={{ hide: !reached().done }}><b>{end()[0]}</b> {end()[1]}</p>
          </section>
        </Show>
        <dl class="settings" aria-label="Settings of this round"><For each={props.settings}>{([k, v]) => <div><dt>{k}</dt><dd>{v}</dd></div>}</For></dl>
      </div>

      <dialog ref={box} onClose={closed} onClick={(e) => e.target === box && box.close()} aria-labelledby="exact-title">
        <Show when={open() !== null && look(open())}>
          <div class="paper">
            <header><h2 id="exact-title">{open() ? 'Second look' : lone() ? 'The look' : 'First look'}, shot {props.at + 1}</h2><button onClick={() => box.close()}>Close</button></header>
            <p class="note">Word for word what {props.name} was sent{look(open()).spots ? ', together with the pictures below' : ''}.</p>
            <blockquote>{look(open()).text}</blockquote>
            <For each={look(open()).asks}>
              {(ask, i) => {
                const list = () => asked().lists[open()][i()];
                return (
                  <>
                    <h3>Question {i() + 1}</h3>
                    <blockquote>{ask}</blockquote>
                    <details><summary>The {Object.keys(list()).length} answers it can pick from</summary><ul><For each={Object.entries(list())}>{([k, v]) => <li><code>{k}</code> {v}</li>}</For></ul></details>
                    <p>It picked <code>{look(open()).picked?.[i()] ?? 'nothing usable'}</code></p>
                  </>
                );
              }}
            </For>
            <Show when={look(open()).spots}>
              <h3>{asked().pictures.length > 1 ? `The ${asked().pictures.length} pictures` : 'The picture'}, drawn again</h3>
              <p class="note">The originals were not saved. These are drawn now by the same 3D engine, from the same places and with the same marks. Small details can differ.</p>
              <Pictures k={open()} big />
            </Show>
          </div>
        </Show>
      </dialog>
    </div>
  );
}
