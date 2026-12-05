import { beforeEach, describe, expect, it } from 'vitest';
import { tweetHTML } from '../playground/mockTweets';
import { findActionBar, findCaret, getTweetInfo } from '../src/x/selectors';
import { mountTweets } from './helpers';

describe('tweet and author identification', () => {
  let articles: HTMLElement[];
  beforeEach(() => {
    articles = mountTweets();
  });

  it('reads id and author of a plain post', () => {
    expect(getTweetInfo(articles[0])).toEqual({
      id: '1864000000000000001',
      author: 'hottakeharry',
      isRepost: false,
      repostedBy: null,
    });
  });

  it('ignores the quoted post (its permalink, author and action bar)', () => {
    const quoting = articles[2];
    const info = getTweetInfo(quoting);
    expect(info.id).toBe('1864000000000000003');
    expect(info.author).toBe('replyguy_9000');
    expect(findActionBar(quoting)?.closest('[role="link"]')).toBeNull();
    expect(findCaret(quoting)?.closest('[role="link"]')).toBeNull();
  });

  it('attributes a repost to the original author, not the reposter', () => {
    const info = getTweetInfo(articles[3]);
    expect(info.author).toBe('moonboy');
    expect(info.isRepost).toBe(true);
    expect(info.repostedBy).toBe('yourfriend');
  });

  it('refuses to guess when permalink and name header disagree', () => {
    document.body.innerHTML = tweetHTML({ id: '1', name: 'A', handle: 'alice', text: 'x' });
    const a = document.querySelector('article')!;
    a.querySelector('.mx-handle span')!.textContent = '@mallory';
    a.querySelectorAll<HTMLAnchorElement>('[data-testid="User-Name"] a').forEach((l) => {
      if (!l.querySelector('time')) l.setAttribute('href', '/mallory');
    });
    expect(getTweetInfo(a).author).toBeNull();
  });

  it('handles posts without a permalink (e.g. ads) without an id', () => {
    document.body.innerHTML = tweetHTML({ id: '1', name: 'Ad', handle: 'brand', text: 'buy' });
    const a = document.querySelector('article')!;
    a.querySelector('a.mx-time')!.removeAttribute('href');
    a.querySelectorAll('a[href*="/status/"]').forEach((n) => n.remove());
    const info = getTweetInfo(a);
    expect(info.id).toBeNull();
    expect(info.author).toBe('brand');
  });
});
