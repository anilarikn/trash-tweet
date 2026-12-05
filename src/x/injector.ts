import { t } from '../shared/i18n';
import { FLAME_PATH } from '../shared/icon';
import { findActionBar, getTweetInfo, SEL, type TweetInfo } from './selectors';

/**
 * Watches the timeline with a single batched MutationObserver and adds one
 * flame button to each post's action bar. No polling: work happens only when
 * X mutates the DOM, and is coalesced to one pass per animation frame.
 */

export interface InjectorHooks {
  onBurn(article: HTMLElement, info: TweetInfo, origin: { x: number; y: number }): void;
  onMenu(article: HTMLElement, info: TweetInfo, at: { x: number; y: number }): void;
  /** Called for every post seen, so persisted-hidden posts can be collapsed. */
  onSeen?(article: HTMLElement, info: TweetInfo): void;
}

const BTN_CLASS = 'bb-action';

function buttonFor(article: HTMLElement, hooks: InjectorHooks): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = BTN_CLASS;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'bb-btn';
  btn.setAttribute('aria-label', t('burnButtonLabel'));
  btn.title = t('burnButtonLabel');
  btn.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${FLAME_PATH}"/></svg>`;
  const center = () => {
    const r = btn.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    hooks.onBurn(article, getTweetInfo(article), center());
  });
  btn.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    hooks.onMenu(article, getTweetInfo(article), { x: e.clientX, y: e.clientY });
  });
  // Keep X's own handlers (open post, hover cards) from seeing our presses.
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'keydown'] as const) {
    btn.addEventListener(type, (e) => e.stopPropagation());
  }
  wrap.appendChild(btn);
  return wrap;
}

/** Adds the button to one post if needed. Returns true if a button was inserted. */
export function processArticle(article: HTMLElement, hooks: InjectorHooks): boolean {
  hooks.onSeen?.(article, getTweetInfo(article));
  const bar = findActionBar(article);
  if (!bar) return false;
  if (bar.querySelector(`:scope > .${BTN_CLASS}`)) return false;
  // Theme: borrow the color X uses for its own action icons.
  const reply = bar.querySelector<HTMLElement>(SEL.reply);
  const color = reply ? getComputedStyle(reply).color : '';
  const wrap = buttonFor(article, hooks);
  if (color) wrap.style.setProperty('--bb-icon', color);
  // Sit just before the bookmark/share cluster at the end of the bar.
  const last = bar.lastElementChild;
  bar.insertBefore(wrap, last && bar.children.length > 2 ? last : null);
  return true;
}

export interface Injector {
  stop(): void;
  rescan(): void;
}

export function startInjector(hooks: InjectorHooks, root: Node = document.body): Injector {
  const pending = new Set<HTMLElement>();
  let scheduled = 0;

  const flush = () => {
    scheduled = 0;
    for (const a of pending) if (a.isConnected) processArticle(a, hooks);
    pending.clear();
  };
  const queue = (a: HTMLElement) => {
    pending.add(a);
    if (!scheduled) scheduled = requestAnimationFrame(flush);
  };
  const collect = (node: Node) => {
    if (!(node instanceof Element)) return;
    if (node.matches(SEL.tweet)) queue(node as HTMLElement);
    else {
      const closest = node.closest<HTMLElement>(SEL.tweet);
      if (closest) queue(closest);
      else node.querySelectorAll<HTMLElement>(SEL.tweet).forEach(queue);
    }
  };

  const obs = new MutationObserver((records) => {
    for (const r of records) {
      // Re-check posts whose action bar X re-rendered (could have dropped our button).
      if (r.target instanceof Element && r.removedNodes.length) {
        const a = r.target.closest<HTMLElement>(SEL.tweet);
        if (a) queue(a);
      }
      r.addedNodes.forEach(collect);
    }
  });
  obs.observe(root, { childList: true, subtree: true });

  const rescan = () => (root as ParentNode).querySelectorAll?.<HTMLElement>(SEL.tweet).forEach(queue);
  // Buttons left by a previous instance (extension reloaded) have dead handlers.
  document.querySelectorAll(`.${BTN_CLASS}`).forEach((n) => n.remove());
  rescan();

  return {
    rescan,
    stop() {
      obs.disconnect();
      if (scheduled) cancelAnimationFrame(scheduled);
      pending.clear();
      document.querySelectorAll(`.${BTN_CLASS}`).forEach((n) => n.remove());
    },
  };
}
