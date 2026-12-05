import { EFFECTS, type ActionKind, type EffectKind } from '../shared/settings';
import { t } from '../shared/i18n';
import { FLAME_PATH, FLAME_CORE_PATH } from '../shared/icon';

/**
 * Small in-page UI: the per-post action menu, the block/mute confirmation and
 * toasts. Styles live in content.css under the .bb- prefix. Global listeners
 * exist only while a popover is open.
 */

let closeOpen: (() => void) | null = null;

function place(el: HTMLElement, x: number, y: number) {
  document.documentElement.appendChild(el);
  // offset* ignores the entry animation's transform; clientWidth excludes the scrollbar.
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  const vw = document.documentElement.clientWidth || innerWidth;
  const vh = document.documentElement.clientHeight || innerHeight;
  const left = Math.min(Math.max(8, x), vw - w - 8);
  const top = y + h + 8 > vh ? Math.max(8, y - h) : y;
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
}

function popover<T>(build: (root: HTMLElement, done: (v: T | null) => void) => void, x: number, y: number): Promise<T | null> {
  closeOpen?.();
  return new Promise((resolve) => {
    const root = document.createElement('div');
    root.className = 'bb-pop';
    root.setAttribute('role', 'dialog');
    let settled = false;
    const done = (v: T | null) => {
      if (settled) return;
      settled = true;
      closeOpen = null;
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      removeEventListener('scroll', onScroll, true);
      removeEventListener('resize', onScroll);
      root.classList.add('bb-pop-out');
      setTimeout(() => root.remove(), 120);
      resolve(v);
    };
    const onDown = (e: Event) => {
      if (!root.contains(e.target as Node)) done(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        done(null);
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const items = Array.from(root.querySelectorAll<HTMLElement>('button'));
        const i = items.indexOf(document.activeElement as HTMLElement);
        const n = items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length];
        n?.focus();
        e.preventDefault();
      }
    };
    const onScroll = () => done(null);
    build(root, done);
    place(root, x, y);
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    addEventListener('scroll', onScroll, { capture: true, passive: true });
    addEventListener('resize', onScroll, { passive: true });
    closeOpen = () => done(null);
    root.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  });
}

const flameSvg = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${FLAME_PATH}" fill="currentColor"/><path d="${FLAME_CORE_PATH}" fill="#ffd27a"/></svg>`;

const EFFECT_ICON: Record<EffectKind, string> = { fire: '🔥', shred: '✂️', bomb: '💣' };
const EFFECT_LABEL: Record<EffectKind, string> = { fire: 'effectFire', shred: 'effectShred', bomb: 'effectBomb' };

export interface MenuChoice {
  action: ActionKind;
  effect: EffectKind;
}

/**
 * Per-post menu: pick an effect (preselected from settings) and an action.
 * Resolves with both, or null if dismissed.
 */
export function showActionMenu(x: number, y: number, handle: string | null, effect: EffectKind = 'fire'): Promise<MenuChoice | null> {
  return popover<MenuChoice>((root, done) => {
    root.classList.add('bb-menu');
    const head = document.createElement('div');
    head.className = 'bb-pop-head';
    head.innerHTML = flameSvg;
    head.append(t('menuTitle'));
    root.appendChild(head);

    let current = effect;
    const fx = document.createElement('div');
    fx.className = 'bb-fx';
    fx.setAttribute('role', 'radiogroup');
    fx.setAttribute('aria-label', t('effect'));
    const chips = EFFECTS.map((kind) => {
      const c = document.createElement('button');
      c.type = 'button';
      c.className = 'bb-fx-chip';
      c.dataset.effect = kind;
      c.setAttribute('role', 'radio');
      c.title = t(EFFECT_LABEL[kind]);
      c.setAttribute('aria-label', t(EFFECT_LABEL[kind]));
      c.textContent = EFFECT_ICON[kind];
      c.addEventListener('click', (e) => {
        e.stopPropagation();
        current = kind;
        sync();
      });
      fx.appendChild(c);
      return c;
    });
    const sync = () =>
      chips.forEach((c) => c.setAttribute('aria-checked', String(c.dataset.effect === current)));
    sync();
    root.appendChild(fx);

    const items: [ActionKind, string, boolean][] = [
      ['hide', t('menuHide'), true],
      ['mute', handle ? t('menuMute', handle) : t('actionMute'), !!handle],
      ['block', handle ? t('menuBlock', handle) : t('actionBlock'), !!handle],
      ['animate', t('menuAnimate'), true],
    ];
    for (const [kind, label, enabled] of items) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `bb-item bb-item-${kind}`;
      b.textContent = label;
      b.disabled = !enabled;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        done({ action: kind, effect: current });
      });
      root.appendChild(b);
    }
    // Focus the first action, not the effect chips.
    queueMicrotask(() => root.querySelector<HTMLElement>('.bb-item')?.focus({ preventScroll: true }));
  }, x, y);
}

export function confirmAction(x: number, y: number, kind: 'block' | 'mute', handle: string): Promise<boolean> {
  return popover<boolean>((root, done) => {
    root.classList.add('bb-confirm');
    const title = document.createElement('div');
    title.className = 'bb-pop-title';
    title.textContent = kind === 'block' ? t('confirmBlock', handle) : t('confirmMute', handle);
    const row = document.createElement('div');
    row.className = 'bb-pop-row';
    const yes = document.createElement('button');
    yes.type = 'button';
    yes.className = 'bb-btn-primary';
    yes.innerHTML = flameSvg;
    yes.append(t('confirmYes'));
    const no = document.createElement('button');
    no.type = 'button';
    no.className = 'bb-btn-ghost';
    no.textContent = t('cancel');
    yes.addEventListener('click', (e) => {
      e.stopPropagation();
      done(true);
    });
    no.addEventListener('click', (e) => {
      e.stopPropagation();
      done(false);
    });
    row.append(no, yes);
    root.append(title, row);
  }, x, y).then((v) => v === true);
}

let toastEl: HTMLElement | null = null;
let toastTimer: ReturnType<typeof setTimeout> | undefined;

export function toast(message: string, kind: 'ok' | 'error' = 'ok', action?: { label: string; run: () => void }) {
  toastEl?.remove();
  clearTimeout(toastTimer);
  const el = document.createElement('div');
  el.className = `bb-toast bb-toast-${kind}`;
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.innerHTML = flameSvg;
  const span = document.createElement('span');
  span.textContent = message;
  el.appendChild(span);
  if (action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = action.label;
    b.addEventListener('click', () => {
      action.run();
      el.remove();
    });
    el.appendChild(b);
  }
  document.documentElement.appendChild(el);
  toastEl = el;
  toastTimer = setTimeout(() => {
    el.classList.add('bb-toast-out');
    setTimeout(() => el.remove(), 250);
    if (toastEl === el) toastEl = null;
  }, 4000);
}
