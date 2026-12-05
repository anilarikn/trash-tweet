import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { burn, isBurning } from '../src/effects/fire/engine';
import { buildField, frontAt, sampleField } from '../src/effects/fire/field';

/** jsdom has no canvas: provide a no-op 2D context so the Canvas fallback runs. */
function stub2d() {
  const ctx = new Proxy(
    {
      createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    } as Record<string, unknown>,
    { get: (t, k) => (k in t ? t[k as string] : () => undefined), set: () => true },
  );
  return vi
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockImplementation(((type: string) => (type === '2d' ? ctx : null)) as never);
}

function sized(el: HTMLElement, w = 400, h = 200) {
  el.getBoundingClientRect = () => ({ left: 10, top: 20, width: w, height: h, right: 10 + w, bottom: 20 + h, x: 10, y: 20, toJSON() {} }) as DOMRect;
}

describe('fire engine lifecycle', () => {
  let el: HTMLElement;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'performance'] });
    document.body.innerHTML = '<article>post</article>';
    el = document.querySelector('article')!;
    sized(el);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('renders, then disposes the overlay and leaves the element invisible', async () => {
    stub2d();
    const h = burn(el, { durationMs: 1000, renderer: 'canvas' });
    expect(document.querySelectorAll('.burnblock-overlay')).toHaveLength(1);
    expect(isBurning(el)).toBe(true);
    await vi.advanceTimersByTimeAsync(1300);
    await expect(h.finished).resolves.toBe('done');
    expect(document.querySelectorAll('.burnblock-overlay')).toHaveLength(0);
    expect(isBurning(el)).toBe(false);
    expect(el.style.visibility).toBe('hidden');
    h.restore(0);
    expect(el.style.visibility).toBe('');
  });

  it('returns the same handle for a post that is already burning', () => {
    stub2d();
    const a = burn(el, { renderer: 'canvas' });
    expect(burn(el, { renderer: 'canvas' })).toBe(a);
    a.cancel();
  });

  it('cancel() stops immediately and keeps the element visible', async () => {
    stub2d();
    const h = burn(el, { durationMs: 2000, renderer: 'canvas' });
    await vi.advanceTimersByTimeAsync(200);
    h.cancel();
    await expect(h.finished).resolves.toBe('aborted');
    expect(document.querySelectorAll('.burnblock-overlay')).toHaveLength(0);
    expect(el.style.visibility).toBe('');
  });

  it('aborts cleanly when X removes the post mid-burn', async () => {
    stub2d();
    const h = burn(el, { durationMs: 2000, renderer: 'canvas' });
    await vi.advanceTimersByTimeAsync(100);
    el.remove();
    await vi.advanceTimersByTimeAsync(50);
    await expect(h.finished).resolves.toBe('aborted');
    expect(document.querySelectorAll('.burnblock-overlay')).toHaveLength(0);
  });

  it('runs concurrent burns independently', async () => {
    stub2d();
    document.body.innerHTML = '<article>a</article><article>b</article>';
    const [a, b] = Array.from(document.querySelectorAll('article'));
    sized(a);
    sized(b, 300, 120);
    const ha = burn(a, { durationMs: 800, renderer: 'canvas' });
    const hb = burn(b, { durationMs: 1200, renderer: 'canvas' });
    expect(document.querySelectorAll('.burnblock-overlay')).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1000);
    await expect(ha.finished).resolves.toBe('done');
    expect(document.querySelectorAll('.burnblock-overlay')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(400);
    await expect(hb.finished).resolves.toBe('done');
    expect(document.querySelectorAll('.burnblock-overlay')).toHaveLength(0);
  });
});

describe('burn field', () => {
  it('ignites at the origin and reaches every point', () => {
    const f = buildField(300, 150, 30, 140, 7);
    const atOrigin = sampleField(f, 30, 140);
    const far = sampleField(f, 290, 5);
    expect(atOrigin).toBeLessThan(0.05);
    expect(far).toBeGreaterThan(atOrigin);
    expect(Math.max(...f.data)).toBeLessThanOrEqual(1);
    expect(f.data.every((v) => Number.isFinite(v) && v >= 0)).toBe(true);
    // The front sweeps past every point before the animation ends.
    expect(frontAt(0.9)).toBeGreaterThan(1.1);
  });
});
