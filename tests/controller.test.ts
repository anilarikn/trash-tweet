import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TweetActionController, type ControllerDeps } from '../src/content/controller';
import type { BurnHandle, BurnResult } from '../src/effects/fire/engine';
import { DEFAULT_SETTINGS, type Settings, type Stats } from '../src/shared/settings';
import type { NativeResult } from '../src/x/nativeActions';
import type { TweetInfo } from '../src/x/selectors';

const info: TweetInfo = { id: '42', author: 'troll', isRepost: false, repostedBy: null };
const at = { x: 10, y: 10 };

function makeHandle(result: BurnResult = 'done') {
  let resolve!: (r: BurnResult) => void;
  const finished = new Promise<BurnResult>((r) => (resolve = r));
  const handle = {
    finished,
    cancel: vi.fn<() => void>(() => resolve('aborted')),
    restore: vi.fn<(fadeMs?: number) => void>(),
  } satisfies BurnHandle;
  setTimeout(() => resolve(result), 5);
  return handle;
}

function setup(overrides: Partial<Settings> = {}, native: NativeResult = { ok: true }) {
  const stats: Stats = { burned: 0, blocked: 0, muted: 0 };
  const settings = { ...DEFAULT_SETTINGS, confirmBlockMute: false, ...overrides };
  let lastHandle: ReturnType<typeof makeHandle> | null = null;
  const deps: ControllerDeps = {
    getSettings: () => settings,
    play: vi.fn(() => (lastHandle = makeHandle())),
    native: vi.fn(async () => native),
    chooseAction: vi.fn(async () => ({ action: 'mute' as const, effect: 'bomb' as const })),
    confirm: vi.fn(async () => true),
    collapse: vi.fn(),
    persistHidden: vi.fn(async () => {}),
    addStats: vi.fn(async (d: Partial<Stats>) => {
      stats.burned += d.burned ?? 0;
      stats.blocked += d.blocked ?? 0;
      stats.muted += d.muted ?? 0;
    }),
    toast: vi.fn(),
    sound: vi.fn(),
  };
  const controller = new TweetActionController(deps);
  return { controller, deps, stats, handle: () => lastHandle! };
}

