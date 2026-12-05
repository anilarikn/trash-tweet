import { engineDefaults, type BurnHandle, type BurnOptions } from './fire/engine';
import { createFragmentLayer } from './fragments';
import { clamp01, createLifecycle, createOverlayCanvas, easeInOut, easeOut, prefersReducedMotion, runLoop } from './handle';

/**
 * Paper shredder: a shredder mouth slides in under the post, the post is
 * pulled down into it, and what comes out underneath are real strips of the
 * post (DOM clones cut with clip-path) that sway apart and finally drop away
 * while paper crumbs fall.
 *
 * Timeline (fraction of the duration):
 *   0.00–0.14  shredder appears and starts humming (vibration)
 *   0.10–0.80  post is fed through
 *   0.72–1.00  strips detach, fall and fade; shredder retracts
 */

const STRIPS = { low: 10, medium: 14, high: 18 } as const;
const CRUMBS = { low: 40, medium: 90, high: 160 } as const;

interface Crumb {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  a: number;
  va: number;
  life: number;
  age: number;
  ink: boolean;
}

export function shred(el: HTMLElement, opts: BurnOptions = {}): BurnHandle {
  const reduced = opts.reducedMotion ?? engineDefaults.reducedMotion ?? prefersReducedMotion();
  const intensity = opts.intensity ?? 'medium';
  const duration = (reduced ? Math.min(600, opts.durationMs ?? 2000) : Math.max(600, opts.durationMs ?? 2000)) / 1000;

  const layer = createFragmentLayer(el, STRIPS[intensity] + 1);
  const { width: w, height: h } = layer;
  const n = reduced ? 1 : STRIPS[intensity];

  // Shaded backdrop behind the hanging strips so the timeline beneath reads
  // as "behind" and doesn't clutter the gaps between strips.
  const backdrop = document.createElement('div');
  Object.assign(backdrop.style, {
    position: 'absolute',
    left: '-6px',
    top: `${h}px`,
    width: `${w + 12}px`,
    height: '0px',
    pointerEvents: 'none',
    background: `linear-gradient(to bottom, ${layer.paper} 0%, ${layer.paper} 70%, transparent 100%)`,
    opacity: '0.92',
  } satisfies Partial<CSSStyleDeclaration>);
  layer.root.appendChild(backdrop);

  // Whole post above the mouth (one clone) + one clone per strip below it.
  const top = layer.piece('inset(0px)');
  const strips = Array.from({ length: n }, (_, i) => {
    const x0 = (i / n) * w;
    const x1 = ((i + 1) / n) * w;
    const node = layer.piece('inset(100% 0 0 0)');
    // Subtle paper shading so neighbouring strips read as separate.
    node.style.boxShadow = `inset ${i % 2 ? 1 : -1}px 0 0 rgba(0,0,0,0.18)`;
    return {
      node,
      x0,
      x1,
      phase: Math.random() * Math.PI * 2,
      freq: 2.2 + Math.random() * 2.2,
      swing: (Math.random() - 0.5) * 2,
      fallDelay: Math.random() * 0.12,
      fallSpin: (Math.random() - 0.5) * 40,
      fallDrift: (Math.random() - 0.5) * 60,
    };
  });

  // Machine + crumbs overlay below the post.
  const mSide = 28;
  const below = Math.min(260, h + 90);
  const ov = createOverlayCanvas(w + mSide * 2, below + 30);
  const ctx = ov.ctx;
  const crumbs: Crumb[] = [];
  const maxCrumbs = reduced ? 0 : CRUMBS[intensity];

  let stop = () => {};
  const life = createLifecycle(el, () => {
    stop();
    layer.dispose();
    ov.canvas.remove();
  });
  el.style.visibility = 'hidden'; // after createLifecycle recorded the original value

  let opened = false;

  stop = runLoop((tRaw, dt) => {
    if (!el.isConnected) {
      life.settle('aborted');
      return false;
    }
    if (!opened) {
      opened = true;
      opts.onIgnite?.();
    }
    const u = engineDefaults.freezeAt ?? clamp01(tRaw / duration);
    const t = u * duration;
    const r = layer.follow();
    ov.canvas.style.transform = `translate(${r.left - mSide}px, ${r.bottom - 30}px)`;

    const appear = easeOut(clamp01(u / 0.14));
    const retract = clamp01((u - 0.86) / 0.14);
    const feed = easeInOut(clamp01((u - 0.1) / 0.7));
    const offset = feed * (h + 6); // how far the post has been pulled in
    const hum = u > 0.08 && u < 0.86 ? Math.sin(t * 90) * 0.6 : 0;

    // Part still above the mouth
    const visibleAbove = Math.max(0, h - offset);
    top.style.clipPath = `inset(0px 0px ${h - visibleAbove}px 0px)`;
    top.style.transform = `translate(${hum * 0.5}px, ${offset}px)`;

    backdrop.style.height = `${Math.min(offset, h) + 30}px`;
    backdrop.style.opacity = String(0.92 * (1 - clamp01((u - 0.74) / 0.2)));

    // Strips: below the mouth, swaying apart; then dropping away.
    const fallT = Math.max(0, u - 0.72) * duration;
    for (let i = 0; i < n; i++) {
      const s = strips[i];
      const out = Math.min(offset, h); // length emerged
      const k = out / h;
      const lt = Math.max(0, fallT - s.fallDelay * duration);
      const fallY = 900 * lt * lt;
      const pivotY = h - offset; // mouth line, in clone-local coords
      const cx = (s.x0 + s.x1) / 2;
      const spread = (i - (n - 1) / 2) * 1.4 * k + s.fallDrift * lt;
      const sway = (Math.sin(t * s.freq + s.phase) * 2.2 + s.swing * 3) * k + s.fallSpin * lt;
      s.node.style.clipPath = `polygon(${s.x0 + 0.5}px ${pivotY}px, ${s.x1 - 0.5}px ${pivotY}px, ${s.x1 - 0.5}px ${h}px, ${s.x0 + 0.5}px ${h}px)`;
      s.node.style.transformOrigin = `${cx}px ${pivotY}px`;
      s.node.style.transform = `translate(${spread + hum * 0.3}px, ${offset + fallY}px) rotate(${sway}deg)`;
      s.node.style.opacity = String(1 - clamp01((lt - 0.12) / 0.3));
    }

    if (ctx) {
      ctx.clearRect(0, 0, w + mSide * 2, below + 30);
      // Crumbs (behind the machine's front lip)
      if (u > 0.12 && u < 0.84 && crumbs.length < maxCrumbs) {
        const want = Math.ceil(dt * 120 * (maxCrumbs / 90));
        for (let k = 0; k < want; k++) {
          crumbs.push({
            x: mSide + Math.random() * w,
            y: 30 + 8,
            vx: (Math.random() - 0.5) * 60,
            vy: 20 + Math.random() * 60,
            w: 1.5 + Math.random() * 3.5,
            h: 1 + Math.random() * 2.2,
            a: Math.random() * 6.28,
            va: (Math.random() - 0.5) * 14,
            life: 0.6 + Math.random() * 0.8,
            age: 0,
            ink: Math.random() < 0.35,
          });
        }
      }
      for (let k = crumbs.length - 1; k >= 0; k--) {
        const c = crumbs[k];
        c.age += dt;
        if (c.age > c.life) {
          crumbs.splice(k, 1);
          continue;
        }
        c.vy += 420 * dt;
        c.vx += Math.sin(t * 7 + k) * 30 * dt;
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        c.a += c.va * dt;
        ctx.save();
        ctx.globalAlpha = 1 - c.age / c.life;
        ctx.translate(c.x, c.y);
        ctx.rotate(c.a);
        ctx.fillStyle = c.ink ? layer.ink : layer.paper;
        ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
        ctx.strokeStyle = 'rgba(127,127,127,0.35)';
        ctx.lineWidth = 0.5;
        ctx.strokeRect(-c.w / 2, -c.h / 2, c.w, c.h);
        ctx.restore();
      }
      drawShredder(ctx, mSide + w / 2 + hum, 30, (w + 24) * appear * (1 - retract * 0.999), 1 - retract, t);
    }

    if (u >= 1 && !engineDefaults.freezeAt) {
      life.settle('done');
      return false;
    }
    return true;
  });

  return life.handle;
}

