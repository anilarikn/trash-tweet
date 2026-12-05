import { burn, type BurnHandle, type BurnOptions } from './fire/engine';
import type { EffectKind } from '../shared/settings';
import { bomb } from './bomb';
import { shred } from './shredder';

export type { EffectKind };

export interface EffectOptions extends BurnOptions {
  effect?: EffectKind;
}

const active = new WeakMap<Element, BurnHandle>();

export function isPlaying(el: Element): boolean {
  return active.has(el);
}

/**
 * Play a destruction effect on an element. Every effect shares one contract:
 * on 'done' the element is left invisible (visibility:hidden) and all
 * temporary canvases, clones and listeners are gone; `restore()` brings it
 * back; `cancel()` stops immediately and leaves it visible.
 */
export function playEffect(el: HTMLElement, opts: EffectOptions = {}): BurnHandle {
  const existing = active.get(el);
  if (existing) return existing;
  const run = opts.effect === 'shred' ? shred : opts.effect === 'bomb' ? bomb : burn;
  const inner = run(el, opts);
  const handle: BurnHandle = {
    finished: inner.finished,
    restore: (ms) => inner.restore(ms),
    cancel() {
      inner.cancel();
      active.delete(el);
    },
  };
  active.set(el, handle);
  void handle.finished.then(() => active.delete(el));
  return handle;
}
