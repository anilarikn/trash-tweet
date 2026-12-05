/**
 * X (Twitter) DOM knowledge, kept in one place. Everything here is
 * best-effort against X's markup and is expected to need updates when X
 * changes; the rest of the extension only consumes these helpers.
 */

export const SEL = {
  tweet: 'article[data-testid="tweet"]',
  userName: '[data-testid="User-Name"]',
  socialContext: '[data-testid="socialContext"]',
  caret: '[data-testid="caret"]',
  reply: '[data-testid="reply"]',
  cell: '[data-testid="cellInnerDiv"]',
  menu: '[role="menu"]',
  menuItem: '[role="menuitem"]',
  confirm: '[data-testid="confirmationSheetConfirm"]',
  confirmDialog: '[data-testid="confirmationSheetDialog"]',
  toast: '[data-testid="toast"]',
} as const;

const STATUS_RE = /^\/([A-Za-z0-9_]{1,15})\/status\/(\d+)/;
const HANDLE_RE = /^@?([A-Za-z0-9_]{1,15})$/;

export interface TweetInfo {
  id: string | null;
  /** Handle (without @) of the account that wrote the post. null when ambiguous. */
  author: string | null;
  isRepost: boolean;
  repostedBy: string | null;
}

/** True if `node` sits inside a quoted post card (or nested post) of `article`. */
function isInsideQuote(node: Element, article: Element): boolean {
  let el: Element | null = node.parentElement;
  while (el && el !== article) {
    if (el.matches('div[role="link"], article')) return true;
    el = el.parentElement;
  }
  return false;
}

function own<T extends Element>(article: Element, selector: string): T[] {
  return Array.from(article.querySelectorAll<T>(selector)).filter((n) => !isInsideQuote(n, article));
}

function pathOf(a: HTMLAnchorElement): string {
  const href = a.getAttribute('href') ?? '';
  try {
    return new URL(href, 'https://x.com').pathname;
  } catch {
    return href;
  }
}

function handleFromUserName(article: Element): string | null {
  const box = own<HTMLElement>(article, SEL.userName)[0];
  if (!box) return null;
  for (const span of Array.from(box.querySelectorAll('span'))) {
    const text = span.textContent?.trim() ?? '';
    if (text.startsWith('@') && span.children.length === 0) {
      const m = text.match(HANDLE_RE);
      if (m) return m[1];
    }
  }
  for (const a of Array.from(box.querySelectorAll<HTMLAnchorElement>('a[href]'))) {
    const m = pathOf(a).match(/^\/([A-Za-z0-9_]{1,15})\/?$/);
    if (m) return m[1];
  }
  return null;
}

export function getTweetInfo(article: Element): TweetInfo {
  let id: string | null = null;
  let permalinkAuthor: string | null = null;

  const anchors = own<HTMLAnchorElement>(article, 'a[href*="/status/"]');
  // The permalink is the status link wrapping the timestamp.
  const permalink = anchors.find((a) => a.querySelector('time')) ?? anchors.find((a) => STATUS_RE.test(pathOf(a)));
  if (permalink) {
    const m = pathOf(permalink).match(STATUS_RE);
    if (m) {
      permalinkAuthor = m[1];
      id = m[2];
    }
  }

  const nameAuthor = handleFromUserName(article);
  let author: string | null = permalinkAuthor ?? nameAuthor;
  // If the two sources disagree we can't be sure who wrote it: refuse to guess.
  if (permalinkAuthor && nameAuthor && permalinkAuthor.toLowerCase() !== nameAuthor.toLowerCase()) {
    author = null;
  }

  const ctx = own<HTMLElement>(article, SEL.socialContext)[0];
  let repostedBy: string | null = null;
  if (ctx) {
    const a = ctx.closest('a[href]') ?? ctx.querySelector('a[href]');
    const m = a ? pathOf(a as HTMLAnchorElement).match(/^\/([A-Za-z0-9_]{1,15})\/?$/) : null;
    repostedBy = m ? m[1] : null;
  }
  // Social context also labels pins and "liked" posts; treat it as a repost only
  // when it names a different account than the author.
  const isRepost = !!repostedBy && !!author && repostedBy.toLowerCase() !== author.toLowerCase();

  return { id, author, isRepost, repostedBy: isRepost ? repostedBy : null };
}

/** The post's own action bar (reply / repost / like …), never a quoted post's. */
export function findActionBar(article: Element): HTMLElement | null {
  for (const g of own<HTMLElement>(article, '[role="group"]')) {
    if (g.querySelector(SEL.reply)) return g;
  }
  return null;
}

export function findCaret(article: Element): HTMLElement | null {
  return own<HTMLElement>(article, SEL.caret)[0] ?? null;
}

/** The element to collapse when hiding a post: its timeline cell when present. */
export function collapseTarget(article: HTMLElement): HTMLElement {
  const cell = article.closest<HTMLElement>(SEL.cell);
  const child = cell?.firstElementChild as HTMLElement | null;
  return child ?? article;
}
