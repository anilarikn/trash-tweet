import { startBurnBlock } from '../src/content/app';
import { playEffect } from '../src/effects';
import { engineDefaults, type BurnHandle } from '../src/effects/fire/engine';
import { loadStats, onStatsChanged, saveSettings, type DefaultAction, type EffectKind, type Intensity, type Stats } from '../src/shared/settings';
import { performNativeAction } from '../src/x/nativeActions';
import { getTweetInfo } from '../src/x/selectors';
import { installFakeX, type FakeMode } from './fakeX';
import { SAMPLE_TWEETS, tweetHTML } from './mockTweets';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const timeline = $('timeline');

function renderPosts() {
  timeline.innerHTML = SAMPLE_TWEETS.map(tweetHTML).join('');
}
renderPosts();

const fake = installFakeX();

await saveSettings({ defaultAction: 'animate' });
await startBurnBlock({ native: performNativeAction });

const sync = async () => {
  await saveSettings({
    defaultAction: $<HTMLSelectElement>('action').value as DefaultAction,
    intensity: $<HTMLSelectElement>('intensity').value as Intensity,
    effect: $<HTMLSelectElement>('effect').value as EffectKind,
    durationMs: Number($<HTMLInputElement>('duration').value),
    sound: $<HTMLInputElement>('sound').checked,
    confirmBlockMute: $<HTMLInputElement>('confirm').checked,
  });
};
for (const id of ['action', 'effect', 'intensity', 'duration', 'sound', 'confirm']) $(id).addEventListener('input', sync);
$('duration').addEventListener('input', () => {
  $('durOut').textContent = (Number($<HTMLInputElement>('duration').value) / 1000).toFixed(1) + 's';
});
$('theme').addEventListener('input', () => {
  document.body.dataset.theme = $<HTMLSelectElement>('theme').value;
  renderPosts();
});
$('fakeMode').addEventListener('input', () => (fake.mode = $<HTMLSelectElement>('fakeMode').value as FakeMode));
$('renderer').addEventListener('input', () => (engineDefaults.renderer = $<HTMLSelectElement>('renderer').value as 'auto' | 'canvas'));
$('reduced').addEventListener('input', () => (engineDefaults.reducedMotion = $<HTMLInputElement>('reduced').checked));
$('reset').addEventListener('click', () => {
  localStorage.removeItem('burnblock:hiddenIds');
  renderPosts();
});

// "Burn all": drive the engine directly (animation only) to stress concurrency.
$('burnAll').addEventListener('click', () => {
  const articles = Array.from(document.querySelectorAll<HTMLElement>('article[data-testid="tweet"]'));
  articles.forEach((a, i) => {
    const r = a.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) return;
    setTimeout(() => {
      const h = playEffect(a, {
        effect: $<HTMLSelectElement>('effect').value as EffectKind,
        origin: { x: r.left + r.width * Math.random(), y: r.top + r.height * (0.3 + 0.7 * Math.random()) },
        durationMs: Number($<HTMLInputElement>('duration').value),
        intensity: $<HTMLSelectElement>('intensity').value as Intensity,
      });
      void h.finished.then((res) => res === 'done' && setTimeout(() => h.restore(), 300));
    }, i * 120);
  });
});

/** Freeze a burn at normalized time `u` on post `idx` (visual inspection). */
let staged: BurnHandle | null = null;
function stage(u: number, idx = 1, fx = 0.35, fy = 0.7, intensity: Intensity = 'medium', effect?: EffectKind) {
  staged?.cancel();
  engineDefaults.freezeAt = u;
  const a = document.querySelectorAll<HTMLElement>('article')[idx];
  a.scrollIntoView({ block: 'center' });
  const r = a.getBoundingClientRect();
  const t0 = performance.now();
  staged = playEffect(a, {
    origin: { x: r.left + r.width * fx, y: r.top + r.height * fy },
    durationMs: 4000,
    intensity,
    effect: effect ?? ($<HTMLSelectElement>('effect').value as EffectKind),
  });
  return { rect: [r.left, r.top, r.width, r.height], setupMs: performance.now() - t0 };
}

// Expose hooks for automated visual checks.
Object.assign(window, {
  __bb: { playEffect, getTweetInfo, engineDefaults, fake, stage },
});

const showStats = (s: Stats) => {
  $('stats').textContent = `Burned ${s.burned} · Blocked ${s.blocked} · Muted ${s.muted}`;
};
showStats(await loadStats());
onStatsChanged(showStats);

// FPS meter: only runs while an overlay is present.
let frames = 0;
let lastT = performance.now();
const tick = (now: number) => {
  frames++;
  if (now - lastT > 500) {
    const busy = document.querySelector('.burnblock-overlay');
    $('fps').textContent = busy ? `${Math.round((frames * 1000) / (now - lastT))} fps` : 'idle';
    frames = 0;
    lastT = now;
  }
  requestAnimationFrame(tick);
};
requestAnimationFrame(tick);
