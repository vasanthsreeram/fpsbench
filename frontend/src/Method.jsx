import { createMemo, createSignal, onCleanup, For, Show } from 'solid-js';
import './method.css';

export const SECTIONS = [
  ['question', 'What is tested'],
  ['shot', 'One shot, step by step'],
  ['input', 'What the model gets and answers'],
  ['movements', 'How the targets move'],
  ['robots', 'Robots to compare with'],
  ['numbers', 'How to read the numbers'],
  ['limits', 'What this can\'t tell you'],
  ['code', 'The code']
];

const MOVES = [
  ['Walking', 'There and back at one speed.', '2 to 3'],
  ['Running', 'There and back at one speed.', '5.5 to 7'],
  ['Surging', 'There and back, but it speeds up and slows down.', 'up to 6 to 8'],
  ['Curving', 'Around a flat loop, so it also comes closer and goes away again.', 'up to 4 to 6'],
  ['Sniper', 'There and back at one speed, far away. The bullet needs time to arrive.', '4 to 6.5']
];
const ROBOTS = [
  ['Knows the path', 'It knows exactly where every target will be. It picks from the same angles as the models, so it shows how well those angles let anyone shoot.'],
  ['Works out the speed', 'It uses the last two positions and the places where the target turns around. A model that gets numbers has these too. It expects the target to keep one speed.'],
  ['Aims where the target is', 'It aims well, but at the place where the target is during the look. It never aims ahead.']
];
const percent = (x) => (x === undefined ? '…' : `${Math.round(x)}%`);

/** The two looks of a shot on a line of time. Drawn for its real width, so the words stay readable on a phone. */
function Timeline(props) {
  const w = () => (props.narrow ? 350 : 680);
  const x = (s) => 8 + (s * (w() - 16)) / 2.35;
  const Row = (p) => (
    <>
      <text x={x(0) + 8} y={p.y - 9} class="strong">{p.name}</text>
      <rect x={x(0)} y={p.y} width={x(p.first) - x(0)} height="26" class={p.first > 1 ? 'late' : 'think'} />
      <Show when={p.first < 1}>
        <rect x={x(p.first)} y={p.y} width={x(1) - x(p.first)} height="26" class="wait" />
        <rect x={x(1)} y={p.y} width={x(p.second) - x(1)} height="26" class="think" />
        <rect x={x(p.second)} y={p.y} width={x(2) - x(p.second)} height="26" class="wait" />
      </Show>
    </>
  );
  return (
    <svg viewBox={`0 0 ${w()} 226`} role="img" aria-label="Timeline of a shot in the moving test. First look at 0 seconds. The turn and the second look at 1 second. The shot at 2 seconds. An early answer waits, a late one is a miss.">
      <text x={x(0)} y="16" class="strong">0 s</text>
      <text x={x(0)} y="34">First look</text>
      <text x={x(1)} y="16" class="strong" text-anchor="middle">1 s</text>
      <text x={x(1)} y="34" text-anchor="middle">{props.narrow ? 'Second look' : 'Turn, then second look'}</text>
      <text x={x(2)} y="16" class="strong" text-anchor="middle">2 s</text>
      <text x={x(2)} y="34" text-anchor="middle">Shot</text>
      <Row y={82} name="In time" first={0.4} second={1.5} />
      <Row y={146} name="Too late" first={1.25} />
      <text x={x(1.25) + 10} y="164">Miss</text>
      <For each={[0, 1, 2]}>{(s) => <line x1={x(s)} x2={x(s)} y1="44" y2="182" class="tick" />}</For>
      <rect x={x(0)} y="202" width="14" height="14" class="think" />
      <text x={x(0) + 21} y="214">Model is answering</text>
      <rect x={x(0) + 164} y="202" width="14" height="14" class="wait" />
      <text x={x(0) + 185} y="214">Answer waits</text>
    </svg>
  );
}

/** From above: the target walks on while the answer waits. */
function Ahead(props) {
  const w = () => (props.narrow ? 350 : 680);
  const me = () => [w() / 2, 236];
  const was = () => w() * 0.2;
  const will = () => w() * 0.74;
  return (
    <svg viewBox={`0 0 ${w()} 262`} role="img" aria-label="Seen from above. The target moves to the right while the answer waits. A shot at the place where it was misses. A shot at the place where it will be hits.">
      <line x1="8" x2={w() - 8} y1="74" y2="74" class="lane" />
      <line x1={was() + 22} x2={will() - 26} y1="74" y2="74" class="move" />
      <path d={`M${will() - 30} 66l12 8l-12 8z`} class="ink" />
      <line x1={me()[0]} y1={me()[1]} x2={was()} y2="74" class="miss" />
      <line x1={me()[0]} y1={me()[1]} x2={will()} y2="74" class="aim" />
      <circle cx={was()} cy="74" r="14" class="ghost" />
      <circle cx={will()} cy="74" r="14" class="there" />
      <circle cx={me()[0]} cy={me()[1]} r="10" class="ink" />
      <text x={was()} y="24" text-anchor="middle" class="strong">At the look</text>
      <text x={was()} y="43" text-anchor="middle">Shot here misses</text>
      <text x={will()} y="24" text-anchor="middle" class="strong">When it counts</text>
      <text x={will()} y="43" text-anchor="middle">Shot here hits</text>
      <text x={me()[0] + 20} y={me()[1] + 5}>Model</text>
    </svg>
  );
}

