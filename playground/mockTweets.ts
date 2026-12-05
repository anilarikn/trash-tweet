/**
 * Mock posts that mirror the parts of X's markup Trash Tweet relies on
 * (article[data-testid=tweet], User-Name, status permalink with <time>,
 * quoted post as div[role=link], action bar role=group, caret button).
 * Used by the playground and by the tests.
 */

export interface MockTweet {
  id: string;
  name: string;
  handle: string;
  text: string;
  time?: string;
  image?: string; // data URI or url
  imageHeight?: number;
  quote?: { id: string; name: string; handle: string; text: string; image?: string };
  repostedBy?: { name: string; handle: string };
  avatar?: string;
}

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const ICON = {
  reply: 'M1.751 10c0-4.42 3.584-8 8.005-8h4.366c4.49 0 7.501 3.58 7.501 8 0 4.42-3.01 8-7.5 8h-.072L8.5 21.5V18H9.756c-4.421 0-8.005-3.58-8.005-8z',
  retweet: 'M4.5 3.88l4.432 4.14-1.364 1.46L5.5 7.55V16c0 1.1.896 2 2 2H13v2H7.5c-2.209 0-4-1.79-4-4V7.55L1.432 9.48.068 8.02 4.5 3.88zM16.5 6H11V4h5.5c2.209 0 4 1.79 4 4v8.45l2.068-1.93 1.364 1.46-4.432 4.14-4.432-4.14 1.364-1.46 2.068 1.93V8c0-1.1-.896-2-2-2z',
  like: 'M16.697 5.5c-1.222-.06-2.679.51-3.89 2.16l-.805 1.09-.806-1.09C9.984 6.01 8.526 5.44 7.304 5.5c-1.243.07-2.349.78-2.91 1.91-.552 1.12-.633 2.78.479 4.82 1.074 1.97 3.257 4.27 7.129 6.61 3.87-2.34 6.052-4.64 7.126-6.61 1.111-2.04 1.03-3.7.477-4.82-.561-1.13-1.666-1.84-2.908-1.91z',
  views: 'M8.75 21V3h2v18h-2zM18 21V8.5h2V21h-2zM4 21l.004-10h2L6 21H4zm9.248 0v-7h2v7h-2z',
  bookmark: 'M4 4.5C4 3.12 5.119 2 6.5 2h11C18.881 2 20 3.12 20 4.5v18.44l-8-5.71-8 5.71V4.5z',
  share: 'M12 2.59l5.7 5.7-1.41 1.42L13 6.41V16h-2V6.41l-3.3 3.3-1.41-1.42L12 2.59zM21 15l-.02 3.51c0 1.38-1.12 2.49-2.5 2.49H5.5C4.11 21 3 19.88 3 18.5V15h2v3.5c0 .28.22.5.5.5h12.98c.28 0 .5-.22.5-.5L19 15h2z',
  more: 'M3 12c0-1.1.9-2 2-2s2 .9 2 2-.9 2-2 2-2-.9-2-2zm9 2c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm7 0c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2z',
};

const svg = (d: string, fill = false) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" class="mx-icon"><path d="${d}" ${fill ? '' : 'fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"'}/></svg>`;

function actionBar(t: MockTweet): string {
  const btn = (testid: string, icon: string, count = '') =>
    `<div class="mx-act"><button type="button" class="mx-btn" data-testid="${testid}" aria-label="${testid}">${svg(icon)}<span>${count}</span></button></div>`;
  return `<div role="group" class="mx-actions" aria-label="Post actions">
    ${btn('reply', ICON.reply, '12')}
    ${btn('retweet', ICON.retweet, '4')}
    ${btn('like', ICON.like, '87')}
    <div class="mx-act"><a class="mx-btn" href="/${t.handle}/status/${t.id}/analytics" aria-label="views">${svg(ICON.views)}<span>2.1K</span></a></div>
    <div class="mx-act mx-right">${btn('bookmark', ICON.bookmark)}<button type="button" class="mx-btn" aria-label="Share post">${svg(ICON.share)}</button></div>
  </div>`;
}

