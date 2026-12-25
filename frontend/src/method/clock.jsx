import { createSignal, onCleanup, onMount } from 'solid-js';

const calm = matchMedia('(prefers-reduced-motion: reduce)');

/**
 * The time of one drawing. It runs only while the drawing is on screen, in one animation loop.
 * With reduced motion it starts at `still` and waits for people to move it by hand.
 */
export function createClock({ from, to, rate = 1, still }) {
  const [playing, setPlaying] = createSignal(!calm.matches);
  const paints = new Set();
  let t = calm.matches ? still : from, frame = 0, last = 0, seen = false, root;

  const paint = () => { for (const f of paints) f(t); };
  const loop = (now) => {
    // After a pause in drawing, go on from where it was.
    t += (Math.min(now - last, 100) / 1000) * rate;
    last = now;
    if (t >= to) t = from + ((t - from) % (to - from));
    paint();
    frame = requestAnimationFrame(loop);
  };
  const update = () => {
    const run = playing() && seen;
    if (run && !frame) {
      last = performance.now();
      frame = requestAnimationFrame(loop);
    } else if (!run && frame) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
  };
  const set = (on) => { setPlaying(on); update(); };
  const seek = (x) => {
    t = Math.min(to - 1e-4, Math.max(from, x));
    set(false);
    paint();
  };
  const quiet = () => { if (calm.matches) seek(still); };

  onMount(() => {
    const watch = new IntersectionObserver((list) => { seen = list.at(-1).isIntersecting; update(); });
    watch.observe(root);
    calm.addEventListener('change', quiet);
    document.fonts?.ready.then(paint);
    paint();
    onCleanup(() => {
      watch.disconnect();
      calm.removeEventListener('change', quiet);
      cancelAnimationFrame(frame);
    });
  });
  return {
    from, to, playing, seek, paint,
    now: () => t,
    toggle: () => set(!playing()),
    root: (el) => (root = el),
    /** Calls `f` with the time whenever it changes. */
    each: (f) => { paints.add(f); onCleanup(() => paints.delete(f)); }
  };
}

/** A canvas that draws itself for the time of the clock. `height` gives its height for a width. */
export function Drawing(props) {
  let el, g, w = 0, h = 0;
  const { clock } = props;
  const draw = (t) => { if (w) props.draw(g, w, h, t); };
  clock.each(draw);
  onMount(() => {
    g = el.getContext('2d');
    const size = new ResizeObserver(([e]) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = e.contentRect.width;
      h = e.contentRect.height;
      el.width = Math.round(w * dpr);
      el.height = Math.round(h * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw(clock.now());
    });
    size.observe(el);
    onCleanup(() => size.disconnect());
  });
  return <canvas ref={el} role="img" aria-label={props.label} style={{ 'aspect-ratio': props.shape }} />;
}

export function PlayButton(props) {
  return (
    <button class="m-play" onClick={props.clock.toggle} aria-label={`${props.clock.playing() ? 'Pause' : 'Play'}: ${props.name}`}>
      <svg viewBox="0 0 24 24" aria-hidden="true">{props.clock.playing() ? <path d="M6 4h4.5v16H6zM13.500 4H18v16h-4.500z" /> : <path d="M7 4l13 8-13 8z" />}</svg>
    </button>
  );
}

/** Drag it, or use the arrow keys. What is inside is the picture of the time, with a line at the present moment. */
export function Scrub(props) {
  const { clock } = props;
  const span = clock.to - clock.from;
  let el, line, box;
  const say = () => {
    el.setAttribute('aria-valuenow', (clock.now() - clock.from).toFixed(1));
    el.setAttribute('aria-valuetext', props.say ? props.say(clock.now()) : `${(clock.now() - clock.from).toFixed(1)} seconds`);
  };
  const go = (t) => { clock.seek(t); say(); };
  clock.each((t) => { line.style.transform = `translateX(${((t - clock.from) / span) * 100}%)`; });
  const drag = (e) => { if (box) go(clock.from + ((e.clientX - box.left) / box.width) * span); };
  const down = (e) => {
    box = el.getBoundingClientRect();
    el.setPointerCapture(e.pointerId);
    drag(e);
  };
  const key = (e) => {
    const step = { ArrowLeft: -0.1, ArrowDown: -0.1, ArrowRight: 0.1, ArrowUp: 0.1, PageDown: -0.5, PageUp: 0.5 }[e.key];
    if (step) go(clock.now() + step * (props.step || 1));
    else if (e.key === 'Home') go(clock.from);
    else if (e.key === 'End') go(clock.to);
    else return;
    e.preventDefault();
  };
  return (
    <div ref={el} class={`m-scrub ${props.class || ''}`} role="slider" tabindex="0" aria-label={`Time: ${props.name}`} aria-valuemin="0" aria-valuemax={span.toFixed(1)} aria-valuenow="0"
      onPointerDown={down} onPointerMove={drag} onPointerUp={() => (box = null)} onPointerCancel={() => (box = null)} onKeyDown={key} onFocus={say}>
      {props.children}
      <div class="m-line" ref={line}><i /></div>
    </div>
  );
}

/** The plain bar under the smaller drawings. */
export function Bar(props) {
  return (
    <div class="m-bar">
      <PlayButton clock={props.clock} name={props.name} />
      <Scrub clock={props.clock} name={props.name} step={props.step} say={props.say} class="m-plain" />
      {props.children}
    </div>
  );
}

export function Choice(props) {
  return (
    <div class="m-choice" role="group" aria-label={props.label}>
      {props.options.map(([id, text]) => <button aria-pressed={props.value === id} onClick={() => props.pick(id)}>{text}</button>)}
    </div>
  );
}
