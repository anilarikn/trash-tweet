import { t, uiLanguage } from '../shared/i18n';
import { FLAME_CORE_PATH, FLAME_PATH } from '../shared/icon';
import {
  clearHiddenIds,
  EFFECTS,
  loadHiddenIds,
  loadSettings,
  loadStats,
  onHiddenChanged,
  onStatsChanged,
  resetStats,
  saveSettings,
  type EffectKind,
  type Intensity,
  type Settings,
  type Stats,
} from '../shared/settings';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Speed presets shown instead of a millisecond slider. */
const SPEEDS = { fast: 1300, normal: 2000, slow: 3000 } as const;
type Speed = keyof typeof SPEEDS;
const speedOf = (ms: number): Speed => (ms < 1650 ? 'fast' : ms < 2500 ? 'normal' : 'slow');

/** Actions offered as the main choice; "animate" stays available in the per-post menu. */
type MainAction = 'hide' | 'mute' | 'block';

function localize() {
  document.documentElement.lang = uiLanguage().split('-')[0];
  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => (el.textContent = t(el.dataset.i18n!)));
  document.querySelectorAll<HTMLElement>('[data-i18n-title]').forEach((el) => {
    el.title = t(el.dataset.i18nTitle!);
    el.setAttribute('aria-label', el.title);
  });
  $('logoOuter').setAttribute('d', FLAME_PATH);
  $('logoCore').setAttribute('d', FLAME_CORE_PATH);
  document.querySelectorAll('.flame-fill').forEach((p) => {
    p.setAttribute('d', FLAME_PATH);
    p.setAttribute('fill', 'currentColor');
  });
  // Radio buttons are named by their visible label.
  document.querySelectorAll<HTMLElement>('[role="radio"]').forEach((b) => b.setAttribute('aria-label', b.textContent!.trim()));
}

let settings: Settings;

function syncRadios(id: string, value: string | null) {
  const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>(`#${id} [role="radio"]`));
  const anyOn = buttons.some((b) => b.dataset.value === value);
  buttons.forEach((b, i) => {
    const on = b.dataset.value === value;
    b.setAttribute('aria-checked', String(on));
    b.tabIndex = on || (!anyOn && i === 0) ? 0 : -1;
  });
}

/** A radiogroup of buttons: click or arrow keys pick a value. */
function bindRadios<T extends string>(id: string, order: readonly T[], get: () => T | null, set: (v: T) => void) {
  const group = $(id);
  group.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[role="radio"]');
    if (b?.dataset.value) set(b.dataset.value as T);
  });
  group.addEventListener('keydown', (e) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const cur = get();
    const i = cur ? order.indexOf(cur) : -1;
    const next = order[Math.min(order.length - 1, Math.max(0, i + step))];
    set(next);
    group.querySelector<HTMLElement>(`[data-value="${next}"]`)?.focus();
  });
}

function render(s: Settings) {
  settings = s;
  document.body.classList.toggle('off', !s.enabled);
  $<HTMLInputElement>('enabled').checked = s.enabled;
  syncRadios('effect', s.effect);
  const ask = s.defaultAction === 'ask';
  const main = s.defaultAction === 'hide' || s.defaultAction === 'mute' || s.defaultAction === 'block' ? s.defaultAction : null;
  syncRadios('action', main);
  $('action').classList.toggle('dim', ask);
  $('askNote').hidden = !ask;
  syncRadios('speed', speedOf(s.durationMs));
  syncRadios('intensity', s.intensity);
  $<HTMLInputElement>('sound').checked = s.sound;
  $<HTMLInputElement>('confirm').checked = s.confirmBlockMute;
  $<HTMLInputElement>('ask').checked = ask;
}

const prevStats: Stats = { burned: -1, blocked: -1, muted: -1 };
function renderStats(s: Stats) {
  const fmt = new Intl.NumberFormat(uiLanguage());
  for (const key of ['burned', 'blocked', 'muted'] as const) {
    const el = $(`stat${key[0].toUpperCase()}${key.slice(1)}`);
    el.textContent = fmt.format(s[key]);
    if (prevStats[key] >= 0 && s[key] > prevStats[key]) {
      el.classList.remove('bump');
      void el.offsetWidth;
      el.classList.add('bump');
    }
    prevStats[key] = s[key];
  }
}

function renderHidden(ids: string[]) {
  $('hiddenCount').textContent = ids.length ? `(${ids.length})` : '';
  $<HTMLButtonElement>('restore').disabled = ids.length === 0;
}

async function update(patch: Partial<Settings>) {
  render(await saveSettings(patch));
}

function bind() {
  const check = (id: string, apply: (on: boolean) => Partial<Settings>) =>
    $<HTMLInputElement>(id).addEventListener('change', (e) => update(apply((e.target as HTMLInputElement).checked)));

  check('enabled', (enabled) => ({ enabled }));
  check('sound', (sound) => ({ sound }));
  check('confirm', (confirmBlockMute) => ({ confirmBlockMute }));
  check('ask', (on) => ({ defaultAction: on ? 'ask' : 'hide' }));

  bindRadios<EffectKind>('effect', EFFECTS, () => settings.effect, (effect) => void update({ effect }));
  bindRadios<MainAction>(
    'action',
    ['hide', 'mute', 'block'],
    () => (['hide', 'mute', 'block'].includes(settings.defaultAction) ? (settings.defaultAction as MainAction) : null),
    (defaultAction) => void update({ defaultAction }),
  );
  bindRadios<Speed>('speed', ['fast', 'normal', 'slow'], () => speedOf(settings.durationMs), (s) => void update({ durationMs: SPEEDS[s] }));
  bindRadios<Intensity>('intensity', ['low', 'medium', 'high'], () => settings.intensity, (intensity) => void update({ intensity }));

  $('restore').addEventListener('click', async () => {
    await clearHiddenIds();
    const label = $('restore').querySelector('span')!;
    label.textContent = t('restoreDone');
    setTimeout(() => (label.textContent = t('restoreHidden')), 1800);
  });

  const reset = $<HTMLButtonElement>('reset');
  let armTimer: ReturnType<typeof setTimeout> | undefined;
  const disarm = () => {
    reset.classList.remove('armed');
    reset.textContent = t('resetStats');
  };
  reset.addEventListener('click', async () => {
    if (!reset.classList.contains('armed')) {
      reset.classList.add('armed');
      reset.textContent = t('resetConfirm');
      armTimer = setTimeout(disarm, 3000);
      return;
    }
    clearTimeout(armTimer);
    disarm();
    await resetStats();
  });
}

async function main() {
  localize();
  render(await loadSettings());
  renderStats(await loadStats());
  renderHidden(await loadHiddenIds());
  onStatsChanged(renderStats);
  onHiddenChanged(renderHidden);
  bind();
}

void main();
