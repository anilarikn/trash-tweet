import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isPlaying, playEffect } from '../src/effects';
import type { EffectKind } from '../src/shared/settings';

/** jsdom has no canvas: a no-op 2D context that accepts any call. */
function stub2d() {
  const grad = { addColorStop: () => {} };
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (_t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => grad : () => undefined),
    set: () => true,
  });
  return vi
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockImplementation(((type: string) => (type === '2d' ? ctx : null)) as never);
}

function sized(el: HTMLElement, w = 400, h = 200) {
  el.getBoundingClientRect = () => ({ left: 10, top: 20, width: w, height: h, right: 10 + w, bottom: 20 + h, x: 10, y: 20, toJSON() {} }) as DOMRect;
}

const leftovers = () => document.querySelectorAll('.bb-fragments, .burnblock-overlay').length;

describe.each<EffectKind>(['shred', 'bomb'])('%s effect lifecycle', (effect) => {
  let el: HTMLElement;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'performance'] });
    document.body.innerHTML = '<article id="p"><p>post</p><div class="bb-action">x</div></article>';
    el = document.querySelector('article')!;
    sized(el);
    stub2d();
  });
  afterEach(() => {
    document.querySelectorAll('.bb-fragments, .burnblock-overlay').forEach((n) => n.remove());
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('plays real clones of the post, then cleans up and leaves it invisible', async () => {
    const h = playEffect(el, { effect, durationMs: 1000, origin: { x: 50, y: 50 } });
    expect(isPlaying(el)).toBe(true);
    // The bomb cuts the post into shards when it explodes (44% in).
    await vi.advanceTimersByTimeAsync(600);
    const clones = document.querySelectorAll('.bb-fragments > article');
    expect(clones.length).toBeGreaterThan(0);
    // Clones carry no ids and no injected BurnBlock button.
    expect(document.querySelectorAll('#p')).toHaveLength(1);
    expect(document.querySelectorAll('.bb-fragments .bb-action')).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(800);
    await expect(h.finished).resolves.toBe('done');
    expect(leftovers()).toBe(0);
    expect(isPlaying(el)).toBe(false);
    expect(el.style.visibility).toBe('hidden');
    h.restore(0);
    expect(el.style.visibility).toBe('');
  });

  it('cancel() tears down at once and keeps the post visible', async () => {
    el.style.transform = '';
    const h = playEffect(el, { effect, durationMs: 2000 });
    await vi.advanceTimersByTimeAsync(700);
    h.cancel();
    await expect(h.finished).resolves.toBe('aborted');
    expect(leftovers()).toBe(0);
    expect(el.style.visibility).toBe('');
    expect(el.style.transform).toBe('');
    expect(isPlaying(el)).toBe(false);
  });

  it('aborts if the post is removed mid-effect', async () => {
    const h = playEffect(el, { effect, durationMs: 2000 });
    await vi.advanceTimersByTimeAsync(100);
    el.remove();
    await vi.advanceTimersByTimeAsync(100);
    await expect(h.finished).resolves.toBe('aborted');
    expect(leftovers()).toBe(0);
  });

  it('returns the same handle while already playing', () => {
    const a = playEffect(el, { effect });
    expect(playEffect(el, { effect: 'fire' })).toBe(a);
    a.cancel();
  });

  it('reduced motion finishes quickly with no fragments flying', async () => {
    const h = playEffect(el, { effect, durationMs: 3000, reducedMotion: true });
    await vi.advanceTimersByTimeAsync(800);
    await expect(h.finished).resolves.toBe('done');
    expect(leftovers()).toBe(0);
  });
});
