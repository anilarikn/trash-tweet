import en from '../../public/_locales/en/messages.json';

interface Message {
  message: string;
  placeholders?: Record<string, { content: string }>;
}

const fallback = en as Record<string, Message>;

function hasChromeI18n(): boolean {
  return typeof chrome !== 'undefined' && typeof chrome.i18n?.getMessage === 'function';
}

/**
 * Translate a message key. Uses Chrome's native i18n inside the extension and
 * falls back to the bundled English messages in the playground and tests.
 */
export function t(key: string, ...subs: string[]): string {
  if (hasChromeI18n()) {
    const msg = chrome.i18n.getMessage(key, subs);
    if (msg) return msg;
  }
  const entry = fallback[key];
  if (!entry) return key;
  return entry.message.replace(/\$([a-zA-Z0-9_]+)\$/g, (_, name: string) => {
    const content = entry.placeholders?.[name.toLowerCase()]?.content ?? '';
    const idx = Number(content.replace('$', '')) - 1;
    return subs[idx] ?? '';
  });
}

export function uiLanguage(): string {
  return hasChromeI18n() ? chrome.i18n.getUILanguage() : 'en';
}
