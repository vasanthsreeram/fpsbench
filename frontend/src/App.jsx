import { createSignal, onMount, onCleanup, For, Show } from 'solid-js';
import { createArenaEngine, GOOP_PALETTE } from './arena3d';

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`;
}

function formatLatency(us) {
  if (!us || us <= 0) return '0.0ms';
  if (us < 1000) return `${us}us`;
  return `${(us / 1000).toFixed(1)}ms`;
}

function intentTone(intent) {
  const key = (intent || 'IDLE').toUpperCase();
  if (key === 'ENGAGE' || key === 'FIRE' || key === 'DUEL') return 'intent-engage';
  if (key === 'DEAD') return 'intent-dead';
  if (key === 'RELOAD' || key === 'RETREAT' || key === 'COVER') return 'intent-caution';
  return 'intent-move';
}

export default function App() {
  let canvasRef;
  let containerRef;
  let engine;

  const [replays, setReplays] = createSignal([]);
  const [selectedUrl, setSelectedUrl] = createSignal('');
  const [replayData, setReplayData] = createSignal(null);
  const [loading, setLoading] = createSignal(true);
  const [errorMsg, setErrorMsg] = createSignal('');
  const [playing, setPlaying] = createSignal(true);
  const [speed, setSpeed] = createSignal(1);
  const [camMode, setCamMode] = createSignal('orbit');
  const [killSlowMo, setKillSlowMo] = createSignal(true);
  const [slowMoActive, setSlowMoActive] = createSignal(false);
  const [time, setTime] = createSignal(0);
  const [duration, setDuration] = createSignal(30);
  const [focusId, setFocusId] = createSignal(0);
  const [agents, setAgents] = createSignal([]);
  const [labels, setLabels] = createSignal([]);
  const [bannerKill, setBannerKill] = createSignal(null);

  let bannerTimer;

  async function loadReplay(url) {
    setSelectedUrl(url);
    setLoading(true);
    setErrorMsg('');
    try {
      const sep = url.includes('?') ? '&' : '?';
      const res = await fetch(`${url}${sep}t=${Date.now()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setReplayData(data);
      setDuration(data.duration || 30);
      setTime(0);
      engine?.loadReplay(data);
    } catch (err) {
      setErrorMsg(`Failed to load replay: ${err.message}`);
    } finally {
      setLoading(false);
    }
  }

  async function fetchReplayCatalog() {
    for (const endpoint of ['/replays/index.json', '/api/replays']) {
      try {
        const res = await fetch(endpoint);
        if (res.ok) {
          const list = await res.json();
          if (Array.isArray(list) && list.length > 0) return list;
        }
      } catch (_) {}
    }
    return [];
  }

  onMount(async () => {
    engine = createArenaEngine(canvasRef, containerRef, {
      onFrame(snap) {
        setTime(snap.time);
        setDuration(snap.duration);
        setSlowMoActive(snap.slowMo);
        setFocusId(snap.focusId);
        setAgents(snap.frame.agents);
        setLabels(snap.labels);
      },
      onKill(kill) {
        setBannerKill(kill);
        clearTimeout(bannerTimer);
        bannerTimer = setTimeout(() => setBannerKill(null), 1900);
      }
    });

    const list = await fetchReplayCatalog();
    setReplays(list);
    if (list.length > 0) {
      await loadReplay(list[0].url);
    } else {
      setLoading(false);
      setErrorMsg('No replay traces found.');
    }

    const onKey = (e) => {
      if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key >= '1' && e.key <= '5') {
        const idx = parseInt(e.key, 10) - 1;
        if (idx < agents().length) selectAgent(idx);
      } else if (e.key.toLowerCase() === 't') {
        changeCam('topdown');
      } else if (e.key.toLowerCase() === 'o') {
        changeCam('orbit');
      } else if (e.key.toLowerCase() === 'f') {
        changeCam('director');
      } else if (e.key.toLowerCase() === 'p') {
        changeCam('pov');
      }
    };
    window.addEventListener('keydown', onKey);
    onCleanup(() => {
      window.removeEventListener('keydown', onKey);
      clearTimeout(bannerTimer);
      engine?.dispose();
    });
  });

  function togglePlay() {
    const next = !playing();
    setPlaying(next);
    engine?.setPlaying(next);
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
    const next = !killSlowMo();
    setKillSlowMo(next);
    engine?.setKillSlowMo(next);
  }

  function selectAgent(id) {
    setFocusId(id);
    engine?.setSelectedAgent(id);
    changeCam('pov');
  }

  function onScrub(e) {
    const frac = parseFloat(e.currentTarget.value) / 1000;
    const t = frac * duration();
    setTime(t);
    engine?.seek(t);
  }

  const recentKills = () => {
    const r = replayData();
    if (!r) return [];
    const now = time();
    return r.kills.filter((k) => k.time <= now && k.time >= now - 5).slice(-4);
  };

  const focusedAgent = () => {
    const list = agents();
    if (!list.length) return null;
    return list[focusId()] || list[0];
  };

  const focusedOperator = () => {
    const r = replayData();
    if (!r || !r.operators) return null;
    return r.operators[focusId()] || r.operators[0];
  };

  const rankedAgents = () => {
    const list = agents().map((a, idx) => ({ a, idx }));
    return list.sort((x, y) => y.a.kills - x.a.kills || x.a.deaths - y.a.deaths);
  };

  return (
    <div class="shell">
      <header class="topbar">
        <div class="brand">
          <div class="brand-keycap">FB</div>
          <div>
            <div class="brand-title mono">FPSBENCH // 3D AI ARENA</div>
            <div class="brand-sub mono">
              {replayData()
                ? `${replayData().frames.length} TICKS · ${replayData().kills.length} ELIMS · ${replayData().operators.length} AGENTS · ${replayData().tick_rate}HZ`
                : 'LOADING REPLAY TRACE...'}
            </div>
          </div>
        </div>

        <div class="topbar-right">
          <div class="led-pill mono">
            <span class="led-dot" />
            <span>LIVE WEBGL TRACE</span>
          </div>
          <select
            class="select-ceramic"
            aria-label="Select match replay"
            value={selectedUrl()}
            onChange={(e) => loadReplay(e.currentTarget.value)}
          >
            <For each={replays()}>
              {(item) => (
                <option value={item.url}>
                  {item.name} ({item.size_kb} KB)
                </option>
              )}
            </For>
          </select>
        </div>
      </header>

      <main class="stage">
        <div class="viewport-card" ref={containerRef}>
          <canvas id="arena-canvas" ref={canvasRef} />

          <Show when={loading()}>
            <div class="viewport-state mono">LOADING REPLAY TRACE...</div>
          </Show>

          <Show when={errorMsg()}>
            <div class="viewport-state viewport-error mono">{errorMsg()}</div>
          </Show>

          <For each={labels()}>
            {(lb) => (
              <div class="agent-tag mono" style={{ left: `${lb.x}px`, top: `${lb.y}px` }}>
                <span class="tag-dot" style={{ background: lb.color }} />
                <span>{lb.name}</span>
                <span class="tag-hp">{lb.hp}</span>
              </div>
            )}
          </For>

          <Show when={camMode() === 'pov'}>
            <div class="pov-crosshair" aria-hidden="true">
              <span class="ch-h ch-l" />
              <span class="ch-h ch-r" />
              <span class="ch-v ch-t" />
              <span class="ch-v ch-b" />
              <span class="ch-dot" />
            </div>
          </Show>

          <div class="hud-top-left mono">
            <div class="hud-pill">{camMode().toUpperCase()} CAM</div>
            <div class="hud-pill">{formatTime(time())} / {formatTime(duration())}</div>
            <Show when={slowMoActive()}>
              <div class="hud-pill hud-pill-slowmo">KILL SLOW-MO 0.25x</div>
            </Show>
          </div>

          <Show when={bannerKill()}>
            {(k) => (
              <div class="kill-banner mono">
                <span style={{ color: GOOP_PALETTE[k().killer_id % GOOP_PALETTE.length].css }}>
                  {k().killer_name}
                </span>
                <span class="muted">[{k().weapon}]</span>
                <span style={{ color: GOOP_PALETTE[k().victim_id % GOOP_PALETTE.length].css }}>
                  {k().victim_name}
                </span>
                <span class="kb-tag">{k().headshot ? 'HEADSHOT' : 'ELIM'}</span>
              </div>
            )}
          </Show>

          <div class="hud-top-right mono">
            <For each={recentKills()}>
              {(k) => (
                <div class="kill-item">
                  <span style={{ color: GOOP_PALETTE[k.killer_id % GOOP_PALETTE.length].css }}>
                    {k.killer_name}
                  </span>
                  <span class="muted">[{k.weapon}]</span>
                  <span style={{ color: GOOP_PALETTE[k.victim_id % GOOP_PALETTE.length].css }}>
                    {k.victim_name}
                  </span>
                </div>
              )}
            </For>
          </div>

          <Show when={focusedAgent() && focusedOperator()}>
            <div class="hud-bottom-left mono">
              <span
                class="tag-dot"
                style={{ background: GOOP_PALETTE[focusId() % GOOP_PALETTE.length].css }}
              />
              <span>{focusedOperator().name}</span>
              <span class="muted">{focusedOperator().model}</span>
              <span class={`intent-pill ${intentTone(focusedAgent().intent)}`}>
                {focusedAgent().intent || 'IDLE'}
              </span>
              <span class="muted">{focusedAgent().weapon} {focusedAgent().ammo}</span>
              <span class="muted">{formatLatency(focusedAgent().latency_us)}</span>
            </div>
          </Show>
        </div>

        <aside class="rail">
          <div class="rail-head mono">
            <span>SCOREBOARD + INTENTS</span>
            <span>KEYS 1-5</span>
          </div>
          <For each={rankedAgents()}>
            {({ a, idx }) => {
              const op = () => replayData()?.operators[idx];
              const pal = () => GOOP_PALETTE[idx % GOOP_PALETTE.length];
              return (
                <button
                  class={`op-card ${focusId() === idx ? 'selected' : ''} ${!a.alive ? 'dead' : ''}`}
                  onClick={() => selectAgent(idx)}
                >
                  <div class="op-top">
                    <div class="op-id">
                      <span class="goop-badge" style={{ background: pal().css }}>
                        <span class="goop-eye" />
                        <span class="goop-eye" />
                      </span>
                      <span>{op()?.name || `AGENT ${idx + 1}`}</span>
                    </div>
                    <span class="op-kd mono">{a.kills} / {a.deaths}</span>
                  </div>
                  <div class="op-meta mono">
                    <span class="op-model">{op()?.model || 'bot'}</span>
                    <span>{a.weapon} · {a.ammo}</span>
                  </div>
                  <div class="op-decision mono">
                    <span class={`intent-pill ${intentTone(a.intent)}`}>
                      {a.intent || 'IDLE'}
                    </span>
                    <span class="op-lat">{formatLatency(a.latency_us)}</span>
                  </div>
                  <div class="hp-track">
                    <div
                      class="hp-fill"
                      style={{
                        width: `${Math.max(0, Math.min(100, a.hp))}%`,
                        background: a.hp > 50 ? '#10b981' : a.hp > 25 ? '#f59e0b' : '#ef4444'
                      }}
                    />
                  </div>
                </button>
              );
            }}
          </For>
        </aside>
      </main>

      <footer class="transport">
        <div class="controls">
          <button class={`key-btn ${playing() ? 'active' : ''}`} onClick={togglePlay}>
            {playing() ? 'PAUSE' : 'PLAY'}
          </button>

          <div class="key-group">
            <For each={[0.25, 0.5, 1, 2]}>
              {(s) => (
                <button class={`key-btn ${speed() === s ? 'active' : ''}`} onClick={() => changeSpeed(s)}>
                  {s}x
                </button>
              )}
            </For>
          </div>

          <div class="key-group">
            <For each={[
              ['director', 'Director'],
              ['pov', 'POV'],
              ['orbit', 'Orbit 3D'],
              ['topdown', 'Top-Down']
            ]}>
              {([id, label]) => (
                <button class={`key-btn ${camMode() === id ? 'active' : ''}`} onClick={() => changeCam(id)}>
                  {label}
                </button>
              )}
            </For>
          </div>

          <button class={`key-btn ${killSlowMo() ? 'active' : ''}`} onClick={toggleSlowMo}>
            Kill Slow-Mo
          </button>
        </div>

        <div class="scrubber">
          <input
            type="range"
            aria-label="Replay timeline scrubber"
            min="0"
            max="1000"
            value={Math.round((time() / Math.max(0.001, duration())) * 1000)}
            onInput={onScrub}
          />
        </div>
      </footer>
    </div>
  );
}