/** Shredder mouth: dark steel bar with a glowing slot and cutter teeth. */
function drawShredder(ctx: CanvasRenderingContext2D, cx: number, y: number, width: number, alpha: number, t: number) {
  if (width < 2 || alpha <= 0) return;
  const x = cx - width / 2;
  const hgt = 18;
  ctx.save();
  ctx.globalAlpha = alpha;
  // drop shadow
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  roundRect(ctx, x + 2, y - hgt / 2 + 4, width, hgt, 6);
  ctx.fill();
  // body
  const g = ctx.createLinearGradient(0, y - hgt / 2, 0, y + hgt / 2);
  g.addColorStop(0, '#4a4f57');
  g.addColorStop(0.18, '#2a2d33');
  g.addColorStop(0.55, '#16181c');
  g.addColorStop(1, '#0b0c0e');
  ctx.fillStyle = g;
  roundRect(ctx, x, y - hgt / 2, width, hgt, 6);
  ctx.fill();
  // highlight line
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fillRect(x + 6, y - hgt / 2 + 1, width - 12, 1);
  // slot
  ctx.fillStyle = '#000';
  ctx.fillRect(x + 8, y - 2.5, width - 16, 5);
  // teeth catching light, rotating
  const step = 7;
  for (let tx = x + 10; tx < x + width - 10; tx += step) {
    const shine = 0.35 + 0.35 * Math.sin(tx * 0.7 + t * 40);
    ctx.fillStyle = `rgba(210,215,225,${shine})`;
    ctx.beginPath();
    ctx.moveTo(tx, y - 2.5);
    ctx.lineTo(tx + step / 2, y + 0.5);
    ctx.lineTo(tx + step, y - 2.5);
    ctx.fill();
  }
  // power LED
  ctx.fillStyle = '#ff7a1a';
  ctx.shadowColor = '#ff7a1a';
  ctx.shadowBlur = 6;
  ctx.beginPath();
  ctx.arc(x + width - 10, y + hgt / 2 - 4, 1.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
