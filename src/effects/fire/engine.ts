import { createCanvasRenderer } from './canvasRenderer';
import { buildField, frontAt } from './field';
import { ParticleSystem } from './particles';
import type { FireRenderer, SceneSetup } from './renderer';
import { createWebGLRenderer } from './webglRenderer';

export type Intensity = 'low' | 'medium' | 'high';

export interface BurnOptions {
  /** Ignition point in client (viewport) coordinates. Defaults to bottom center. */
  origin?: { x: number; y: number };
  durationMs?: number;
  intensity?: Intensity;
  /** Force reduced motion; defaults to the prefers-reduced-motion media query. */
  reducedMotion?: boolean;
  /** CSS color used to fill consumed areas; auto-detected from ancestors. */
  background?: string;
  /** Called on the first rendered frame (e.g. to start sound in sync). */
  onIgnite?: () => void;
  /** Force a renderer (used by tests and the playground). */
  renderer?: 'auto' | 'webgl' | 'canvas';
}

export type BurnResult = 'done' | 'aborted';

export interface BurnHandle {
  /** Resolves when the animation ends. On 'done' the element is left invisible (visibility:hidden). */
  readonly finished: Promise<BurnResult>;
  /** Stop immediately and leave the element visible. */
  cancel(): void;
  /** Bring an invisible element back with a short fade. */
  restore(fadeMs?: number): void;
}

const PRESETS: Record<Intensity, {
  flameH: number; smokeH: number; smoke: number; embers: number; ash: number; spawn: number; intensity: number; sparks: number;
}> = {
  low: { flameH: 36, smokeH: 85, smoke: 0.55, embers: 60, ash: 45, spawn: 0.55, intensity: 0.85, sparks: 10 },
  medium: { flameH: 52, smokeH: 115, smoke: 0.8, embers: 150, ash: 110, spawn: 1, intensity: 1, sparks: 22 },
  high: { flameH: 72, smokeH: 150, smoke: 1, embers: 300, ash: 200, spawn: 1.7, intensity: 1.15, sparks: 40 },
};

const MAX_DEVICE_PIXELS = 1_600_000;
const MAX_SCALE = 2;
const MAX_GPU_CONTEXTS = 6;

let liveGpuContexts = 0;

/** Development overrides (playground): applied when a burn doesn't specify them. */
export const engineDefaults: {
  renderer?: 'auto' | 'webgl' | 'canvas';
  reducedMotion?: boolean;
  /** Freeze progress at this normalized time (visual inspection only). */
  freezeAt?: number;
} = {};
const active = new WeakMap<Element, BurnHandle>();

export function isBurning(el: Element): boolean {
  return active.has(el);
}

function parseColor(c: string): [number, number, number, number] | null {
  const m = c.match(/rgba?\(([^)]+)\)/);
  if (!m) return null;
  const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
  if (p.length < 3 || p.some((v) => Number.isNaN(v))) return null;
  return [p[0] / 255, p[1] / 255, p[2] / 255, p.length > 3 ? p[3] : 1];
}

/** First opaque background color found walking up from `el`. */
export function detectBackground(el: Element): [number, number, number] {
  let node: Element | null = el;
  while (node) {
    const c = parseColor(getComputedStyle(node).backgroundColor);
    if (c && c[3] > 0.95) return [c[0], c[1], c[2]];
    node = node.parentElement;
  }
  return [1, 1, 1];
}

function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const raf = (cb: FrameRequestCallback) => requestAnimationFrame(cb);

/**
 * Burn an element. The element's real pixels stay in place; a GPU overlay
 * composites scorch, char, glowing edges, flames, smoke and particles on top,
 * and fills consumed areas with the page background. Everything (canvas,
 * context, buffers, listeners) is disposed when the animation ends.
 */