describe('tweet action controller', () => {
  let article: HTMLElement;
  beforeEach(() => {
    document.body.innerHTML = '<article data-testid="tweet"></article>';
    article = document.querySelector('article')!;
  });

  it('default action burns, hides, persists and counts once', async () => {
    const { controller, deps, stats } = setup();
    expect(await controller.trigger(article, info, at)).toEqual({ status: 'done', action: 'hide' });
    expect(deps.collapse).toHaveBeenCalledWith(article);
    expect(deps.persistHidden).toHaveBeenCalledWith('42');
    expect(deps.native).not.toHaveBeenCalled();
    expect(stats).toEqual({ burned: 1, blocked: 0, muted: 0 });
  });

  it('ignores a second trigger while the first is running', async () => {
    const { controller, deps } = setup();
    const first = controller.trigger(article, info, at);
    expect(await controller.trigger(article, info, at)).toEqual({ status: 'ignored' });
    await first;
    expect(deps.play).toHaveBeenCalledTimes(1);
  });

  it('"ask" uses the menu choice; cancelling the menu does nothing', async () => {
    const { controller, deps, stats } = setup({ defaultAction: 'ask' });
    expect(await controller.trigger(article, info, at)).toEqual({ status: 'done', action: 'mute' });
    expect(deps.native).toHaveBeenCalledWith(article, 'mute', 'troll');
    expect(stats.muted).toBe(1);

    (deps.chooseAction as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null);
    expect(await controller.trigger(article, info, at)).toEqual({ status: 'cancelled' });
    expect(deps.play).toHaveBeenCalledTimes(1);
  });

  it('plays the effect from settings, and the menu/override effect when given', async () => {
    const { controller, deps } = setup({ effect: 'shred', sound: true });
    await controller.trigger(article, info, at);
    expect(deps.play).toHaveBeenLastCalledWith(article, expect.objectContaining({ effect: 'shred' }));
    expect(deps.sound).toHaveBeenLastCalledWith('shred', expect.any(Number), expect.any(Number));

    await controller.trigger(article, info, at, { action: 'animate', effect: 'bomb' });
    expect(deps.play).toHaveBeenLastCalledWith(article, expect.objectContaining({ effect: 'bomb' }));

    const ask = setup({ defaultAction: 'ask', effect: 'fire' });
    await ask.controller.trigger(article, info, at);
    expect(ask.deps.chooseAction).toHaveBeenCalledWith(at, 'troll', 'fire');
    expect(ask.deps.play).toHaveBeenLastCalledWith(article, expect.objectContaining({ effect: 'bomb' }));
  });

  it('a per-post override wins over the default action', async () => {
    const { controller, deps, handle } = setup({ defaultAction: 'block' });
    expect(await controller.trigger(article, info, at, 'animate')).toEqual({ status: 'done', action: 'animate' });
    expect(deps.native).not.toHaveBeenCalled();
    expect(handle().restore).toHaveBeenCalled();
    expect(deps.collapse).not.toHaveBeenCalled();
  });

  it('declining the block confirmation never burns or blocks', async () => {
    const { controller, deps } = setup({ defaultAction: 'block', confirmBlockMute: true });
    (deps.confirm as ReturnType<typeof vi.fn>).mockResolvedValueOnce(false);
    expect(await controller.trigger(article, info, at)).toEqual({ status: 'cancelled' });
    expect(deps.play).not.toHaveBeenCalled();
    expect(deps.native).not.toHaveBeenCalled();
  });

  it('verified block: collapses and counts burned + blocked', async () => {
    const { controller, deps, stats } = setup({ defaultAction: 'block' });
    expect(await controller.trigger(article, info, at)).toEqual({ status: 'done', action: 'block' });
    expect(deps.collapse).toHaveBeenCalled();
    expect(stats).toEqual({ burned: 1, blocked: 1, muted: 0 });
  });

  it('block runs only after the burn animation has finished', async () => {
    const { controller, deps } = setup({ defaultAction: 'block' });
    let burnDone = false;
    let finishedFirst = false;
    (deps.native as ReturnType<typeof vi.fn>).mockImplementationOnce(async () => {
      finishedFirst = burnDone;
      return { ok: true };
    });
    (deps.play as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      const h = makeHandle();
      void h.finished.then(() => (burnDone = true));
      return h;
    });
    await controller.trigger(article, info, at);
    expect(finishedFirst).toBe(true);
  });

  it('does not block if the post vanished before the burn finished', async () => {
    const { controller, deps, stats } = setup({ defaultAction: 'block' });
    (deps.play as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      const h = makeHandle('aborted');
      return h;
    });
    const out = await controller.trigger(article, info, at);
    expect(out).toMatchObject({ status: 'failed', reason: 'disconnected' });
    expect(deps.native).not.toHaveBeenCalled();
    expect(stats.blocked).toBe(0);
  });

  it('failed block: restores the burnt post, counts nothing', async () => {
    const { controller, deps, stats, handle } = setup({ defaultAction: 'block' }, { ok: false, reason: 'no-menu' });
    const out = await controller.trigger(article, info, at);
    expect(out).toEqual({ status: 'failed', action: 'block', reason: 'no-menu' });
    expect(handle().restore).toHaveBeenCalled();
    expect(deps.collapse).not.toHaveBeenCalled();
    expect(deps.toast).toHaveBeenCalledWith(expect.stringContaining('troll'), 'error');
    expect(stats).toEqual({ burned: 0, blocked: 0, muted: 0 });
  });

  it('unknown author: block/mute refuse without touching anything', async () => {
    const { controller, deps } = setup({ defaultAction: 'mute' });
    const out = await controller.trigger(article, { ...info, author: null }, at);
    expect(out).toMatchObject({ status: 'failed', reason: 'no-author' });
    expect(deps.play).not.toHaveBeenCalled();
    expect(deps.native).not.toHaveBeenCalled();
  });

  it('does nothing when disabled', async () => {
    const { controller, deps } = setup({ enabled: false });
    expect(await controller.trigger(article, info, at)).toEqual({ status: 'ignored' });
    expect(deps.play).not.toHaveBeenCalled();
  });
});
