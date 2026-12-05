import { SAMPLE_TWEETS, tweetHTML, type MockTweet } from '../playground/mockTweets';

export function mountTweets(tweets: MockTweet[] = SAMPLE_TWEETS): HTMLElement[] {
  document.body.innerHTML = `<main id="timeline">${tweets.map(tweetHTML).join('')}</main>`;
  return Array.from(document.querySelectorAll<HTMLElement>('article[data-testid="tweet"]'));
}