export function burn(el: HTMLElement, opts: BurnOptions = {}): BurnHandle {
  const existing = active.get(el);
  if (existing) return existing;

  const reduced = opts.reducedMotion ?? engineDefaults.reducedMotion ?? prefersReducedMotion();
  const preset = PRESETS[opts.intensity ?? 'medium'];
  const duration = reduced ? Math.min(700, opts.durationMs ?? 2000) : Math.max(300, opts.durationMs ?? 2000);
  const rect0 = el.getBoundingClientRect();
  const w = Math.max(1, rect0.width);
  const h = Math.max(1, rect0.height);

  const origin = opts.origin ?? { x: rect0.left + w / 2, y: rect0.bottom - 8 };
  const ox = Math.min(w, Math.max(0, origin.x - rect0.left));
  const oy = Math.min(h, Math.max(0, origin.y - rect0.top));

  const fx = !reduced;
  const mTop = fx ? Math.round(preset.flameH + preset.smokeH * 0.7 + 20) : 0;
  const mSide = fx ? 36 : 0;
  const mBottom = fx ? 70 : 0;
  const cw = w + mSide * 2;
  const ch = h + mTop + mBottom;
  const dpr = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1;
  const scale = Math.min(MAX_SCALE, dpr, Math.sqrt(MAX_DEVICE_PIXELS / (cw * ch)));

  const seed = Math.floor(Math.random() * 100000);
  const field = buildField(w, h, ox, oy, seed);

  let bg: [number, number, number];
  if (opts.background) {
    const c = parseColor(opts.background);
    bg = c ? [c[0], c[1], c[2]] : detectBackground(el);
  } else {
    bg = detectBackground(el);
  }
  const dark = 0.2126 * bg[0] + 0.7152 * bg[1] + 0.0722 * bg[2] < 0.45;
  const radius = Math.min(w, h) / 2 > 0 ? Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, Math.min(w, h) / 2) : 0;

  const makeCanvas = () => {
    const c = document.createElement('canvas');
    c.className = 'burnblock-overlay';
    c.setAttribute('aria-hidden', 'true');
    c.width = Math.max(1, Math.round(cw * scale));
    c.height = Math.max(1, Math.round(ch * scale));
    Object.assign(c.style, {
    position: 'fixed',
    left: '0px',
    top: '0px',
    width: `${cw}px`,
    height: `${ch}px`,
    pointerEvents: 'none',
    zIndex: '2147483000',
    contain: 'strict',
    transform: `translate(${rect0.left - mSide}px, ${rect0.top - mTop}px)`,
    } satisfies Partial<CSSStyleDeclaration>);
    return c;
  };
  let canvas = makeCanvas();
  document.documentElement.appendChild(canvas);

  const setup: SceneSetup = {
    width: cw,
    height: ch,
    scale: canvas.width / cw,
    field,
    bg,
    dark,
    radius,
    seed,
    fx,
    flameH: preset.flameH,
    smokeH: preset.smokeH,
    smoke: preset.smoke,
    intensity: preset.intensity,
  };

  let renderer: FireRenderer | null = null;
  let usesGpu = false;
  const want = opts.renderer ?? engineDefaults.renderer ?? 'auto';
  if (want !== 'canvas' && (want === 'webgl' || liveGpuContexts < MAX_GPU_CONTEXTS)) {
    renderer = createWebGLRenderer(canvas, setup);
    usesGpu = !!renderer;
  }
  if (!renderer) renderer = createCanvasRenderer(canvas, setup);
  if (usesGpu) liveGpuContexts++;

  const particles = fx
    ? new ParticleSystem({ maxEmbers: preset.embers, maxAsh: preset.ash, spawnRate: preset.spawn })
    : null;

  const prevVisibility = el.style.visibility;
  let resolve!: (r: BurnResult) => void;
  const finished = new Promise<BurnResult>((r) => (resolve = r));
  let rafId = 0;
  let waitStart = -1;
  let start = -1;
  let last = 0;
  let settled = false;

  const teardown = () => {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    renderer?.dispose();
    renderer = null;
    if (usesGpu) liveGpuContexts--;
    usesGpu = false;
    canvas.remove();
    active.delete(el);
  };

  const settle = (result: BurnResult) => {
    if (settled) return;
    settled = true;
    if (result === 'done') el.style.visibility = 'hidden';
    teardown();
    resolve(result);
  };

  const frame = (now: number) => {
    rafId = 0;
    if (settled) return;
    if (!el.isConnected) {
      settle('aborted');
      return;
    }
    if (start < 0 && renderer?.ready) {
      const state = renderer.ready();
      if (waitStart < 0) waitStart = now;
      if (state === 'failed' || (state === false && now - waitStart > 1500)) {
        // GPU path unusable: swap in the Canvas 2D fallback on a fresh canvas.
        renderer.dispose();
        if (usesGpu) liveGpuContexts--;
        usesGpu = false;
        const next = makeCanvas();
        canvas.replaceWith(next);
        canvas = next;
        renderer = createCanvasRenderer(canvas, setup);
      } else if (state === false) {
        rafId = raf(frame);
        return;
      }
    }
    if (start < 0) {
      start = now;
      last = now;
      opts.onIgnite?.();
      particles?.ignite(mSide + ox, mTop + oy, preset.sparks);
    }
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const elapsed = now - start;
    const u = engineDefaults.freezeAt ?? Math.min(1, elapsed / duration);
    const f = frontAt(u);
    const r = el.getBoundingClientRect();
    canvas.style.transform = `translate(${r.left - mSide}px, ${r.top - mTop}px)`;

    if (particles) {
      particles.spawn(field, f, mSide, mTop, dt, ((1 - u) * duration) / 1000);
      particles.update(dt, elapsed / 1000, ch);
    }
    const onScreen = r.bottom + mBottom > 0 && r.top - mTop < innerHeight;
    if (onScreen) {
      renderer?.render(
        {
          f,
          u,
          time: elapsed / 1000,
          rect: { x: mSide, y: mTop, w, h },
          origin: { x: mSide + ox, y: mTop + oy },
        },
        particles,
      );
    }
    if (u >= 1) {
      settle('done');
      return;
    }
    rafId = raf(frame);
  };

  const handle: BurnHandle = {
    finished,
    cancel() {
      if (!settled) {
        el.style.visibility = prevVisibility;
        settle('aborted');
      }
    },
    restore(fadeMs = 350) {
      el.style.visibility = prevVisibility;
      if (fadeMs > 0 && typeof el.animate === 'function') {
        el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: fadeMs, easing: 'ease-out' });
      }
    },
  };
  active.set(el, handle);

  if (!renderer) {
    // No 2D or GL context at all (e.g. headless): skip straight to the end state.
    queueMicrotask(() => settle('done'));
  } else {
    rafId = raf(frame);
  }
  return handle;
}
