import type { BurnHandle } from '../effects/fire/engine';
import type { EffectOptions } from '../effects';
import { t } from '../shared/i18n';
import type { ActionKind, EffectKind, Settings, Stats } from '../shared/settings';
import type { NativeKind, NativeResult } from '../x/nativeActions';
import type { TweetInfo } from '../x/selectors';

/**
 * Tweet action controller: turns a user gesture into
 *   (choose action/effect) → (confirm) → effect animation → hide / native block/mute.
 * All side effects are injected so the flow can be tested without X or WebGL.
 */

export interface ControllerDeps {
  getSettings(): Settings;
  /** Play a destruction effect (fire, shredder, bomb). */
  play(el: HTMLElement, opts: EffectOptions): BurnHandle;
  native(article: HTMLElement, kind: NativeKind, handle: string): Promise<NativeResult>;
  chooseAction(at: { x: number; y: number }, handle: string | null, effect: EffectKind): Promise<Choice | null>;
  confirm(at: { x: number; y: number }, kind: NativeKind, handle: string): Promise<boolean>;
  collapse(article: HTMLElement): void;
  uncollapse?(article: HTMLElement): void;
  persistHidden(id: string): Promise<void>;
  unpersistHidden?(id: string): Promise<void>;
  addStats(delta: Partial<Stats>): Promise<unknown>;
  toast(msg: string, kind: 'ok' | 'error', action?: { label: string; run: () => void }): void;
  sound(effect: EffectKind, durationMs: number, volume: number): void;
}

/** A per-post choice, e.g. from the right-click menu. Missing fields fall back to settings. */
export interface Choice {
  action?: ActionKind;
  effect?: EffectKind;
}

export type Outcome =
  | { status: 'ignored' }
  | { status: 'cancelled' }
  | { status: 'done'; action: ActionKind }
  | { status: 'failed'; action: ActionKind; reason: string };

export class TweetActionController {
  private busy = new WeakSet<HTMLElement>();

  constructor(private deps: ControllerDeps) {}

  isBusy(article: HTMLElement): boolean {
    return this.busy.has(article);
  }

  async trigger(
    article: HTMLElement,
    info: TweetInfo,
    origin: { x: number; y: number },
    override?: ActionKind | Choice,
  ): Promise<Outcome> {
    const d = this.deps;
    const settings = d.getSettings();
    if (!settings.enabled || this.busy.has(article)) return { status: 'ignored' };
    this.busy.add(article);
    try {
      const choice: Choice = typeof override === 'string' ? { action: override } : override ?? {};
      let effect: EffectKind = choice.effect ?? settings.effect;
      let action = choice.action ?? settings.defaultAction;
      if (action === 'ask') {
        const picked = await d.chooseAction(origin, info.author, effect);
        if (!picked?.action) return { status: 'cancelled' };
        action = picked.action;
        effect = picked.effect ?? effect;
      }

      if (action === 'block' || action === 'mute') {
        if (!info.author) {
          d.toast(t('toastNoAuthor'), 'error');
          return { status: 'failed', action, reason: 'no-author' };
        }
        if (settings.confirmBlockMute && !(await d.confirm(origin, action, info.author))) {
          return { status: 'cancelled' };
        }
      }
      if (!article.isConnected) return { status: 'failed', action, reason: 'disconnected' };

      if (settings.sound) d.sound(effect, settings.durationMs, settings.volume);
      const handle = d.play(article, {
        effect,
        origin,
        durationMs: settings.durationMs,
        intensity: settings.intensity,
      });

      if (action === 'block' || action === 'mute') {
        return await this.runNative(article, info.author!, action, handle);
      }

      const result = await handle.finished;
      if (result !== 'done') return { status: 'failed', action, reason: 'aborted' };

      if (action === 'animate') {
        handle.restore();
        return { status: 'done', action };
      }

      // hide
      d.collapse(article);
      if (info.id) await d.persistHidden(info.id);
      await d.addStats({ burned: 1 });
      d.toast(t('toastHidden'), 'ok', {
        label: t('toastUndo'),
        run: () => {
          d.uncollapse?.(article);
          handle.restore();
          if (info.id) void d.unpersistHidden?.(info.id);
        },
      });
      return { status: 'done', action };
    } finally {
      this.busy.delete(article);
    }
  }

  private async runNative(article: HTMLElement, author: string, kind: NativeKind, handle: BurnHandle): Promise<Outcome> {
    const d = this.deps;
    // Animate first, then act. Running X's menu during the burn let X re-render or
    // remove the post mid-animation, so the user saw a block with no fire.
    const anim = await handle.finished;
    let res: NativeResult;
    if (anim !== 'done' || !article.isConnected) {
      res = { ok: false, reason: 'disconnected' };
    } else {
      try {
        res = await d.native(article, kind, author);
      } catch {
        res = { ok: false, reason: 'unverified' };
      }
    }

    if (!res.ok) {
      handle.restore();
      const key =
        res.reason === 'already'
          ? kind === 'block' ? 'toastAlreadyBlocked' : 'toastAlreadyMuted'
          : kind === 'block' ? 'toastFailBlock' : 'toastFailMute';
      d.toast(t(key, author), 'error');
      return { status: 'failed', action: kind, reason: res.reason };
    }

    if (article.isConnected) d.collapse(article);
    await d.addStats(kind === 'block' ? { burned: 1, blocked: 1 } : { burned: 1, muted: 1 });
    d.toast(t(kind === 'block' ? 'toastBlocked' : 'toastMuted', author), 'ok');
    return { status: 'done', action: kind };
  }
}
