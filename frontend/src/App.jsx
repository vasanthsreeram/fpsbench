import { createMemo, createSignal, onMount, onCleanup, For, Index, Show } from 'solid-js';
import { createArenaEngine, cssColor } from './arena3d';
import { styleOf } from './operators';
import striker from './thumbs/striker.jpg';
import warden from './thumbs/warden.jpg';
import optic from './thumbs/optic.jpg';
import spark from './thumbs/spark.jpg';
import ghost from './thumbs/ghost.jpg';

const FACES = { striker, warden, optic, spark, ghost };
const CAMERAS = [
  ['director', 'Director', 'F'],
  ['pov', 'POV', 'P'],
  ['orbit', 'Orbit', 'O'],
  ['topdown', 'Top', 'T']
];

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  return `${m}:${(sec % 60).toFixed(1).padStart(4, '0')}`;
}

function formatLatency(us) {
  if (!us || us <= 0) return '<1 µs';
  if (us < 1000) return `${us} µs`;
  return `${(us / 1000).toFixed(us < 10000 ? 1 : 0)} ms`;
}

function intentTone(intent) {
  const key = (intent || 'IDLE').toUpperCase();
  if (key === 'ENGAGE' || key === 'FIRE' || key === 'DUEL') return 'engage';
  if (key === 'TRACK') return 'track';
  if (key === 'DEAD') return 'dead';
  if (key === 'RELOAD' || key === 'RETREAT' || key === 'COVER') return 'caution';
  return 'move';
}

const state = (a) => (a.alive === false ? 'DEAD' : a.intent || 'IDLE');

