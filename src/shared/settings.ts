/**
 * Settings, statistics and locally hidden post IDs, persisted with
 * chrome.storage.local. Outside the extension (playground, tests) a small
 * localStorage-backed shim with the same shape is used instead.
 */

export type ActionKind = 'hide' | 'block' | 'mute' | 'animate';
export type DefaultAction = ActionKind | 'ask';
export type Intensity = 'low' | 'medium' | 'high';
export type EffectKind = 'fire' | 'shred' | 'bomb';

export interface Settings {
  enabled: boolean;
  defaultAction: DefaultAction;
  durationMs: number;
  intensity: Intensity;
  effect: EffectKind;
  sound: boolean;
  volume: number;
  confirmBlockMute: boolean;
}

export interface Stats {
  burned: number;
  blocked: number;
  muted: number;
}

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  enabled: true,
  defaultAction: 'hide',
  durationMs: 2000,
  intensity: 'medium',
  effect: 'fire',
  sound: false,
  volume: 0.6,
  confirmBlockMute: true,
});

export const DURATION_MIN = 1000;
export const DURATION_MAX = 4000;
export const MAX_HIDDEN = 5000;

const KEY_SETTINGS = 'settings';
const KEY_STATS = 'stats';
const KEY_HIDDEN = 'hiddenIds';

const ACTIONS: readonly DefaultAction[] = ['hide', 'block', 'mute', 'animate', 'ask'];
const INTENSITIES: readonly Intensity[] = ['low', 'medium', 'high'];
export const EFFECTS: readonly EffectKind[] = ['fire', 'shred', 'bomb'];

type Changes = Record<string, { newValue?: unknown; oldValue?: unknown }>;

interface Area {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  onChanged(cb: (changes: Changes) => void): () => void;
}

const chromeArea: Area = {
  get: (key) => chrome.storage.local.get(key),
  set: (items) => chrome.storage.local.set(items),
  onChanged(cb) {
    const listener = (changes: Changes, area: string) => {
      if (area === 'local') cb(changes);
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  },
};

const PREFIX = 'trashtweet:';
const shimListeners = new Set<(c: Changes) => void>();
const shimArea: Area = {
  async get(key) {
    const raw = globalThis.localStorage?.getItem(PREFIX + key);
    return raw == null ? {} : { [key]: JSON.parse(raw) as unknown };
  },
  async set(items) {
    const changes: Changes = {};
    for (const [k, v] of Object.entries(items)) {
      globalThis.localStorage?.setItem(PREFIX + k, JSON.stringify(v));
      changes[k] = { newValue: v };
    }
    shimListeners.forEach((l) => l(changes));
  },
  onChanged(cb) {
    shimListeners.add(cb);
    return () => shimListeners.delete(cb);
  },
};

function area(): Area {
  return typeof chrome !== 'undefined' && chrome.storage?.local ? chromeArea : shimArea;
}

export function sanitizeSettings(raw: unknown): Settings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof Settings, unknown>>;
  const d = DEFAULT_SETTINGS;
  const num = (v: unknown, def: number, min: number, max: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def;
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : d.enabled,
    defaultAction: ACTIONS.includes(r.defaultAction as DefaultAction)
      ? (r.defaultAction as DefaultAction)
      : d.defaultAction,
    durationMs: num(r.durationMs, d.durationMs, DURATION_MIN, DURATION_MAX),
    intensity: INTENSITIES.includes(r.intensity as Intensity) ? (r.intensity as Intensity) : d.intensity,
    effect: EFFECTS.includes(r.effect as EffectKind) ? (r.effect as EffectKind) : d.effect,
    sound: typeof r.sound === 'boolean' ? r.sound : d.sound,
    volume: num(r.volume, d.volume, 0, 1),
    confirmBlockMute: typeof r.confirmBlockMute === 'boolean' ? r.confirmBlockMute : d.confirmBlockMute,
  };
}

export async function loadSettings(): Promise<Settings> {
  const res = await area().get(KEY_SETTINGS);
  return sanitizeSettings(res[KEY_SETTINGS]);
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = sanitizeSettings({ ...(await loadSettings()), ...patch });
  await area().set({ [KEY_SETTINGS]: next });
  return next;
}

export function onSettingsChanged(cb: (s: Settings) => void): () => void {
  return area().onChanged((c) => {
    if (c[KEY_SETTINGS]) cb(sanitizeSettings(c[KEY_SETTINGS].newValue));
  });
}

function sanitizeStats(raw: unknown): Stats {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === 'number' && v >= 0 && Number.isFinite(v) ? Math.floor(v) : 0);
  return { burned: n(r.burned), blocked: n(r.blocked), muted: n(r.muted) };
}

export async function loadStats(): Promise<Stats> {
  const res = await area().get(KEY_STATS);
  return sanitizeStats(res[KEY_STATS]);
}

// Serialize read-modify-write updates made from this page.
let statsQueue: Promise<unknown> = Promise.resolve();

export function incrementStats(delta: Partial<Stats>): Promise<Stats> {
  const run = statsQueue.then(async () => {
    const s = await loadStats();
    const next: Stats = {
      burned: s.burned + (delta.burned ?? 0),
      blocked: s.blocked + (delta.blocked ?? 0),
      muted: s.muted + (delta.muted ?? 0),
    };
    await area().set({ [KEY_STATS]: next });
    return next;
  });
  statsQueue = run.catch(() => undefined);
  return run;
}

export async function resetStats(): Promise<void> {
  await area().set({ [KEY_STATS]: { burned: 0, blocked: 0, muted: 0 } });
}

export function onStatsChanged(cb: (s: Stats) => void): () => void {
  return area().onChanged((c) => {
    if (c[KEY_STATS]) cb(sanitizeStats(c[KEY_STATS].newValue));
  });
}

export async function loadHiddenIds(): Promise<string[]> {
  const res = await area().get(KEY_HIDDEN);
  const v = res[KEY_HIDDEN];
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

let hiddenQueue: Promise<unknown> = Promise.resolve();

export function addHiddenId(id: string): Promise<void> {
  const run = hiddenQueue.then(async () => {
    const ids = await loadHiddenIds();
    if (ids.includes(id)) return;
    ids.push(id);
    await area().set({ [KEY_HIDDEN]: ids.slice(-MAX_HIDDEN) });
  });
  hiddenQueue = run.catch(() => undefined);
  return run;
}

export function removeHiddenId(id: string): Promise<void> {
  const run = hiddenQueue.then(async () => {
    const ids = await loadHiddenIds();
    await area().set({ [KEY_HIDDEN]: ids.filter((x) => x !== id) });
  });
  hiddenQueue = run.catch(() => undefined);
  return run;
}

export async function clearHiddenIds(): Promise<void> {
  await area().set({ [KEY_HIDDEN]: [] });
}

export function onHiddenChanged(cb: (ids: string[]) => void): () => void {
  return area().onChanged((c) => {
    if (c[KEY_HIDDEN]) {
      const v = c[KEY_HIDDEN].newValue;
      cb(Array.isArray(v) ? (v as string[]) : []);
    }
  });
}
