import { createMemo, For, Show } from 'solid-js';
import './method.css';
import Shot from './method/Shot';
import Ahead from './method/Ahead';
import Moves from './method/Moves';
import Ways from './method/Ways';
import Sniper from './method/Sniper';
import { createRobots } from './method/Robots';

export const SECTIONS = [
  ['question', 'What is tested'],
  ['shot', 'One shot, step by step'],
  ['input', 'What the model gets and answers'],
  ['movements', 'How the targets move'],
  ['sniper', 'The sniper test'],
  ['robots', 'Robots to compare with'],
  ['numbers', 'How to read the numbers'],
  ['limits', 'What this can\'t tell you'],
  ['code', 'The code']
];

const ROBOTS = [
  ['Knows the path', 'It knows exactly where every target will be. It picks from the same angles as the models, so it shows how well those angles let anyone shoot.'],
  ['Works out the speed', 'It uses the last two positions and the places where the target turns around. A model that gets numbers has these too. It expects the target to keep one speed.'],
  ['Aims where the target is', 'It aims well, but at the place where the target is during the look. It never aims ahead.']
];
const percent = (x) => (x === undefined ? '…' : `${Math.round(x)}%`);

export default function Method(props) {
  // The robots play every round again, so any round with the same rules has their scores.
  const players = (kind, ms) => props.board?.[kind]?.find((r) => !ms || r.result.react_ms === ms)?.result.players;
  const second = createMemo(() => players('aim', 1000));
  const tests = createMemo(() =>
    [['Moving, 1 s', second()], ['Moving, half a second', players('aim', 500)], ['Still', players('still')]].filter(([, p], i) => p || !i)
  );
  const steady = () => second()?.[1];
  const robots = createRobots();
  // The scores of the sniper robots, by test: with numbers, with angles from pictures and with coordinates.
  const sniper = (robot) => { const all = [...new Set((props.board?.sniper_robots || []).map((r) => percent(r.players[robot]?.hits)))]; return all.length ? all.join(' or ') : '…'; };

  return (
    <article class="method">
      <div class="page">
        <h2 class="title">How it works</h2>
        <p class="lead">fpsbench tests how well a decision model can aim. It puts the model on a shooting range, calls a color, and counts the hits.</p>

        <section id="question">
          <h3>What is tested</h3>
          <p>A decision model does not write text. It gets a situation, a question and a list of answers, and it picks from the list.</p>
          <p>In most tests the situation is a range with three targets: orange, green and purple. One color is called, and the model must hit that target. The question is how far to turn. The list is long: the first turn alone has 71 choices for left and right, and 31 for up and down.</p>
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
          <Shot />
          <p>The targets keep moving during that time. The model is told how long it is, so it can aim at the place where the target will be.</p>
          <Ahead />

          <h4>The still test</h4>
          <p>The two looks and the two turns are the same, but nothing moves. So there is no delay: every answer counts as soon as it is ready, and none is too late. This shows how well a model aims when time does not matter.</p>
        </section>

        <section id="input">
          <h3>What the model gets and answers</h3>
          <p>In each round the model gets numbers only or pictures only. <b>Sees</b> says which, at the left of every test.</p>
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
            <dt>Coordinates</dt>
            <dd>A separate test with its own scores, for still targets and pictures. The picture has a grid of 96 columns and 54 rows, with the numbers along its edges. The model names the column and the row of the target, and the crosshair turns to the middle of that cell. No angles are needed.</dd>
          </dl>
          <p>Angles and coordinates test different things. Angles ask if the model understands the space around it: how far do I have to turn? Coordinates ask if it can point at what it sees. So they have separate scores.</p>
          <Ways />
        </section>

        <section id="movements">
          <h3>How the targets move</h3>
          <p>A moving round has 40 shots, 10 for each of these four movements.</p>
          <Moves />
          <p>In every shot the three targets are at three different distances: 10, 15 and 20 meters. The shot arrives at once.</p>
          <p>Every path repeats. Nothing is random once the targets are up, so it is always possible to predict where they go.</p>
          <p>A still round has 50 shots: 25 at these distances, and 25 at 34, 46 and 58 meters through the scope.</p>
        </section>

        <section id="sniper">
          <h3>The sniper test</h3>
          <p>Far away, one person runs straight past. The model sees them through a scope, 8 times closer, looks once and shoots once. It has to work out where the person will be when the bullet lands.</p>
          <Sniper />
          <p>The person is 80, 100 or 120 meters away and runs at 2 to 5 meters a second. The shot goes off 1 second after the look. The bullet flies at 120 meters a second, so it needs another 0.7 to 1 second. The model is told all of this, except how fast the person runs. That it has to see.</p>
          <p>A round has 50 shots. There are three separate tests, and their scores don't mix: pictures answered with angles, pictures answered with coordinates, and numbers answered with angles.</p>
          <p>The robot that works out the speed hits {sniper(1)}. One that forgets the flight of the bullet hits {sniper(3)}. One that only guesses the speed, and does the rest right, hits {sniper(2)}. So only a score well above that shows that a model sees how fast the person runs.</p>
          <p><b>Behind by</b> and <b>Ahead by</b> say where the bullet landed, in meters along the way the person runs. Behind means that the model aimed too little ahead.</p>
        </section>

        <section id="robots">
          <h3>Robots to compare with</h3>
          <p>Three simple programs shoot at the same targets in the moving and the still test. They follow the same rules as the models, and always act in time. Their scores help to judge the scores of the models.</p>
          <table class="robots" ref={robots.root}>
            <thead><tr><th>Robot</th><For each={tests()}>{([name]) => <th class="num">{name}</th>}</For></tr></thead>
            <tbody>
              <For each={ROBOTS}>{([name, what], i) => (
                <>
                  <tr class="m-over"><th>{name}<small>{what}</small></th><For each={tests()}>{([, p]) => <td class="num big">{percent(p?.[i()]?.hits)}</td>}</For></tr>
                  <tr><td colspan={tests().length + 1}><robots.Strip robot={i()} /></td></tr>
                </>
              )}</For>
            </tbody>
          </table>
          <robots.Tools />
          <Show when={steady()}>
            <p>With 1 second to wait, the robot that works out the speed hits {percent(steady().walking)} of the walking targets, {percent(steady().running)} of the running ones, {percent(steady().surging)} of the surging ones and {percent(steady().curving)} of the curving ones. Surging and curving targets do not keep one speed.</p>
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
            <dd>The middle value of the time for one answer. There are two answers in a shot, and one in the sniper test. For cloud models it normally includes the way there and back over the network.</dd>
          </dl>
          <h4>How much 50 shots can tell</h4>
          <p>One shot is 2 points, or 2.5 in the moving test. A gap of a few points between two models means little. By chance alone, a model that hits 50% here could really be anywhere from about 37% to 63%. A big gap says something, a small one does not.</p>
        </section>

        <section id="limits">
          <h3>What this can't tell you</h3>
          <ul class="points">
            <li><b>The sample is small.</b> In each test all models get the same shots, made from one seed. Another seed would give other shots and somewhat other scores.</li>
            <li><b>The network counts.</b> In the moving test, a slow connection can make a good answer late. A cloud model's time is not the speed of the model alone. If a service reports its own time, that time is used instead, so times are not always measured the same way.</li>
            <li><b>The wording matters.</b> In one round, a model often picked a turn of 1.0 degree and no change in height. It looks as if it copied "1.00 second" from the question. The question now says "one second".</li>
            <li><b>The angles are coarse.</b> The first turn is in whole degrees. Even the finest step of the correction is 0.2 degrees. In the grid, one cell in the middle of the first picture is a bit more than 1 degree wide.</li>
            <li><b>Some answers fail.</b> If there is no usable answer, the model is asked again, up to three times in all. After that the shot is a miss. If more than 1 in 10 shots fail this way, the round gets no score.</li>
            <li><b>Some picture rounds were withdrawn.</b> In an earlier version the second look was not zoomed in, but the marks on the picture said that it was. Those rounds are not on this site.</li>
            <li><b>The moving scores changed once.</b> Until 26 December 2026 that test had a fifth movement, for the sniper. The sniper test took its place. Those 10 shots were taken out of all saved rounds, and the scores were worked out again from the other 40.</li>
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
