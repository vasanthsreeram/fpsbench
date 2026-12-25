import { createEffect, createMemo, createSignal, onMount, onCleanup, For, Index, Show } from 'solid-js';
import { createArenaEngine, cssColor } from './arena3d';
import Method, { SECTIONS } from './Method';
import Info, { settingsOf } from './Info';
import { mirror } from './mirror';

const CAMERAS = [
  ['director', 'Chase'],
  ['pov', 'Eyes'],
  ['orbit', 'Free'],
  ['topdown', 'Top']
];
const ROBOTS = [
  ['robot-0', 'Perfect aim, instant'],
  ['robot-1', 'Quarter second, aims ahead'],
  ['robot-2', 'Quarter second, no lead']
];
const AIM_ROBOTS = [
  ['robot-0', 'Knows the path'],
  ['robot-1', 'Works out the speed'],
  ['robot-2', 'Aims where the target is']
];
const SPECIAL = { 'clef-4bit': 'Clef 27B', 'gpt-6-luna-decisions': 'GPT-6 Luna', 'gpt-6-luna': 'GPT-6 Luna', bot: 'Built-in bot', oracle: 'Simple rules', 'd1-600m': 'D1 Omni 600M' };

/** "LiquidAI/d1-Omni-2B-MLX-8bit" as people would write it. */
function nice(id) {
  const tail = id.split('/').pop().replace(/:free$/, '');
  if (SPECIAL[tail]) return SPECIAL[tail];
  return tail
    .replace(/-MLX-.*$|-\dbit$/i, '')
    .split('-')
    .map((w) => (/^\d+[bm]$/i.test(w) || /^d\d/i.test(w) || w === 'pplx' ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
    .join(' ');
}
/* The public site reads its results from the `results` branch on GitHub, so a push there is all it takes to update it.
   GitHub keeps a file for up to 5 minutes. If it can't be reached, the copy that came with the site is used. */
const PUBLIC = location.hostname === 'fpsbench.vas.sh' || new URLSearchParams(location.search).has('github');
const GITHUB = 'https://raw.githubusercontent.com/vasanthsreeram/fpsbench/results/';
async function load(url) {
  const file = url === '/api/board' ? 'board.json' : url.match(/^\/api\/((aim|still|range)\/.+)$/)?.[1] + '.json';
  if (PUBLIC && !file.startsWith('undefined')) {
    try {
      const res = await fetch(GITHUB + file.replaceAll(':', '-'));
      if (res.ok) return await res.json();
    } catch {}
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`the server answered ${res.status}`);
  return res.json();
}
/* Rounds that must not share a ranking: the two ways to answer test different things, and less time is an easier test.
   A tab gets a switch when it has rounds of both kinds. The first choice is where it starts. */
const ANSWER = {
  key: 'answer', label: 'How the model answers',
  of: (row) => (row.result.players.at(-1)?.input?.includes('coordinates') ? 'coordinates' : 'angles'),
  choices: {
    angles: ['Angles', 'Does it know how far to turn? This tests a sense of the real space.'],
    coordinates: ['Coordinates', 'Can it point at the place where it sees the target in the picture?']
  }
};
const TIME = {
  key: 'time', label: 'Time until each move',
  of: (row) => (row.result.react_ms === 500 ? 'half' : 'second'),
  choices: {
    second: ['1 second', 'Every move happens exactly 1 second after the look.'],
    half: ['Half a second', 'Targets get less far, but a slow answer comes too late.']
  }
};
const SPLITS = { aim: TIME, still: ANSWER };
const askedFor = (which, query) => { const s = SPLITS[which]; return s && query.get(s.key) in s.choices ? query.get(s.key) : s && Object.keys(s.choices)[0]; };
const isLocal = (id) => /^(LiquidAI|mlx-community)\//.test(id);
const seconds = (ms) => (ms <= 0 ? 'no time' : ms < 95 ? `${ms.toFixed(0)} ms` : `${(ms / 1000).toFixed(ms < 9950 ? 1 : 0)} s`);
const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const wayOf = (input, still) => {
  const sees = input.startsWith('both') ? 'Text and picture' : input.startsWith('picture') ? 'Picture' : 'Text';
  if (input.includes("coordinates")) return `${sees}, coordinates`;
  if (input === "picture" && still) return `${sees}, angles`;
  const ms = input.match(/(\d+) ms/)?.[1];
  return input.includes('plain') ? `${sees}, plain question` : ms ? `${sees}, ${ms / 1000} s` : sees;
};

/** One entry for each model with all its runs, the best run first. */
function rangeModels(rows, api) {
  const models = new Map();
  for (const { run, note, result } of rows) {
    const p = result.players.at(-1);
    if (!p?.input) continue;
    const r = { run, note, ...p, scored: p.failed * 10 <= result.calls, url: `${api}/${run}` };
    const name = nice(p.name);
    if (!models.has(name)) models.set(name, { name, local: isLocal(p.name), runs: [] });
    models.get(name).runs.push(r);
  }
  const list = [...models.values()];
  for (const m of list) m.runs.sort((a, b) => b.scored - a.scored || b.hits - a.hits || b.aim_only - a.aim_only);
  return list.sort((a, b) => b.runs[0].scored - a.runs[0].scored || b.runs[0].hits - a.runs[0].hits || b.runs[0].aim_only - a.runs[0].aim_only);
}

export default function App() {
  let canvasRef, stageRef, engine, lastTime = -1, asked = 0;
  const tags = [];
  const query = new URLSearchParams(location.search);

  const [board, setBoard] = createSignal(null);
  const [tab, setTab] = createSignal(['matches', 'range', 'still'].includes(query.get('tab')) ? query.get('tab') : 'aim');
  const [reading, setReading] = createSignal(query.get('tab') === 'method'); // The page "How it works"
  const [method, setMethod] = createSignal(askedFor(tab(), query)); // The choice in the switch of this tab
  const [pick, setPick] = createSignal(null); // { name, url }
  const [replay, setReplay] = createSignal(null);
  const [problem, setProblem] = createSignal('');
  const [loading, setLoading] = createSignal(true);
  const [playing, setPlaying] = createSignal(true);
  const [speed, setSpeed] = createSignal(1);
  const [cam, setCam] = createSignal('pov');
  const [time, setTime] = createSignal(0);
  const [agents, setAgents] = createSignal([]);
  const [focus, setFocus] = createSignal(0);

  const kind = () => (tab() === 'matches' ? 'range' : tab());
  const rounds = () => board()?.[kind()] || [];
  const split = createMemo(() => (SPLITS[kind()] && new Set(rounds().map(SPLITS[kind()].of)).size > 1 ? SPLITS[kind()] : null));
  const first = () => split() && method() === Object.keys(split().choices)[0];
  const shown = createMemo(() => (split() ? rounds().filter((r) => split().of(r) === method()) : rounds()));
  const models = createMemo(() => rangeModels(shown(), `/api/${kind()}`));
  const robots = createMemo(() => {
    const scores = shown()[0]?.result.players || [];
    const half = kind() === 'aim' && method() === 'half' ? '-half' : '';
    return (kind() === 'range' ? ROBOTS : AIM_ROBOTS).map(([run, name], i) => ({ name, url: `/api/${kind()}/${run}${half}`, ...(scores[i] ? { hits: scores[i].hits } : {}) }));
  });
  const fighters = createMemo(() =>
    (board()?.live || [])
      .map(({ run, result }) => ({ run, name: nice(result.name), base: run === 'bot' || run === 'oracle', kills: result.kills_per_match, deaths: result.deaths_per_match, ms: result.latency_ms, seeds: board().replays.filter((r) => r.startsWith(`live/${run}/`)) }))
      .sort((a, b) => b.kills - a.kills)
  );
  const older = createMemo(() => (board()?.replays || []).filter((r) => !r.startsWith('live/')));

  async function watch(name, url) {
    const mine = ++asked;
    setPick({ name, url });
    setLoading(true);
    setProblem('');
    try {
      const data = await load(url);
      if (mine !== asked) return; // Somebody picked another one meanwhile.
      if (data.calls) mirror(data);
      setReplay(data);
      setTime((lastTime = 0));
      engine.loadReplay(data);
      engine.setSelectedAgent(0);
      engine.setKillSlowMo(false);
      look('pov');
      if (!playing()) toggle();
      if (reading()) engine.setPlaying(false);
      else history.replaceState(null, '', `?tab=${tab()}${split() && !first() ? `&${split().key}=${method()}` : ''}&watch=${encodeURIComponent(url)}`);
    } catch (e) {
      if (mine === asked) setProblem(`This run could not be loaded: ${e.message}.`);
    } finally {
      if (mine === asked) setLoading(false);
    }
  }

  const watchRun = (m, r) => watch(m.name, r.url);
  const watchMatch = (f, seed) => watch(f.name, `/runs/${seed}/replay.json`);

  /** Shows the page "How it works", or goes back to the range. The game stands still while somebody reads. */
  function read(on) {
    setReading(on);
    document.title = on ? 'How it works, fpsbench' : 'fpsbench';
    engine.setPlaying(!on && playing());
    if (on) window.scrollTo(0, 0);
  }
  function openMethod(e) {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return; // A new tab or window
    e.preventDefault();
    if (reading()) return;
    history.pushState(null, '', '?tab=method');
    read(true);
  }
  function openSection(e, id) {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    history.replaceState(null, '', `?tab=method#${id}`);
    document.getElementById(id).scrollIntoView();
  }
  /** Shows what the address asks for: at the start, and after Back or Forward. */
  function follow() {
    const query = new URLSearchParams(location.search);
    if (query.get('tab') === 'method') {
      if (!reading()) read(true);
      return;
    }
    if (reading()) read(false);
    const which = ['matches', 'range', 'still'].includes(query.get('tab')) ? query.get('tab') : 'aim';
    const url = query.get('watch');
    if (url && url === pick()?.url && which === tab()) return;
    setTab(which);
    // The round in the address decides, and without one the choice that is in it.
    const row = rounds().find((r) => `/api/${kind()}/${r.run}` === url);
    setMethod(row && SPLITS[which] ? SPLITS[which].of(row) : which === 'still' && url?.includes('/robot-') ? 'angles' : askedFor(which, query));
    const run = models().flatMap((m) => m.runs.map((r) => [m, r])).find(([, r]) => r.url === url);
    const f = fighters().find((x) => x.seeds.some((s) => url === `/runs/${s}/replay.json`));
    const robot = robots().find((r) => r.url === url);
    if (run) watchRun(...run);
    else if (robot) watch(robot.name, url);
    else if (f) watch(f.name, url);
    else open(which);
  }

  function open(which) {
    if (reading()) {
      history.pushState(null, '', `?tab=${which}`);
      read(false);
    }
    if (which !== tab()) setMethod(askedFor(which, new URLSearchParams()));
    setTab(which);
    if (which !== 'matches' && models()[0]) watchRun(models()[0], models()[0].runs[0]);
    if (which === 'matches') {
      const f = fighters().find((x) => !x.base && x.seeds.length) || fighters()[0];
      if (f) watchMatch(f, f.seeds[0]);
    }
  }
  /** The other choice of the switch: the same model there, or the best one. */
  function answerIn(way) {
    if (way === method()) return;
    setMethod(way);
    const m = models().find((x) => x.name === pick()?.name) || models()[0];
    if (m) watchRun(m, m.runs[0]);
  }
  function look(c) {
    setCam(c);
    engine.setCameraMode(c);
  }
  function toggle() {
    setPlaying(!playing());
    engine.setPlaying(playing() && !reading());
  }
  function pace(s) {
    setSpeed(s);
    engine.setSpeed(s);
  }
  function jump(t) {
    engine.seek(t);
    setTime((lastTime = t));
  }

  /* The range: which call is up, and how each one went */
  const calls = createMemo(() => replay()?.calls || null);
  const at = createMemo(() => (calls() ? Math.max(0, calls().findLastIndex((c) => c.start <= time())) : -1));
  const drills = createMemo(() => [...new Set((calls() || []).map((c) => c.drill))]);
  const outcome = (c) => (c.hit ? 'hit' : c.late ?? c.latency_ms > 3000 ? 'late' : c.hit_id ? 'wrong' : 'miss');
  const WORD = { hit: 'Hit', late: 'Too late', wrong: 'Wrong target', miss: 'Miss' };
  const call = createMemo(() => {
    const c = calls()?.[at()];
    if (!c) return null;
    const done = time() >= (c.lands ?? c.shot);
    return { ...c, done, how: outcome(c), think: Math.min(1, Math.max(0, (time() - c.look) / (c.shot - c.look))) };
  });
  const score = createMemo(() => {
    const done = (calls() || []).filter((c) => (c.lands ?? c.shot) <= time());
    return { hits: done.filter((c) => c.hit).length, shots: done.length };
  });

  /** The settings of the round on screen. The robots play with those of the first round. */
  const settings = createMemo(() => {
    const rows = shown();
    const row = rows.find((r) => `/api/${kind()}/${r.run}` === pick()?.url);
    if (tab() === 'matches' || !(row || rows[0])) return [];
    return settingsOf(kind(), (row || rows[0]).result, row?.result.players.at(-1).input || '', !row);
  });

  /* Matches */
  const color = (id) => cssColor(replay()?.operators[id], id);
  const who = (id) => {
    const o = replay()?.operators[id];
    return !o ? '' : id === 0 && pick() && !/bot/i.test(o.model) ? pick().name : o.name[0] + o.name.slice(1).toLowerCase();
  };
  const order = createMemo(() => agents().map((a, id) => [id, a.kills, a.deaths]).sort((x, y) => y[1] - x[1] || x[2] - y[2]).map((x) => x[0]).join());
  const feed = createMemo(() => (calls() ? [] : (replay()?.kills || []).filter((k) => k.time <= time() && k.time > time() - 5).slice(-3)));

  function placeTags(labels) {
    labels.forEach((l, i) => {
      const el = tags[i];
      if (!el) return;
      el.style.visibility = l.show ? 'visible' : 'hidden';
      if (l.show) el.style.transform = `translate(${l.x.toFixed(1)}px, ${l.y.toFixed(1)}px) translate(-50%, -100%)`;
    });
  }

  function step(by) {
    if (tab() === 'matches') return;
    const i = models().findIndex((m) => m.name === pick()?.name);
    const m = models()[i + by];
    if (m) watchRun(m, m.runs[0]);
  }

  onMount(async () => {
    engine = createArenaEngine(canvasRef, stageRef, {
      onFrame(s) {
        // Closer once the first turn is done, as the model sees it.
        const c = calls()?.findLast((x) => x.start <= s.time);
        engine?.setZoom(cam() === 'pov' && c?.turned !== undefined && !c.late && s.time >= c.turned && s.time < c.lands + 0.45 ? (['sniper', 'far'].includes(c.drill) ? 4 : 2) : 1);
        placeTags(s.labels);
        setFocus(s.focusId);
        setAgents(s.frame.agents);
        if (Math.abs(s.time - lastTime) >= 0.05) setTime((lastTime = s.time));
      },
      onKill() {}
    });
    const onKey = (e) => {
      if (reading() || document.querySelector('dialog[open]') || e.ctrlKey || e.metaKey || e.altKey) return;
      const go = {
        ' ': toggle,
        ArrowDown: () => step(1),
        ArrowUp: () => step(-1),
        ArrowRight: () => calls() ? calls()[at() + 1] && jump(calls()[at() + 1].start) : jump(Math.min(time() + 5, replay()?.duration || 0)),
        ArrowLeft: () => calls() ? jump(calls()[Math.max(0, at() - 1)].start) : jump(Math.max(0, time() - 5))
      }[e.key];
      if (!go || (e.key === ' ' && e.target.closest?.('button, summary'))) return;
      e.preventDefault();
      go();
    };
    window.addEventListener('keydown', onKey);
    onCleanup(() => window.removeEventListener('keydown', onKey));

    try {
      setBoard(await load('/api/board'));
    } catch (e) {
      setLoading(false);
      return setProblem(`The results could not be loaded: ${e.message}.`);
    }
    if (reading()) read(true);
    follow();
    window.addEventListener('popstate', follow);
    onCleanup(() => window.removeEventListener('popstate', follow));
    if (reading() && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();

    // New results show up by themselves while the page is open.
    const again = setInterval(async () => {
      if (document.hidden) return;
      const fresh = await load('/api/board').catch(() => null);
      if (!fresh || JSON.stringify(fresh) === JSON.stringify(board())) return;
      setBoard(fresh);
      if (!reading() && !pick() && models()[0]) open(tab());
    }, 60000);
    onCleanup(() => clearInterval(again));
  });
  onCleanup(() => engine?.dispose());

  // Keeps the picked model in view when the arrow keys move through the list.
  createEffect(() => {
    if (pick() && matchMedia('(min-width: 861px)').matches) queueMicrotask(() => document.querySelector('.model.on')?.scrollIntoView({ block: 'nearest' }));
  });

  return (
    <div class="app" classList={{ reading: reading() }}>
      <aside class="panel">
        <div class="head">
          <div class="headline">
            <h1>fpsbench</h1>
            <a href="?tab=method" aria-current={reading() ? 'page' : undefined} onClick={openMethod}>How it works</a>
          </div>
          <div class="tabs" role="group" aria-label="Test">
            <button aria-pressed={!reading() && tab() === 'aim'} onClick={() => open('aim')}>Moving</button>
            <button aria-pressed={!reading() && tab() === 'still'} onClick={() => open('still')}>Still</button>
            <button aria-pressed={!reading() && tab() === 'range'} onClick={() => open('range')}>Easy</button>
            <button aria-pressed={!reading() && tab() === 'matches'} onClick={() => open('matches')}>Matches</button>
          </div>
        </div>

        <Show when={reading()}>
          <nav class="contents" aria-label="On this page">
            <For each={SECTIONS}>{([id, name]) => <a href={`?tab=method#${id}`} onClick={(e) => openSection(e, id)}>{name}</a>}</For>
          </nav>
        </Show>

        <Show when={!reading() && tab() !== 'matches'}>
          <p class="about">{tab() === 'still' ? '50 shots each at targets that stand still: a quick turn, a closer look, a correction, then the shot. No answer is too late.' : tab() === 'aim' ? '50 shots each: a quick turn, a closer look, a correction, then the shot. Everything happens a fixed time after the model looks, so it has to work out where the target will be.' : '48 shots each, with one turn a shot. The model is told how fast the targets move.'}</p>
          <Show when={split()}>
            <div class="pick-kind">
              <div role="group" aria-label={split().label}>
                <For each={Object.entries(split().choices)}>{([id, [name]]) => <button aria-pressed={method() === id} onClick={() => answerIn(id)}>{name}</button>}</For>
              </div>
              <p>{split().choices[method()]?.[1]}</p>
            </div>
          </Show>
          <ol class="list">
            <For each={models()}>
              {(m) => {
                const on = () => pick()?.name === m.name;
                const run = () => m.runs.find((r) => r.url === pick()?.url) || m.runs[0];
                return (
                  <li class="model" classList={{ on: on(), none: !m.runs[0].scored }}>
                    <button class="row" aria-pressed={on()} onClick={() => watchRun(m, m.runs[0])}>
                      <span class="name">{m.name}<small>{m.local ? 'Local' : 'Cloud'}</small></span>
                      <span class="big">{m.runs[0].scored ? <>{Math.round(on() ? run().hits : m.runs[0].hits)}<i>%</i></> : 'No score'}</span>
                      <span class="bar"><i style={{ width: `${m.runs[0].scored ? (on() ? run().hits : m.runs[0].hits) : 0}%` }} /></span>
                    </button>
                    <Show when={on()}>
                      <div class="more">
                        <dl>
                          <div><dt>{run().flick_off !== undefined ? 'Each answer' : 'Thinks for'}</dt><dd>{seconds(run().p50_ms)}</dd></div>
                          <Show when={run().flick_off !== undefined} fallback={<div><dt>With no delay</dt><dd>{Math.round(run().aim_only)}%</dd></div>}><div><dt>First turn off</dt><dd>{run().flick_off.toFixed(1)}°</dd></div></Show>
                          <div><dt>{run().flick_off !== undefined ? 'Shot off' : 'Off by'}</dt><dd>{run().off_deg > 0 ? `${run().off_deg.toFixed(1)}°` : 'never fired'}</dd></div>
                        </dl>
                        <Show when={m.runs.length > 1}>
                          <div class="ways" role="group" aria-label="What the model was given">
                            <For each={m.runs}>
                              {(r) => <button aria-pressed={r.url === pick()?.url} onClick={() => watchRun(m, r)}><span>{wayOf(r.input, tab() === "still")}</span><b>{Math.round(r.hits)}%</b></button>}
                            </For>
                          </div>
                        </Show>
                        <Show when={!run().scored}><p>Gave no usable answer to {run().failed} of {tab() === 'range' ? 48 : 50} shots.</p></Show>
                        <Show when={run().note}><p>Note: {run().note}.</p></Show>
                      </div>
                    </Show>
                  </li>
                );
              }}
            </For>
          </ol>
          <Show when={method() !== 'coordinates'}>
            <h2>To compare: robots</h2>
            <ul class="small">
              <For each={robots()}>
                {(r) => <li><button aria-pressed={pick()?.url === r.url} onClick={() => watch(r.name, r.url)}><span>{r.name}</span><b>{r.hits === undefined ? '' : `${Math.round(r.hits)}%`}</b></button></li>}
              </For>
            </ul>
          </Show>
        </Show>

        <Show when={!reading() && tab() === 'matches'}>
          <p class="about">Kills in a one-minute match. The model plays one fighter, bots play the other four.</p>
          <ol class="list">
            <For each={fighters()}>
              {(f) => {
                const on = () => pick()?.name === f.name;
                return (
                  <li class="model" classList={{ on: on(), base: f.base }}>
                    <button class="row" aria-pressed={on()} onClick={() => watchMatch(f, f.seeds[0])}>
                      <span class="name">{f.name}<small>{f.base ? 'No model' : 'Local'}</small></span>
                      <span class="big">{f.kills.toFixed(1)}</span>
                      <span class="bar"><i style={{ width: `${Math.min(100, f.kills * 10)}%` }} /></span>
                    </button>
                    <Show when={on()}>
                      <div class="more">
                        <div class="seeds" role="group" aria-label="Match">
                          <For each={f.seeds}>{(s, i) => <button aria-pressed={pick()?.url === `/runs/${s}/replay.json`} onClick={() => watchMatch(f, s)}>Match {i() + 1}</button>}</For>
                        </div>
                      </div>
                    </Show>
                  </li>
                );
              }}
            </For>
          </ol>
          <Show when={older().length}>
            <details>
              <summary>Older matches ({older().length})</summary>
              <ul class="small">
                <For each={older()}>{(r) => <li><button aria-pressed={pick()?.url === `/runs/${r}/replay.json`} onClick={() => watch(r.replaceAll('_', ' '), `/runs/${r}/replay.json`)}><span>{r.replaceAll('_', ' ')}</span></button></li>}</For>
              </ul>
            </details>
          </Show>
        </Show>
      </aside>

      <main class="stage">
        <div class="view" ref={stageRef}>
          <canvas ref={canvasRef} />

          <div class="tags" aria-hidden="true" classList={{ off: !!calls() }}>
            <Index each={replay()?.operators || []}>{(o, i) => <span ref={(el) => (tags[i] = el)} style={{ '--c': cssColor(o(), i) }}>{who(i)}</span>}</Index>
          </div>

          <Show when={cam() === 'pov'}><div class="cross" aria-hidden="true"><i /><i /><i /><i /></div></Show>

          <Show when={calls() && call()}>
            <div class="order" style={{ '--c': color(call().target_id) }}>
              <span>Shoot</span> <b>{replay().operators[call().target_id].name.toLowerCase()}</b>
              <i><em style={{ transform: `scaleX(${call().think})` }} /></i>
            </div>
            <div class="count"><b>{score().hits}</b> of {score().shots}<small>hits</small></div>
            <Show when={call().done}>
              <div class={`result ${call().how}`}>{WORD[call().how]}<small>{call().how === 'late' ? `took ${seconds(call().latency_ms)}` : `${call().error_deg.toFixed(1)}° off${tab() === 'still' && !call().latency_ms ? '' : ` after ${seconds(call().latency_ms)}`}`}</small></div>
            </Show>
          </Show>

          <Show when={!calls() && replay()}>
            <ol class="ranks">
              <For each={order() ? order().split(',').map(Number) : []}>
                {(id) => (
                  <li classList={{ out: agents()[id]?.alive === false, on: focus() === id }}>
                    <button style={{ '--c': color(id) }} onClick={() => { engine.setSelectedAgent(id); look('pov'); }} title={`See through ${who(id)}'s eyes`}><span>{who(id)}</span><b>{agents()[id]?.kills}</b></button>
                  </li>
                )}
              </For>
            </ol>
            <div class="feed"><For each={feed()}>{(k) => <p><b style={{ color: color(k.killer_id) }}>{who(k.killer_id)}</b> shot <b style={{ color: color(k.victim_id) }}>{who(k.victim_id)}</b></p>}</For></div>
          </Show>

          <Show when={loading() || problem()}><div class="cover">{problem() || 'Loading…'}</div></Show>
        </div>

        <div class="deck">
          <Show
            when={calls()}
            fallback={
              <div class="track">
                <span>{clock(time())}</span>
                <div><For each={replay()?.kills || []}>{(k) => <i style={{ left: `${(k.time / replay().duration) * 100}%`, background: color(k.killer_id) }} />}</For>
                  <input type="range" aria-label="Time in the match" min="0" max={replay()?.duration || 60} step="0.1" value={time()} onInput={(e) => jump(+e.currentTarget.value)} style={{ '--p': `${(time() / (replay()?.duration || 60)) * 100}%` }} />
                </div>
                <span>{clock(replay()?.duration || 0)}</span>
              </div>
            }
          >
            <div class="shots" style={{ '--n': drills().length, '--m': Math.ceil((calls()?.length || 1) / (drills().length || 1)) }}>
              <For each={drills()}>
                {(d) => {
                  const mine = () => calls().map((c, i) => ({ c, i })).filter((x) => x.c.drill === d);
                  return (
                    <section>
                      <h3>{d[0].toUpperCase() + d.slice(1)}<b>{mine().filter((x) => x.c.hit).length}/{mine().length}</b></h3>
                      <div>
                        <For each={mine()}>
                          {({ c, i }) => <button class={outcome(c)} classList={{ now: at() === i }} onClick={() => jump(c.start)} aria-label={`Shot ${i + 1}: ${WORD[outcome(c)]}`} title={`Shot ${i + 1}: ${WORD[outcome(c)]}`} />}
                        </For>
                      </div>
                    </section>
                  );
                }}
              </For>
            </div>
          </Show>
          <div class="controls">
            <button class="play" onClick={toggle} aria-label={playing() ? 'Pause' : 'Play'}>
              <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor">{playing() ? <path d="M6 4h4.5v16H6zM13.500 4H18v16h-4.500z" /> : <path d="M7 4l13 8-13 8z" />}</svg>
            </button>
            <div class="set" role="group" aria-label="Speed"><For each={[0.25, 1, 2, 4]}>{(s) => <button aria-pressed={speed() === s} onClick={() => pace(s)}>{s === 0.25 ? '¼' : s}×</button>}</For></div>
            <div class="set" role="group" aria-label="Camera"><For each={CAMERAS}>{([id, text]) => <button aria-pressed={cam() === id} onClick={() => look(id)}>{text}</button>}</For></div>
          </div>
        </div>

        <Show when={calls() && settings().length}>
          <Info calls={calls()} at={at()} time={time()} asked={replay().asked} name={pick()?.name} settings={settings()} colors={[1, 2, 3].map(color)} engine={() => engine} playing={playing()} toggle={toggle} jump={jump} />
        </Show>
      </main>

      <Show when={reading()}><Method board={board()} /></Show>
    </div>
  );
}
