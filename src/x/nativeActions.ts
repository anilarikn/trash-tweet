import { findCaret, SEL } from './selectors';

/**
 * Block / mute through X's own UI: open the post's "More" menu, pick the item
 * that names the exact author, confirm, then verify. Every wait is bounded,
 * and nothing is reported as done unless X's UI confirms it.
 */

export type NativeKind = 'block' | 'mute';
export type NativeFailure =
  | 'no-caret'
  | 'no-menu'
  | 'no-item'
  | 'already'
  | 'no-confirm'
  | 'unverified'
  | 'disconnected';
export type NativeResult = { ok: true } | { ok: false; reason: NativeFailure };

export interface NativeOptions {
  timeoutMs?: number;
}

// "undo" patterns must be checked first: "unblock" contains "block".
// Turkish X says e.g. "engelini kaldır", "engellemeyi kaldır", "sesini aç".
const PATTERNS: Record<
  NativeKind,
  { undo: RegExp; act: RegExp; testIds: string[]; undoTestIds: string[]; done: RegExp }
> = {
  block: {
    undo: /\bunblock\b|engel\S*\s+kald[ıi]r/i,
    act: /\bblock\b|engelle/i,
    testIds: ['block'],
    undoTestIds: ['unblock'],
    done: /\bblocked\b|engellendi|engelledin/i,
  },
  mute: {
    undo: /\bunmute\b|sessiz\S*\s+[çc][ıi]kar|sessize almay[ıi] kald[ıi]r|ses(ini)?\s+a[çc]/i,
    act: /\bmute\b|sessize al/i,
    testIds: ['mute', 'muteLink'],
    undoTestIds: ['unmute', 'unmuteLink'],
    done: /\bmuted\b|sessize al[ıi]nd[ıi]|sessize ald[ıi]n/i,
  },
};

const ERROR_TOAST = /went wrong|try again|couldn.t|bir (şeyler|hata)|tekrar dene|yap[ıi]lamad[ıi]/i;

/** Resolve as soon as `probe` returns a value, or with null after the timeout. */
export function waitFor<T>(probe: () => T | null | undefined, timeoutMs: number): Promise<T | null> {
  return new Promise((resolve) => {
    const first = probe();
    if (first) return resolve(first);
    let done = false;
    const finish = (v: T | null) => {
      if (done) return;
      done = true;
      obs.disconnect();
      clearTimeout(timer);
      resolve(v);
    };
    const obs = new MutationObserver(() => {
      const v = probe();
      if (v) finish(v);
    });
    obs.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
    const timer = setTimeout(() => finish(probe() ?? null), timeoutMs);
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function mentionsHandle(el: Element, handle: string): boolean {
  const text = (el.textContent ?? '').toLowerCase();
  const h = '@' + handle.toLowerCase();
  const i = text.indexOf(h);
  if (i < 0) return false;
  // Ensure "@bob" doesn't match "@bobby".
  const next = text.charAt(i + h.length);
  return !/[a-z0-9_]/.test(next);
}

export type ItemMatch = { el: HTMLElement; state: 'act' | 'undo' } | null;

export function matchMenuItem(menu: Element, kind: NativeKind, handle: string): ItemMatch {
  const p = PATTERNS[kind];
  for (const item of Array.from(menu.querySelectorAll<HTMLElement>(SEL.menuItem))) {
    if (!mentionsHandle(item, handle)) continue;
    const text = item.textContent ?? '';
    const tid = item.getAttribute('data-testid') ?? '';
    if (p.undoTestIds.includes(tid) || p.undo.test(text)) return { el: item, state: 'undo' };
    if (p.testIds.includes(tid) || p.act.test(text)) return { el: item, state: 'act' };
  }
  return null;
}

function openMenu(): HTMLElement | null {
  const menus = document.querySelectorAll<HTMLElement>(SEL.menu);
  return menus[menus.length - 1] ?? null;
}

async function closeMenu() {
  const menu = openMenu();
  if (!menu) return;
  const esc = { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true };
  (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', esc));
  menu.dispatchEvent(new KeyboardEvent('keydown', esc));
  await waitFor(() => (openMenu() ? null : true), 600);
}

async function readMenuState(article: HTMLElement, kind: NativeKind, handle: string, timeout: number) {
  const caret = findCaret(article);
  if (!caret || !article.isConnected) return null;
  caret.click();
  const menu = await waitFor(openMenu, timeout);
  if (!menu) return null;
  const match = matchMenuItem(menu, kind, handle);
  await closeMenu();
  return match?.state ?? null;
}

export async function performNativeAction(
  article: HTMLElement,
  kind: NativeKind,
  handle: string,
  opts: NativeOptions = {},
): Promise<NativeResult> {
  const timeout = opts.timeoutMs ?? 2000;
  if (!article.isConnected) return { ok: false, reason: 'disconnected' };
  const caret = findCaret(article);
  if (!caret) return { ok: false, reason: 'no-caret' };

  await closeMenu(); // never act on a stale menu
  caret.click();
  const menu = await waitFor(openMenu, timeout);
  if (!menu) return { ok: false, reason: 'no-menu' };

  const match = matchMenuItem(menu, kind, handle);
  if (!match) {
    await closeMenu();
    return { ok: false, reason: 'no-item' };
  }
  if (match.state === 'undo') {
    await closeMenu();
    return { ok: false, reason: 'already' };
  }
  // Toasts already on screen must not count as the result of this action.
  const before = new Set(Array.from(document.querySelectorAll(SEL.toast)));
  match.el.click();

  let sheetClosed = false;
  if (kind === 'block') {
    const confirm = await waitFor(() => document.querySelector<HTMLElement>(SEL.confirm), timeout);
    if (!confirm) {
      await closeMenu();
      return { ok: false, reason: 'no-confirm' };
    }
    confirm.click();
    sheetClosed = !!(await waitFor(() => (document.querySelector(SEL.confirm) ? null : true), timeout));
  }

  return verify(article, kind, handle, timeout, before, sheetClosed);
}

/**
 * Decide whether X applied the action. X has several ways of showing success:
 * a toast (with or without the handle, in any language), removing the post
 * from the timeline, or flipping the menu item to its undo form. Only a clear
 * signal of failure (an error toast, or the menu still offering the action)
 * is reported as a failure.
 */
async function verify(
  article: HTMLElement,
  kind: NativeKind,
  handle: string,
  timeout: number,
  before: Set<Element>,
  sheetClosed: boolean,
): Promise<NativeResult> {
  const p = PATTERNS[kind];
  const cell = article.closest('[data-testid="cellInnerDiv"]') ?? article;
  const gone = () => !article.isConnected || !cell.isConnected;

  const signal = await waitFor<'ok' | 'error'>(() => {
    for (const n of Array.from(document.querySelectorAll(SEL.toast))) {
      if (before.has(n)) continue;
      const text = n.textContent ?? '';
      if (ERROR_TOAST.test(text)) return 'error';
      if (mentionsHandle(n, handle) || p.done.test(text)) return 'ok';
    }
    return gone() ? 'ok' : null;
  }, 1500);
  if (signal === 'ok') return { ok: true };
  if (signal === 'error') return { ok: false, reason: 'unverified' };

  await sleep(250);
  if (gone()) return { ok: true };
  const state = await readMenuState(article, kind, handle, timeout);
  if (state === 'undo' || gone()) return { ok: true };
  if (state === 'act') return { ok: false, reason: 'unverified' };
  // Menu could not be read again. For block, X's confirmation sheet was
  // accepted and closed, which only happens when X takes the action.
  return kind === 'block' && sheetClosed ? { ok: true } : { ok: false, reason: 'unverified' };
}