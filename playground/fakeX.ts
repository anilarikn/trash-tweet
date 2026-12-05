/**
 * A tiny imitation of X's "More" menu, block confirmation sheet and toasts,
 * so the real nativeActions code can be exercised without an X account.
 * Markup mirrors the data-testids Trash Tweet looks for.
 */

export type FakeMode = 'ok' | 'no-menu' | 'no-confirm' | 'silent-fail';

export interface FakeX {
  mode: FakeMode;
  /** Menu language: real X in Turkish uses "adlı kişiyi engelle" etc. */
  lang: 'en' | 'tr';
  /** Like real X: remove the post from the timeline after block/mute. */
  removePost: boolean;
  /** Toast text; false = no toast at all. */
  toast: 'handle' | 'generic' | false;
  blocked: Set<string>;
  muted: Set<string>;
  uninstall(): void;
}

export function installFakeX(doc: Document = document): FakeX {
  const state: FakeX = { mode: 'ok', lang: 'en', removePost: false, toast: 'handle', blocked: new Set(), muted: new Set(), uninstall };
  let layers = doc.getElementById('layers');
  if (!layers) {
    layers = doc.createElement('div');
    layers.id = 'layers';
    doc.body.appendChild(layers);
  }
  const L = layers;

  const closeMenu = () => L.querySelectorAll('.fx-menu').forEach((m) => m.remove());

  const showToast = (text: string) => {
    const t = doc.createElement('div');
    t.className = 'fx-toast';
    t.setAttribute('data-testid', 'toast');
    t.setAttribute('role', 'alert');
    t.textContent = text;
    L.appendChild(t);
    setTimeout(() => t.remove(), 2500);
  };

  const onClick = (e: MouseEvent) => {
    const target = e.target as Element;
    const caret = target.closest?.('[data-testid="caret"]');
    if (caret) {
      e.stopPropagation();
      closeMenu();
      if (state.mode === 'no-menu') return;
      const article = caret.closest('article');
      const handle = article?.querySelector('[data-testid="User-Name"] a[href^="/"] + a span')?.textContent?.slice(1)
        ?? article?.querySelector('[data-testid="User-Name"] .mx-handle span')?.textContent?.slice(1) ?? 'unknown';
      const menu = doc.createElement('div');
      menu.className = 'fx-menu';
      menu.setAttribute('role', 'menu');
      const r = caret.getBoundingClientRect();
      menu.style.cssText = `position:fixed;top:${r.bottom + 4}px;left:${Math.max(8, r.right - 260)}px`;
      const muted = state.muted.has(handle);
      const blocked = state.blocked.has(handle);
      const tr = state.lang === 'tr';
      const muteLabel = tr
        ? muted ? `@${handle} adlı kişinin sesini aç` : `@${handle} adlı kişiyi sessize al`
        : `${muted ? 'Unmute' : 'Mute'} @${handle}`;
      const blockLabel = tr
        ? blocked ? `@${handle} adlı kişinin engelini kaldır` : `@${handle} adlı kişiyi engelle`
        : `${blocked ? 'Unblock' : 'Block'} @${handle}`;
      // Real X keeps the same testid for both states of the block item.
      const items: [string, string, 'mute' | 'block' | null][] = [
        ['', tr ? 'Bu gönderiyle ilgilenmiyorum' : 'Not interested in this post', null],
        ['', tr ? `@${handle} adlı kişiyi takip et` : `Follow @${handle}`, null],
        [muted ? 'unmute' : '', muteLabel, muted ? null : 'mute'],
        ['block', blockLabel, blocked ? null : 'block'],
        ['', tr ? 'Gönderiyi bildir' : 'Report post', null],
      ];
      const done = (kind: 'mute' | 'block') => {
        const toastText =
          state.toast === 'handle'
            ? kind === 'mute' ? `You muted @${handle}` : `@${handle} has been blocked`
            : state.toast === 'generic' ? (tr ? (kind === 'mute' ? 'Sessize alındı' : 'Engellendi') : kind === 'mute' ? 'Muted' : 'Blocked') : null;
        if (toastText) showToast(toastText);
        if (state.removePost) setTimeout(() => (article?.closest('[data-testid="cellInnerDiv"]') ?? article)?.remove(), 60);
      };
      for (const [tid, label, action] of items) {
        const it = doc.createElement('div');
        it.setAttribute('role', 'menuitem');
        it.tabIndex = 0;
        if (tid) it.setAttribute('data-testid', tid);
        it.className = 'fx-item';
        it.innerHTML = `<span>${label}</span>`;
        it.addEventListener('click', () => {
          closeMenu();
          if (action === 'mute') {
            if (state.mode !== 'silent-fail') {
              state.muted.add(handle);
              done('mute');
            }
          } else if (action === 'block') {
            if (state.mode === 'no-confirm') return;
            const sheet = doc.createElement('div');
            sheet.className = 'fx-sheet';
            sheet.setAttribute('data-testid', 'confirmationSheetDialog');
            sheet.innerHTML = `<div class="fx-sheet-card"><b>Block @${handle}?</b><p>They will be able to see your public posts, but will no longer be able to engage with them.</p><button data-testid="confirmationSheetConfirm">Block</button><button data-testid="confirmationSheetCancel">Cancel</button></div>`;
            sheet.querySelector('[data-testid="confirmationSheetConfirm"]')!.addEventListener('click', () => {
              sheet.remove();
              if (state.mode !== 'silent-fail') {
                state.blocked.add(handle);
                done('block');
              }
            });
            sheet.querySelector('[data-testid="confirmationSheetCancel"]')!.addEventListener('click', () => sheet.remove());
            L.appendChild(sheet);
          }
        });
        menu.appendChild(it);
      }
      L.appendChild(menu);
      return;
    }
    if (!target.closest?.('.fx-menu')) closeMenu();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') closeMenu();
  };
  doc.addEventListener('click', onClick, true);
  doc.addEventListener('keydown', onKey, true);

  function uninstall() {
    doc.removeEventListener('click', onClick, true);
    doc.removeEventListener('keydown', onKey, true);
    closeMenu();
  }
  return state;
}
