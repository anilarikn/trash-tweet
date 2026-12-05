import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  addHiddenId,
  clearHiddenIds,
  DEFAULT_SETTINGS,
  incrementStats,
  loadHiddenIds,
  loadSettings,
  loadStats,
  resetStats,
  saveSettings,
  sanitizeSettings,
} from '../src/shared/settings';

/** Minimal in-memory chrome.storage.local with change events. */
function installChromeStorage() {
  const data: Record<string, unknown> = {};
  const listeners = new Set<(c: Record<string, { newValue?: unknown }>, area: string) => void>();
  (globalThis as unknown as { chrome: unknown }).chrome = {
    storage: {
      local: {
        async get(key: string) {
          return key in data ? { [key]: structuredClone(data[key]) } : {};
        },
        async set(items: Record<string, unknown>) {
          const changes: Record<string, { newValue?: unknown }> = {};
          for (const [k, v] of Object.entries(items)) {
            data[k] = structuredClone(v);
            changes[k] = { newValue: v };
          }
          listeners.forEach((l) => l(changes, 'local'));
        },
      },
      onChanged: { addListener: (l: never) => listeners.add(l), removeListener: (l: never) => listeners.delete(l) },
    },
  };
  return data;
}

describe('settings persistence', () => {
  let store: Record<string, unknown>;
  beforeEach(() => {
    store = installChromeStorage();
  });
  afterEach(() => {
    delete (globalThis as { chrome?: unknown }).chrome;
  });

  it('starts from defaults (hide, 2s, medium, sound off, confirm on)', async () => {
    expect(await loadSettings()).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS).toMatchObject({ defaultAction: 'hide', durationMs: 2000, sound: false, confirmBlockMute: true });
  });

  it('persists changes through chrome.storage.local', async () => {
    await saveSettings({ defaultAction: 'mute', intensity: 'high', durationMs: 3000 });
    expect(store.settings).toMatchObject({ defaultAction: 'mute', intensity: 'high', durationMs: 3000 });
    expect(await loadSettings()).toMatchObject({ defaultAction: 'mute', intensity: 'high', durationMs: 3000, enabled: true });
  });

  it('sanitizes corrupt or out-of-range values', () => {
    expect(sanitizeSettings({ defaultAction: 'nuke', effect: 'nuke', durationMs: 99999, volume: -3, enabled: 'yes' })).toEqual({
      ...DEFAULT_SETTINGS,
      durationMs: 4000,
      volume: 0,
    });
  });

  it('keeps a valid effect choice', () => {
    expect(sanitizeSettings({ effect: 'bomb' }).effect).toBe('bomb');
    expect(sanitizeSettings({ effect: 'shred' }).effect).toBe('shred');
    expect(sanitizeSettings({}).effect).toBe('fire');
  });

  it('keeps hidden post ids unique and clearable', async () => {
    await addHiddenId('1');
    await addHiddenId('2');
    await addHiddenId('1');
    expect(await loadHiddenIds()).toEqual(['1', '2']);
    await clearHiddenIds();
    expect(await loadHiddenIds()).toEqual([]);
  });

  it('counts concurrent stat increments exactly', async () => {
    await Promise.all([
      incrementStats({ burned: 1 }),
      incrementStats({ burned: 1, blocked: 1 }),
      incrementStats({ burned: 1, muted: 1 }),
    ]);
    expect(await loadStats()).toEqual({ burned: 3, blocked: 1, muted: 1 });
    await resetStats();
    expect(await loadStats()).toEqual({ burned: 0, blocked: 0, muted: 0 });
  });
});
