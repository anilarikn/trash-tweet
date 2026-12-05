import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installFakeX, type FakeX } from '../playground/fakeX';
import { matchMenuItem, performNativeAction } from '../src/x/nativeActions';
import { mountTweets } from './helpers';

/**
 * These run the real block/mute automation against a simulated X menu.
 * They validate the flow and failure handling, not X's live DOM.
 */
describe('native block / mute (simulated X)', () => {
  let fake: FakeX;
  let articles: HTMLElement[];
  beforeEach(() => {
    articles = mountTweets();
    fake = installFakeX();
  });
  afterEach(() => fake.uninstall());

  it('blocks exactly the post author and verifies it', async () => {
    const res = await performNativeAction(articles[0], 'block', 'hottakeharry');
    expect(res).toEqual({ ok: true });
    expect([...fake.blocked]).toEqual(['hottakeharry']);
    expect(document.querySelector('[role="menu"]')).toBeNull();
  });

  it('mutes the original author of a repost', async () => {
    const res = await performNativeAction(articles[3], 'mute', 'moonboy');
    expect(res).toEqual({ ok: true });
    expect([...fake.muted]).toEqual(['moonboy']);
  });

  it('reports "already" instead of toggling an existing block off', async () => {
    fake.blocked.add('hottakeharry');
    const res = await performNativeAction(articles[0], 'block', 'hottakeharry');
    expect(res).toEqual({ ok: false, reason: 'already' });
    expect(fake.blocked.has('hottakeharry')).toBe(true);
  });

  it('fails safely when the menu does not open (DOM changed)', async () => {
    fake.mode = 'no-menu';
    const res = await performNativeAction(articles[0], 'mute', 'hottakeharry', { timeoutMs: 200 });
    expect(res).toEqual({ ok: false, reason: 'no-menu' });
    expect(fake.muted.size).toBe(0);
  });

  it('never claims success when X silently ignores the action', async () => {
    fake.mode = 'silent-fail';
    const res = await performNativeAction(articles[0], 'block', 'hottakeharry', { timeoutMs: 300 });
    expect(res).toEqual({ ok: false, reason: 'unverified' });
  }, 8000);

  it('accepts a block when X removes the post and shows no toast', async () => {
    fake.toast = false;
    fake.removePost = true;
    const res = await performNativeAction(articles[0], 'block', 'hottakeharry', { timeoutMs: 300 });
    expect(res).toEqual({ ok: true });
  });

  it('accepts a mute with a generic toast that has no handle', async () => {
    fake.toast = 'generic';
    const res = await performNativeAction(articles[0], 'mute', 'hottakeharry', { timeoutMs: 300 });
    expect(res).toEqual({ ok: true });
  });

  it('works with the Turkish X menu, and with no toast at all', async () => {
    fake.lang = 'tr';
    fake.toast = false;
    expect(await performNativeAction(articles[0], 'block', 'hottakeharry', { timeoutMs: 300 })).toEqual({ ok: true });
    expect(await performNativeAction(articles[1], 'mute', 'dailyscapes', { timeoutMs: 300 })).toEqual({ ok: true });
    // already blocked: the Turkish "engelini kaldır" item must read as the undo form
    expect(await performNativeAction(articles[0], 'block', 'hottakeharry', { timeoutMs: 300 })).toEqual({ ok: false, reason: 'already' });
  }, 8000);

  it('reports an error toast as a failure', async () => {
    fake.mode = 'silent-fail';
    const res = performNativeAction(articles[0], 'mute', 'hottakeharry', { timeoutMs: 300 });
    setTimeout(() => {
      const t = document.createElement('div');
      t.setAttribute('data-testid', 'toast');
      t.textContent = 'Something went wrong. Try again.';
      document.body.appendChild(t);
    }, 50);
    expect(await res).toEqual({ ok: false, reason: 'unverified' });
  });

  it('refuses menu items naming a different account', async () => {
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div role="menu" id="m"><div role="menuitem">Block @hottakeharry2</div><div role="menuitem">Mute @someone</div></div>',
    );
    const menu = document.getElementById('m')!;
    expect(matchMenuItem(menu, 'block', 'hottakeharry')).toBeNull();
    expect(matchMenuItem(menu, 'mute', 'hottakeharry')).toBeNull();
    menu.remove();
  });
});
