import type { BurnHandle, BurnResult } from './fire/engine';

/**
 * Shared lifecycle for effects: a promise that settles once, cancel/restore
 * semantics identical to the fire engine (on 'done' the element is left
 * `visibility:hidden`; `restore()` brings it back with a fade).
 */
export interface Lifecycle {
  handle: BurnHandle;
  /** Settle the effect. Runs teardown exactly once. */
  settle(result: BurnResult): void;
  readonly settled: boolean;
}

export function createLifecycle(el: HTMLElement, teardown: () => void): Lifecycle {
  const prevVisibility = el.style.visibility;
  let resolve!: (r: BurnResult) => void;
  const finished = new Promise<BurnResult>((r) => (resolve = r));
  let settled = false;

  const settle = (result: BurnResult) => {
    if (settled) return;
    settled = true;
    el.style.visibility = result === 'done' ? 'hidden' : prevVisibility;
    teardown();
    resolve(result);
  };

  const handle: BurnHandle = {
    finished,
    cancel: () => settle('aborted'),
    restore(fadeMs = 350) {
      el.style.visibility = prevVisibility;
      if (fadeMs > 0 && typeof el.animate === 'function') {
        el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: fadeMs, easing: 'ease-out' });
      }
    },
  };
  return {
    handle,
    settle,
    get settled() {
      return settled;
    },
  };
}

/** requestAnimationFrame loop with seconds-based time; stops when `tick` returns false. */
export function runLoop(tick: (t: number, dt: number) => boolean): () => void {
  let id = 0;
  let start = -1;
  let last = 0;
  const frame = (now: number) => {
    if (start < 0) {
      start = now;
      last = now;
    }
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (tick((now - start) / 1000, dt)) id = requestAnimationFrame(frame);
    else id = 0;
  };
  id = requestAnimationFrame(frame);
  return () => {
    if (id) cancelAnimationFrame(id);
    id = 0;
  };
}

export function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const easeInOut = (p: number) => (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);
export const easeOut = (p: number) => 1 - Math.pow(1 - p, 3);

/** Fixed, click-through 2D canvas covering a viewport region, with capped resolution. */
export function createOverlayCanvas(w: number, h: number, maxPixels = 2_000_000) {
  const canvas = document.createElement('canvas');
  const dpr = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1;
  const scale = Math.min(2, dpr, Math.sqrt(maxPixels / Math.max(1, w * h)));
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  canvas.className = 'burnblock-overlay';
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, {
    position: 'fixed',
    left: '0px',
    top: '0px',
    width: `${w}px`,
    height: `${h}px`,
    pointerEvents: 'none',
    zIndex: '2147483001',
    contain: 'strict',
  } satisfies Partial<CSSStyleDeclaration>);
  document.documentElement.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  ctx?.setTransform(scale, 0, 0, scale, 0, 0);
  return { canvas, ctx, scale };
}