export default function App() {
  let canvasRef;
  let containerRef;
  let engine;
  let scrubRef;
  const tags = [];

  const [replays, setReplays] = createSignal([]);
  const [selectedUrl, setSelectedUrl] = createSignal('');
  const [replay, setReplay] = createSignal(null);
  const [loading, setLoading] = createSignal(true);
  const [errorMsg, setErrorMsg] = createSignal('');
  const [playing, setPlaying] = createSignal(true);
  const [speed, setSpeed] = createSignal(1);
  const [camMode, setCamMode] = createSignal('director');
  const [killSlowMo, setKillSlowMo] = createSignal(true);
  const [slowMoActive, setSlowMoActive] = createSignal(false);
  const [time, setTime] = createSignal(0);
  const [duration, setDuration] = createSignal(30);
  const [agents, setAgents] = createSignal([]);
  const [focusId, setFocusId] = createSignal(0);
  const [banner, setBanner] = createSignal(null);
  let bannerTimer;
  let shownTime = -1;

  const op = (id) => replay()?.operators[id];
  const name = (id) => op(id)?.name || `Agent ${id + 1}`;
  const color = (id) => cssColor(op(id), id);
  const face = (id) => FACES[styleOf(op(id), id)];

  async function loadReplay(url) {
    setSelectedUrl(url);
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch(`${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setReplay(data);
      setDuration(data.duration || 30);
      setTime(0);
      setBanner(null);
      engine.loadReplay(data);
      // The practice range is about one player's aim, so look through its eyes, at full speed.
      if (data.calls) {
        engine.setSelectedAgent(0);
        changeCam('pov');
      }
      setKillSlowMo(!data.calls);
      engine.setKillSlowMo(!data.calls);
    } catch (err) {
      setErrorMsg(`Could not load this replay: ${err.message}`);
    } finally {
      setLoading(false);
    }
  }

  async function fetchReplayCatalog() {
    // Matches of your own first, then the ones that come with the viewer.
    const all = [];
    for (const endpoint of ['/api/replays', '/replays/index.json']) {
      try {
        const res = await fetch(endpoint);
        const list = res.ok ? await res.json() : [];
        if (Array.isArray(list)) all.push(...list);
      } catch (_) {}
    }
    if (all.length > 0) return all;
    return [];
  }

  // Name tags move every frame, so they are placed directly and not through the page's state.
  function placeTags(labels) {
    labels.forEach((l, i) => {
      const el = tags[i];
      if (!el) return;
      const css = el.style;
      css.visibility = l.show ? 'visible' : 'hidden';
      if (!l.show) return;
      css.transform = `translate(${l.x.toFixed(1)}px, ${l.y.toFixed(1)}px) translate(-50%, -100%)`;
      css.opacity = l.behind ? 0.45 : 1;
      el.lastElementChild.firstElementChild.style.width = `${Math.max(0, Math.min(100, l.hp))}%`;
    });
  }

  onMount(async () => {
    engine = createArenaEngine(canvasRef, containerRef, {
      onFrame(s) {
        placeTags(s.labels);
        setSlowMoActive(s.slowMo);
        setFocusId(s.focusId);
        setAgents(s.frame.agents);
        if (Math.abs(s.time - shownTime) >= 0.05) {
          shownTime = s.time;
          setTime(s.time);
        }
      },
      onKill(kill) {
        setBanner(kill);
        clearTimeout(bannerTimer);
        bannerTimer = setTimeout(() => setBanner(null), 1900);
      }
    });
    engine.setCameraMode(camMode());

    const onKey = (e) => {
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target?.tagName) && e.target !== scrubRef) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (key >= '1' && key <= '5') {
        const idx = Number(key) - 1;
        if (idx < agents().length) selectAgent(idx);
      } else {
        const cam = CAMERAS.find((c) => c[2].toLowerCase() === key);
        if (cam) changeCam(cam[0]);
      }
    };
    window.addEventListener('keydown', onKey);

    const list = await fetchReplayCatalog();
    setReplays(list);
    if (list.length > 0) await loadReplay(list[0].url);
    else {
      setLoading(false);
      setErrorMsg('No replays found.');
    }
    window.addEventListener('pagehide', () => window.removeEventListener('keydown', onKey), { once: true });
  });
  onCleanup(() => {
    clearTimeout(bannerTimer);
    engine?.dispose();
  });

  function togglePlay() {
    setPlaying(!playing());
    engine?.setPlaying(playing());
  }

  function changeSpeed(s) {
    setSpeed(s);
    engine?.setSpeed(s);
  }

  function changeCam(m) {
    setCamMode(m);
    engine?.setCameraMode(m);
  }

  function toggleSlowMo() {
    setKillSlowMo(!killSlowMo());
    engine?.setKillSlowMo(killSlowMo());
  }

  function selectAgent(id) {
    setFocusId(id);
    engine?.setSelectedAgent(id);
    changeCam('pov');
  }

  function onScrub(e) {
    const t = (parseFloat(e.currentTarget.value) / 1000) * duration();
    setTime(t);
    engine?.seek(t);
  }

  const recentKills = createMemo(() => {
    const r = replay();
    if (!r) return [];
    return r.kills.filter((k) => k.time <= time() && k.time >= time() - 6).slice(-4);
  });
  /** On the practice range: the call that is up, how it went, and the score so far. */
  const call = createMemo(() => {
    const calls = replay()?.calls;
    if (!calls) return null;
    const i = calls.findLastIndex((c) => c.start <= time());
    if (i < 0) return null;
    const c = calls[i];
    const done = calls.filter((x) => x.shot <= time());
    const phase = time() >= c.shot ? (c.hit ? 'hit' : c.hit_id ? 'wrong target' : 'miss') : time() >= c.look ? 'thinking' : 'ready';
    return { ...c, phase, hits: done.filter((x) => x.hit).length, shots: done.length, think: Math.min(1, Math.max(0, (time() - c.look) / (c.shot - c.look))) };
  });
  const focused = () => agents()[focusId()];
  // Only the order as text, so the cards move when it changes and not on every frame.
  const order = createMemo(() =>
    agents()
      .map((a, id) => ({ id, a }))
      .sort((x, y) => y.a.kills - x.a.kills || x.a.deaths - y.a.deaths || x.id - y.id)
      .map((x) => x.id)
      .join(',')
  );
  const ranked = createMemo(() => (order() ? order().split(',').map(Number) : []));
  const part = () => (time() / Math.max(0.001, duration())) * 100;

  const Name = (p) => <b style={{ color: color(p.id) }}>{name(p.id)}</b>;

  return (
    <div class="shell">
      <header class="topbar">
        <div class="brand">
          <span class="logo">fpsbench</span>
          <span class="muted facts">
            {replay() ? `${replay().operators.length} agents · ${replay().kills.length} kills · ${Math.round(duration())} s` : ''}
          </span>
        </div>
        <select class="picker" aria-label="Select match replay" value={selectedUrl()} onChange={(e) => loadReplay(e.currentTarget.value)}>
          <For each={replays()}>{(item) => <option value={item.url}>{item.name}</option>}</For>
        </select>
      </header>

      <main class="stage">
        <div class="viewport" ref={containerRef}>
          <canvas id="arena-canvas" ref={canvasRef} />
          <div class="vignette" />

          <div class="tags" aria-hidden="true">
            <Index each={replay()?.operators || []}>
              {(o, i) => (
                <div class="tag" ref={(el) => (tags[i] = el)} style={{ '--c': cssColor(o(), i) }}>
                  <span>{o().name}</span>
                  <i><em /></i>
                </div>
              )}
            </Index>
          </div>

          <Show when={camMode() === 'pov' && focused()?.alive}>
            <div class="crosshair" aria-hidden="true"><i /><i /><i /><i /><b /></div>
          </Show>

          <div class="feed">
            <For each={recentKills()}>
              {(k) => (
                <div class="feed-row" style={{ '--c': color(k.killer_id) }}>
                  <Name id={k.killer_id} />
                  <span class="muted">{k.headshot ? '⌖ ' : ''}{k.weapon}</span>
                  <Name id={k.victim_id} />
                </div>
              )}
            </For>
          </div>

          <Show when={call()}>
            {(c) => (
              <div class={`call ${c().phase.replace(' ', '-')}`} style={{ '--c': color(c().target_id) }}>
                <b>Shoot {name(c().target_id).toLowerCase()}</b>
                <i class="think"><em style={{ width: `${c().think * 100}%` }} /></i>
                <span>{c().phase === 'hit' || c().phase === 'miss' || c().phase === 'wrong target' ? c().phase : `${c().drill} targets`}</span>
                <span class="muted">{c().hits} of {c().shots} hit · {c().latency_ms} ms</span>
              </div>
            )}
          </Show>

          <Show when={banner() && !call()}>
            {(k) => (
              <div class="banner" style={{ '--c': color(k().killer_id) }}>
                <Name id={k().killer_id} />
                <span>{k().headshot ? 'headshot' : 'eliminated'}</span>
                <Name id={k().victim_id} />
              </div>
            )}
          </Show>

          <Show when={slowMoActive()}>
            <div class="slowmo">Slow motion</div>
          </Show>

          <Show when={focused() && op(focusId())}>
            <div class="focus" style={{ '--c': color(focusId()) }}>
              <img src={face(focusId())} alt="" />
              <div class="focus-text">
                <div class="focus-name">
                  <b>{name(focusId())}</b>
                  <span class="muted">{op(focusId()).model}</span>
                </div>
                <div class="focus-state">
                  <span class={`intent ${intentTone(state(focused()))}`}>{state(focused())}</span>
                  <span class="muted">{formatLatency(focused().latency_us)}</span>
                </div>
              </div>
              <div class="focus-num">
                <b class={focused().hp <= 25 ? 'low' : ''}>{Math.round(focused().hp)}</b>
                <span class="muted">HP</span>
              </div>
              <div class="focus-num">
                <b class={focused().ammo <= 5 ? 'low' : ''}>{focused().reloading ? '··' : focused().ammo}</b>
                <span class="muted">{focused().weapon}</span>
              </div>
            </div>
          </Show>

          <Show when={loading()}><div class="cover">Loading the match…</div></Show>
          <Show when={errorMsg()}><div class="cover error">{errorMsg()}</div></Show>
        </div>

        <aside class="rail" aria-label="Scoreboard">
          <For each={ranked()}>
            {(id) => {
              const a = () => agents()[id] || {};
              return (
                <button
                  class="card"
                  classList={{ selected: focusId() === id, dead: a().alive === false }}
                  style={{ '--c': color(id) }}
                  onClick={() => selectAgent(id)}
                  title={`Watch ${name(id)} (${id + 1})`}
                >
                  <img src={face(id)} alt="" />
                  <div class="card-main">
                    <div class="card-row">
                      <b>{name(id)}</b>
                      <span class="kd">{a().kills}<small> / {a().deaths}</small></span>
                    </div>
                    <div class="card-row small">
                      <span class="muted model">{op(id)?.model || 'bot'}</span>
                      <span class={`intent ${intentTone(state(a()))}`}>{state(a())}</span>
                    </div>
                    <div class="hp"><i style={{ width: `${Math.max(0, Math.min(100, a().hp || 0))}%` }} /></div>
                  </div>
                </button>
              );
            }}
          </For>
        </aside>
      </main>

      <footer class="transport">
        <button class="play" onClick={togglePlay} aria-label={playing() ? 'Pause' : 'Play'} title="Space">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
            {playing() ? <path d="M6 4h4v16H6zM14 4h4v16h-4z" /> : <path d="M7 4l13 8-13 8z" />}
          </svg>
        </button>
        <div class="scrub">
          <span class="clock">{formatTime(time())}</span>
          <div class="line">
            <For each={replay()?.kills || []}>
              {(k) => <i style={{ left: `${(k.time / duration()) * 100}%`, background: color(k.killer_id) }} />}
            </For>
            <input
              ref={scrubRef}
              type="range"
              aria-label="Replay timeline scrubber"
              min="0"
              max="1000"
              value={Math.round(part() * 10)}
              style={{ '--p': `${part()}%` }}
              onInput={onScrub}
            />
          </div>
          <span class="clock muted">{formatTime(duration())}</span>
        </div>
        <div class="group" role="group" aria-label="Speed">
          <For each={[0.25, 0.5, 1, 2]}>
            {(s) => <button classList={{ on: speed() === s }} onClick={() => changeSpeed(s)}>{s === 0.25 ? '¼' : s === 0.5 ? '½' : s}×</button>}
          </For>
        </div>
        <div class="group" role="group" aria-label="Camera">
          <For each={CAMERAS}>
            {([id, text, key]) => <button classList={{ on: camMode() === id }} onClick={() => changeCam(id)} title={`Key ${key}`}>{text}</button>}
          </For>
        </div>
        <button class="toggle" classList={{ on: killSlowMo() }} aria-pressed={killSlowMo()} onClick={toggleSlowMo}>Kill slow-mo</button>
      </footer>
    </div>
  );
}