export function avatarFor(name: string, hue: number): string {
  const initials = name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  const s = `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},70%,55%)"/><stop offset="1" stop-color="hsl(${(hue + 40) % 360},70%,40%)"/></linearGradient></defs><rect width="80" height="80" fill="url(#g)"/><text x="40" y="50" font-family="Helvetica,Arial" font-size="30" font-weight="700" fill="white" text-anchor="middle">${initials}</text></svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(s);
}

export function sceneImage(hue: number, w = 1200, h = 675): string {
  const s = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 1200 675"><defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="hsl(${hue},70%,62%)"/><stop offset="1" stop-color="hsl(${(hue + 30) % 360},80%,82%)"/></linearGradient></defs><rect width="1200" height="675" fill="url(#sky)"/><circle cx="880" cy="230" r="90" fill="hsl(${(hue + 50) % 360},95%,88%)"/><path d="M0 470 L180 330 L320 430 L520 250 L760 460 L940 340 L1200 480 V675 H0Z" fill="hsl(${(hue + 200) % 360},30%,30%)"/><path d="M0 560 L240 450 L470 540 L700 430 L960 560 L1200 500 V675 H0Z" fill="hsl(${(hue + 200) % 360},35%,18%)"/></svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(s);
}

function userName(name: string, handle: string, permalink: string | null, time: string) {
  const stamp = permalink
    ? `<a href="${permalink}" class="mx-time"><time datetime="2026-12-04T10:00:00.000Z">${time}</time></a>`
    : `<span class="mx-time"><time datetime="2026-12-04T10:00:00.000Z">${time}</time></span>`;
  return `<div data-testid="User-Name" class="mx-user">
    <a href="/${handle}" class="mx-name"><span>${esc(name)}</span></a>
    <a href="/${handle}" class="mx-handle" tabindex="-1"><span>@${handle}</span></a>
    <span class="mx-dot">·</span>${stamp}
  </div>`;
}

export function tweetHTML(t: MockTweet): string {
  const repost = t.repostedBy
    ? `<a href="/${t.repostedBy.handle}" class="mx-social"><span data-testid="socialContext">${esc(t.repostedBy.name)} reposted</span></a>`
    : '';
  const img = t.image
    ? `<div class="mx-media" data-testid="tweetPhoto" style="height:${t.imageHeight ?? 280}px"><img alt="" src="${t.image}"></div>`
    : '';
  const quote = t.quote
    ? `<div role="link" tabindex="0" class="mx-quote">
        ${userName(t.quote.name, t.quote.handle, null, '1d')}
        <div data-testid="tweetText" class="mx-text">${esc(t.quote.text)}</div>
        ${t.quote.image ? `<div class="mx-media mx-media-q"><img alt="" src="${t.quote.image}"></div>` : ''}
        <a href="/${t.quote.handle}/status/${t.quote.id}" class="mx-hidden-link" tabindex="-1">quoted</a>
      </div>`
    : '';
  return `<div data-testid="cellInnerDiv" class="mx-cell"><div class="mx-cell-inner">
    <article data-testid="tweet" role="article" tabindex="0" class="mx-tweet">
      ${repost}
      <div class="mx-row">
        <div class="mx-avatar"><img alt="" src="${t.avatar ?? avatarFor(t.name, 200)}"></div>
        <div class="mx-body">
          <div class="mx-head">${userName(t.name, t.handle, `/${t.handle}/status/${t.id}`, t.time ?? '2h')}
            <button type="button" class="mx-btn mx-caret" data-testid="caret" aria-label="More">${svg(ICON.more, true)}</button>
          </div>
          <div data-testid="tweetText" class="mx-text">${esc(t.text)}</div>
          ${img}${quote}
          ${actionBar(t)}
        </div>
      </div>
    </article>
  </div></div>`;
}

export const SAMPLE_TWEETS: MockTweet[] = [
  {
    id: '1864000000000000001',
    name: 'Hot Take Harry',
    handle: 'hottakeharry',
    text: 'Unpopular opinion: tabs are better than spaces, dark mode is overrated, and anyone who disagrees has simply not thought about it as hard as I have. Ratio me, cowards. 🔥',
    avatar: avatarFor('Hot Take Harry', 18),
  },
  {
    id: '1864000000000000002',
    name: 'Daily Landscapes',
    handle: 'dailyscapes',
    text: 'Sunset over the ridge tonight. No filter, just vibes.',
    image: sceneImage(260),
    imageHeight: 300,
    avatar: avatarFor('Daily Landscapes', 150),
  },
  {
    id: '1864000000000000003',
    name: 'Reply Guy',
    handle: 'replyguy_9000',
    text: 'Actually, if you read the paper (which I did not), you would know this is wrong.',
    quote: {
      id: '1864000000000000099',
      name: 'Science Daily',
      handle: 'sciencedaily',
      text: 'New study finds that people who read the whole article before replying are 400% more pleasant to talk to.',
    },
    avatar: avatarFor('Reply Guy', 330),
  },
  {
    id: '1864000000000000004',
    name: 'Crypto Moonboy',
    handle: 'moonboy',
    text: 'gm. 100x incoming. not financial advice. (it is)',
    repostedBy: { name: 'Your Friend', handle: 'yourfriend' },
    avatar: avatarFor('Crypto Moonboy', 45),
  },
  {
    id: '1864000000000000005',
    name: 'Thread Lord',
    handle: 'threadlord',
    text: 'A thread on why every thread should be a blog post instead 🧵 1/47\n\nFirst, let me explain what a thread is. A thread is a series of posts. It is not a blog post. A blog post is a single post that is long. This post is long. Therefore this post is a blog post, which means this thread is self-refuting, which is exactly my point. Let me know your thoughts below, and remember to like, repost and subscribe for part two where I explain the concept of a sentence.',
    avatar: avatarFor('Thread Lord', 95),
  },
];
