import { playEffectSound } from '../effects/sound';
import { playEffect } from '../effects';
import {
  addHiddenId,
  DEFAULT_SETTINGS,
  incrementStats,
  loadHiddenIds,
  loadSettings,
  onHiddenChanged,
  onSettingsChanged,
  removeHiddenId,
  type Settings,
} from '../shared/settings';
import { startInjector, type Injector } from '../x/injector';
import { performNativeAction, type NativeKind } from '../x/nativeActions';
import { collapseTarget, getTweetInfo, SEL } from '../x/selectors';
import { confirmAction, showActionMenu, toast } from '../x/ui';
import { TweetActionController } from './controller';

const HIDDEN_CLASS = 'bb-hidden';

/** Smoothly collapse a burned post's slot, then remove it from layout. */
export function collapse(article: HTMLElement, animate = true) {
  const target = collapseTarget(article);
  if (target.classList.contains(HIDDEN_CLASS)) return;
  if (!animate || typeof target.animate !== 'function') {
    target.classList.add(HIDDEN_CLASS);
    return;
  }
  const h = target.getBoundingClientRect().height;
  target.style.overflow = 'hidden';
  const anim = target.animate([{ height: `${h}px`, opacity: 1 }, { height: '0px', opacity: 0 }], {
    duration: 320,
    easing: 'cubic-bezier(.4,0,.2,1)',
  });
  const end = () => {
    target.style.overflow = '';
    target.classList.add(HIDDEN_CLASS);
  };
  anim.onfinish = end;
  anim.oncancel = end;
}

export function uncollapse(article: HTMLElement) {
  const target = collapseTarget(article);
  target.classList.remove(HIDDEN_CLASS);
  article.style.visibility = '';
}

export interface AppOptions {
  /** Replace the X native action (playground uses the real one against a fake X). */
  native?: typeof performNativeAction;
}

/** Wires settings, injector and controller together for a page. */
export async function startTrashTweet(options: AppOptions = {}) {
  let settings: Settings = { ...DEFAULT_SETTINGS };
  try {
    settings = await loadSettings();
  } catch {
    /* use defaults */
  }
  let hidden = new Set(await loadHiddenIds().catch(() => [] as string[]));

  const controller = new TweetActionController({
    getSettings: () => settings,
    play: playEffect,
    native: (a, k: NativeKind, h) => (options.native ?? performNativeAction)(a, k, h),
    chooseAction: (at, handle, effect) => showActionMenu(at.x, at.y, handle, effect),
    confirm: (at, kind, handle) => confirmAction(at.x, at.y, kind, handle),
    collapse: (a) => collapse(a),
    uncollapse,
    persistHidden: async (id) => {
      hidden.add(id);
      await addHiddenId(id);
    },
    unpersistHidden: async (id) => {
      hidden.delete(id);
      await removeHiddenId(id);
    },
    addStats: incrementStats,
    toast,
    sound: playEffectSound,
  });

  let injector: Injector | null = null;
  let altListening = false;

  const onAltClick = (e: MouseEvent) => {
    if (!e.altKey || e.button !== 0 || !settings.enabled) return;
    const article = (e.target as Element | null)?.closest?.<HTMLElement>(SEL.tweet);
    if (!article) return;
    e.preventDefault();
    e.stopPropagation();
    void controller.trigger(article, getTweetInfo(article), { x: e.clientX, y: e.clientY });
  };

  const start = () => {
    if (injector) return;
    injector = startInjector({
      onBurn: (a, info, origin) => void controller.trigger(a, info, origin),
      onMenu: async (a, info, at) => {
        if (controller.isBusy(a) || !settings.enabled) return;
        const picked = await showActionMenu(at.x, at.y, info.author, settings.effect);
        if (picked) void controller.trigger(a, info, at, picked);
      },
      onSeen: (a, info) => {
        if (info.id && hidden.has(info.id)) collapse(a, false);
      },
    });
    document.addEventListener('click', onAltClick, true);
    altListening = true;
  };
  const stop = () => {
    injector?.stop();
    injector = null;
    if (altListening) document.removeEventListener('click', onAltClick, true);
    altListening = false;
  };

  onSettingsChanged((s) => {
    settings = s;
    if (s.enabled) start();
    else stop();
  });
  onHiddenChanged((ids) => {
    const next = new Set(ids);
    // Restored from the popup: bring back posts that are no longer hidden.
    document.querySelectorAll<HTMLElement>(SEL.tweet).forEach((a) => {
      const id = getTweetInfo(a).id;
      if (id && hidden.has(id) && !next.has(id)) uncollapse(a);
    });
    hidden = next;
  });

  if (settings.enabled) start();
  return { controller, stop };
}