export default function Method(props) {
  const phone = matchMedia('(max-width: 600px)');
  const [narrow, setNarrow] = createSignal(phone.matches);
  const turn = () => setNarrow(phone.matches);
  phone.addEventListener('change', turn);
  onCleanup(() => phone.removeEventListener('change', turn));

  // The robots play every round again, so any round with the same rules has their scores.
  const players = (kind, ms) => props.board?.[kind]?.find((r) => !ms || r.result.react_ms === ms)?.result.players;
  const second = createMemo(() => players('aim', 1000));
  const tests = createMemo(() =>
    [['Moving, 1 s', second()], ['Moving, half a second', players('aim', 500)], ['Still', players('still')]].filter(([, p], i) => p || !i)
  );
  const steady = () => second()?.[1];

  return (
    <article class="method">
      <div class="page">
        <h2 class="title">How it works</h2>
        <p class="lead">fpsbench tests how well a decision model can aim. It puts the model on a shooting range, calls a color, and counts the hits.</p>

        <section id="question">
          <h3>What is tested</h3>
          <p>A decision model does not write text. It gets a situation, a question and a list of answers, and it picks from the list.</p>
          <p>Here the situation is a range with three targets: orange, green and purple. One color is called, and the model must hit that target. The question is how far to turn. The list is long: the first turn alone has 71 choices for left and right, and 31 for up and down.</p>
          <p>So the model has to find the right target, read where it is, and pick the right angle. If the target moves, it also has to work out where the target will be.</p>
        </section>

        <section id="shot">
          <h3>One shot, step by step</h3>
          <ol class="steps">
            <li><b>First look.</b> The model is shown the targets and is told which color to hit.</li>
            <li><b>First turn.</b> It picks a turn in whole degrees, to get close to the target.</li>
            <li><b>Second look.</b> It looks again from its new direction. Pictures are now 2 times closer, or 4 times through the scope when the targets are far away.</li>
            <li><b>Correction.</b> It picks a second turn, with finer steps close to the crosshair.</li>
            <li><b>Shot.</b> The shot goes exactly where the crosshair points. There is no aim help.</li>
          </ol>

          <h4>The moving test</h4>
          <p>Every answer takes effect a fixed time after its look: 1 second. If the answer is ready earlier, it waits. If it comes later, the shot is a miss. There is also a version with half a second.</p>
          <figure>
            <Timeline narrow={narrow()} />
            <figcaption>A shot with 1 second for each answer. The lengths of the bars are only an example.</figcaption>
          </figure>
          <p>The targets keep moving during that time. The model is told how long it is, so it can aim at the place where the target will be.</p>
          <figure>
            <Ahead narrow={narrow()} />
            <figcaption>Why the model must aim ahead, seen from above. Not to scale.</figcaption>
          </figure>

          <h4>The still test</h4>
          <p>The two looks and the two turns are the same, but nothing moves. There is no need to aim ahead, and no answer is too late. This shows how well a model aims when time does not matter.</p>
        </section>

        <section id="input">
          <h3>What the model gets and answers</h3>
          <p>In each round the model gets numbers only or pictures only. The list of runs under a model says which: text means numbers.</p>
          <dl>
            <dt>Numbers only</dt>
            <dd>For each target: how far away it is, and its angles from the crosshair now and 0.25, 0.5, 0.75 and 1 second ago. If the targets move, also the angles where each one turns around. The speed is never given.</dd>
            <dt>Pictures only</dt>
            <dd>In the moving test, three pictures: 0.5 seconds ago, 0.25 seconds ago, and now. The time is written on each one. In the still test, one picture. Marks along the crosshair count the degrees.</dd>
          </dl>
          <p>The model answers with two choices, one for left and right and one for up and down:</p>
          <dl>
            <dt>First turn</dt>
            <dd>Up to 35 degrees left or right, 10 down and 20 up, in whole degrees.</dd>
            <dt>Correction</dt>
            <dd>Up to 35 degrees left or right, and 12 up or down. The steps are 0.2 degrees near the crosshair, then 0.5, then 1.</dd>
            <dt>Column and row</dt>
            <dd>A new variant of the still test with pictures. The picture has a grid of 96 columns and 54 rows, with the numbers along its edges. The model names the column and the row of the target, and the crosshair turns to the middle of that cell. No angles are needed.</dd>
          </dl>
        </section>

        <section id="movements">
          <h3>How the targets move</h3>
          <p>A moving round has 50 shots, 10 for each of these five movements.</p>
          <table>
            <thead><tr><th>Movement</th><th>What the target does</th><th class="num">Meters a second</th></tr></thead>
            <tbody><For each={MOVES}>{([name, what, speed]) => <tr><th>{name}</th><td>{what}</td><td class="num">{speed}</td></tr>}</For></tbody>
          </table>
          <p>In every shot the three targets are at three different distances: 10, 15 and 20 meters. For sniper shots they are at 34, 46 and 58 meters. The sniper bullet flies at 120 meters a second, and the model is told so. All other shots arrive at once.</p>
          <p>Every path repeats. Nothing is random once the targets are up, so it is always possible to predict where they go.</p>
          <p>A still round also has 50 shots: 25 at the near distances, and 25 at the far ones through the scope.</p>
        </section>

        <section id="robots">
          <h3>Robots to compare with</h3>
          <p>Three simple programs shoot at the same targets. They follow the same rules as the models, and always act in time. Their scores help to judge the scores of the models.</p>
          <table class="robots">
            <thead><tr><th>Robot</th><For each={tests()}>{([name]) => <th class="num">{name}</th>}</For></tr></thead>
            <tbody>
              <For each={ROBOTS}>{([name, what], i) => <tr><th>{name}<small>{what}</small></th><For each={tests()}>{([, p]) => <td class="num big">{percent(p?.[i()]?.hits)}</td>}</For></tr>}</For>
            </tbody>
          </table>
          <Show when={steady()}>
            <p>With 1 second to wait, the robot that works out the speed hits {percent(steady().walking)} of the walking targets, {percent(steady().running)} of the running ones, {percent(steady().surging)} of the surging ones, {percent(steady().curving)} of the curving ones and {percent(steady().sniper)} of the sniper shots. Surging and curving targets do not keep one speed.</p>
          </Show>
        </section>

        <section id="numbers">
          <h3>How to read the numbers</h3>
          <dl>
            <dt>Hits</dt>
            <dd>The share of all shots that hit the called target. This is the score. A late answer and a hit on another color both count as a miss.</dd>
            <dt>First turn off</dt>
            <dd>How far the crosshair was from the target's chest when the first turn took effect, in degrees. This is the middle value: half of the shots were closer and half were further off.</dd>
            <dt>Shot off</dt>
            <dd>The same for the shot itself. Late shots are left out, because they were never fired.</dd>
            <dt>Each answer</dt>
            <dd>The middle value of the time for one answer. There are two answers in a shot. For cloud models it normally includes the way there and back over the network.</dd>
          </dl>
          <h4>How much 50 shots can tell</h4>
          <p>One shot is 2 points. A gap of a few points between two models means little. By chance alone, a model that hits 50% here could really be anywhere from about 37% to 63%. A big gap says something, a small one does not.</p>
        </section>

        <section id="limits">
          <h3>What this can't tell you</h3>
          <ul class="points">
            <li><b>The sample is small.</b> All models get the same 50 shots, made from one seed. Another seed would give other shots and somewhat other scores.</li>
            <li><b>The network counts.</b> In the moving test, a slow connection can make a good answer late. A cloud model's time is not the speed of the model alone. If a service reports its own time, that time is used instead, so times are not always measured the same way.</li>
            <li><b>The wording matters.</b> In one round, a model often picked a turn of 1.0 degree and no change in height. It looks as if it copied "1.00 second" from the question. The question now says "one second".</li>
            <li><b>The angles are coarse.</b> The first turn is in whole degrees. Even the finest step of the correction is 0.2 degrees. In the grid, one cell in the middle of the first picture is a bit more than 1 degree wide.</li>
            <li><b>Some answers fail.</b> If there is no usable answer, the model is asked again, up to three times in all. After that the shot is a miss. If more than 1 in 10 shots fail this way, the round gets no score.</li>
            <li><b>Some picture rounds were withdrawn.</b> In an earlier version the second look was not zoomed in, but the marks on the picture said that it was. Those rounds are not on this site.</li>
            <li><b>The Easy tab is an older test.</b> It has 48 shots, one turn for each shot, and partly other movements. The game runs on for as long as the answer takes, and with text the model is told how fast the targets move. Don't compare its scores with the other tabs.</li>
          </ul>
        </section>

        <section id="code">
          <h3>The code</h3>
          <p>The test, this website and all results are open: <a href="https://github.com/vasanthsreeram/fpsbench">fpsbench on GitHub</a>.</p>
        </section>
      </div>
    </article>
  );
}
