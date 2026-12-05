import { afterEach, describe, expect, it, vi } from 'vitest';
import { tweetHTML } from '../playground/mockTweets';
import { processArticle, startInjector, type Injector } from '../src/x/injector';
import { mountTweets } from './helpers';

const hooks = () => ({ onBurn: vi.fn(), onMenu: vi.fn(), onSeen: vi.fn() });
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r(null)));

describe('flame button injection', () => {
  let injector: Injector | null = null;
  afterEach(() => injector?.stop());

  it('inserts exactly one button per post, even when processed repeatedly', () => {
    const [a] = mountTweets();
    const h = hooks();
    expect(processArticle(a, h)).toBe(true);
    expect(processArticle(a, h)).toBe(false);
    expect(processArticle(a, h)).toBe(false);
    expect(a.querySelectorAll('.bb-btn')).toHaveLength(1);
  });

  it('never injects into a quoted post', () => {
    const articles = mountTweets();
    articles.forEach((a) => processArticle(a, hooks()));
    expect(document.querySelectorAll('[role="link"] .bb-btn')).toHaveLength(0);
    expect(document.querySelectorAll('.bb-btn')).toHaveLength(articles.length);
  });

  it('handles infinite scroll and re-renders via the observer without duplicates', async () => {
    mountTweets();
    injector = startInjector(hooks());
    await nextFrame();
    const timeline = document.getElementById('timeline')!;
    timeline.insertAdjacentHTML('beforeend', tweetHTML({ id: '77', name: 'New', handle: 'newbie', text: 'hi' }));
    await nextFrame();
    expect(document.querySelectorAll('article').length).toBe(document.querySelectorAll('.bb-btn').length);

    // X re-renders an action bar and drops our node: it should come back once.
    const bar = document.querySelector('article [role="group"]')!;
    bar.querySelector('.bb-action')!.remove();
    await nextFrame();
    expect(bar.querySelectorAll('.bb-action')).toHaveLength(1);
  });

  it('click and right-click call the hooks with the right post and stop propagation', () => {
    const [a] = mountTweets();
    const h = hooks();
    processArticle(a, h);
    const outer = vi.fn();
    a.addEventListener('click', outer);
    a.querySelector<HTMLElement>('.bb-btn')!.click();
    expect(h.onBurn).toHaveBeenCalledWith(a, expect.objectContaining({ author: 'hottakeharry' }), expect.any(Object));
    expect(outer).not.toHaveBeenCalled();
    a.querySelector('.bb-btn')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(h.onMenu).toHaveBeenCalledTimes(1);
  });

  it('stop() removes every button and disconnects', async () => {
    mountTweets();
    injector = startInjector(hooks());
    await nextFrame();
    injector.stop();
    injector = null;
    expect(document.querySelectorAll('.bb-btn')).toHaveLength(0);
  });
});
