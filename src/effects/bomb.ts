import { detectBackground, engineDefaults, type BurnHandle, type BurnOptions } from './fire/engine';
import { createFragmentLayer, type FragmentLayer } from './fragments';
import { clamp01, createLifecycle, createOverlayCanvas, easeOut, prefersReducedMotion, runLoop } from './handle';

/**
 * Thrown bomb: a bomb is lobbed in from the edge of the screen, lands in the
 * middle of the post, its fuse fizzes while the post trembles, then it
 * explodes: flash, fireball, shockwave, sparks, smoke, and the post itself
 * (DOM clones cut into radial shards) is blown apart.
 */

/** Phase boundaries as fractions of the duration (shared with the sound). */
export const BOMB_TIMING = { land: 0.28, explode: 0.44 } as const;

const PRESET = {
  low: { rays: 7, rings: 2, blobs: 14, sparks: 50, chips: 16, puffs: 8 },
  medium: { rays: 9, rings: 3, blobs: 22, sparks: 90, chips: 28, puffs: 12 },
  high: { rays: 11, rings: 3, blobs: 32, sparks: 150, chips: 44, puffs: 16 },
} as const;

interface P {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  rot: number;
  vr: number;
  seed: number;
}

interface Shard {
  node: HTMLElement;
  cx: number;
  cy: number;
  vx: number;
  vy: number;
  vr: number;
  x: number;
  y: number;
  r: number;
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

function particle(x: number, y: number, vx: number, vy: number, life: number, size: number): P {
  return { x, y, vx, vy, age: 0, life, size, rot: rnd(0, 6.28), vr: rnd(-12, 12), seed: Math.random() };
}

export function bomb(el: HTMLElement, opts: BurnOptions = {}): BurnHandle {
  const reduced = opts.reducedMotion ?? engineDefaults.reducedMotion ?? prefersReducedMotion();
  const preset = PRESET[opts.intensity ?? 'medium'];
  const duration = (reduced ? Math.min(600, opts.durationMs ?? 2000) : Math.max(900, opts.durationMs ?? 2000)) / 1000;
  const rect0 = el.getBoundingClientRect();
  const w = Math.max(1, rect0.width);
  const h = Math.max(1, rect0.height);
  const bg = detectBackground(el);
  const dark = 0.2126 * bg[0] + 0.7152 * bg[1] + 0.0722 * bg[2] < 0.45;

  const vw = document.documentElement.clientWidth || innerWidth;
  const vh = innerHeight;
  const ov = createOverlayCanvas(vw, vh, 2_200_000);
  const ctx = ov.ctx;

  // Target: the middle of the post (post-local). Thrown from the far side.
  const tx = w / 2;
  const ty = h / 2;
  const fromRight = rect0.left + tx < vw / 2;
  const start = { x: fromRight ? vw + 40 : -40, y: vh * 0.82 };

  let layer: FragmentLayer | null = null;
  const shards: Shard[] = [];
  const prevTransform = el.style.transform;
  const prevOpacity = el.style.opacity;

  let stop = () => {};
  const life = createLifecycle(el, () => {
    stop();
    layer?.dispose();
    ov.canvas.remove();
    el.style.transform = prevTransform;
    el.style.opacity = prevOpacity;
  });

  const sparksFuse: P[] = [];
  const trail: P[] = [];
  const blobs: P[] = [];
  const sparks: P[] = [];
  const chips: P[] = [];
  const puffs: P[] = [];
  let exploded = false;
  let began = false;
  const dir = fromRight ? -1 : 1;

  const explode = () => {
    exploded = true;
    el.style.transform = prevTransform;
    if (!reduced) {
      layer = createFragmentLayer(el, 40);
      buildShards(layer, tx, ty, preset.rays, preset.rings, shards);
    }
    if (reduced) return;
    el.style.visibility = 'hidden';
    for (let i = 0; i < preset.blobs; i++) {
      const a = rnd(0, 6.28);
      const sp = rnd(60, 340);
      blobs.push(particle(tx + Math.cos(a) * rnd(0, 14), ty + Math.sin(a) * rnd(0, 14), Math.cos(a) * sp, Math.sin(a) * sp * 0.8 - 40, rnd(0.45, 0.9), rnd(14, 34)));
    }
    for (let i = 0; i < preset.sparks; i++) {
      const a = rnd(0, 6.28);
      const sp = rnd(350, 1250);
      sparks.push(particle(tx, ty, Math.cos(a) * sp, Math.sin(a) * sp - 150, rnd(0.25, 0.7), rnd(1, 2.2)));
    }
    for (let i = 0; i < preset.chips; i++) {
      const a = rnd(0, 6.28);
      const sp = rnd(200, 760);
      chips.push(particle(tx, ty, Math.cos(a) * sp, Math.sin(a) * sp - 260, rnd(0.6, 1.2), rnd(2, 5)));
    }
  };

  stop = runLoop((tRaw, dt) => {
    if (!el.isConnected) {
      life.settle('aborted');
      return false;
    }
    if (!began) {
      began = true;
      opts.onIgnite?.();
    }
    const u = engineDefaults.freezeAt ?? clamp01(tRaw / duration);
    const t = u * duration;
    const r = layer ? layer.follow() : el.getBoundingClientRect();
    const ox = r.left;
    const oy = r.top;

    if (reduced) {
      if (!exploded && u > 0.2) explode();
      el.style.opacity = String(1 - u);
      if (u >= 1) {
        life.settle('done');
        return false;
      }
      return true;
    }

    if (!exploded && u >= BOMB_TIMING.explode) explode();

    if (ctx) {
      ctx.clearRect(0, 0, vw, vh);
      ctx.save();
      ctx.translate(ox, oy);

      // ---------- before the blast: flight, landing, fuse ----------
      if (!exploded) {
        let bx: number, by: number, rot: number;
        const fuse = 1 - clamp01((u - 0.05) / (BOMB_TIMING.explode - 0.05)) * 0.85;
        if (u < BOMB_TIMING.land) {
          const p = u / BOMB_TIMING.land;
          const sx = start.x - ox;
          const sy = start.y - oy;
          const dist = Math.hypot(tx - sx, ty - sy);
          const arc = Math.min(340, Math.max(140, dist * 0.38));
          const e = p; // ballistic-ish: constant horizontal speed
          bx = sx + (tx - sx) * e;
          by = sy + (ty - sy) * e - arc * 4 * e * (1 - e);
          rot = dir * p * Math.PI * 3.2;
          if (Math.random() < 0.7) trail.push(particle(bx, by, rnd(-10, 10), rnd(-20, 0), rnd(0.3, 0.6), rnd(3, 6)));
        } else {
          const k = (u - BOMB_TIMING.land) / (BOMB_TIMING.explode - BOMB_TIMING.land);
          const bounce = Math.abs(Math.sin(k * Math.PI * 3)) * 10 * Math.max(0, 1 - k * 2.2);
          bx = tx;
          by = ty - bounce;
          rot = dir * (Math.PI * 3.2 + Math.sin(k * 20) * 0.08 * k);
          // the post trembles harder as the fuse runs out
          const amp = 0.4 + k * k * 3;
          el.style.transform = `translate(${rnd(-amp, amp)}px, ${rnd(-amp, amp)}px)`;
        }
        const throb = u > BOMB_TIMING.land ? 0.5 + 0.5 * Math.sin(t * (18 + 40 * u)) : 0;
        const tip = drawBomb(ctx, bx, by, rot, 18, throb * clamp01((u - BOMB_TIMING.land) * 8), fuse, t);
        for (let i = 0; i < 3; i++) {
          const a = rnd(0, 6.28);
          const sp = rnd(30, 160);
          sparksFuse.push(particle(tip.x, tip.y, Math.cos(a) * sp, Math.sin(a) * sp - 40, rnd(0.12, 0.35), rnd(0.8, 1.8)));
        }
      }

      // trail smoke
      stepDraw(trail, dt, (p, k) => {
        ctx.fillStyle = dark ? `rgba(180,175,170,${0.25 * (1 - k)})` : `rgba(90,85,80,${0.22 * (1 - k)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1 + k * 1.5), 0, 6.283);
        ctx.fill();
      }, 0, -20);
      // fuse sparks
      stepDraw(sparksFuse, dt, (p, k) => {
        ctx.fillStyle = `rgba(255,${200 - 120 * k | 0},${80 - 60 * k | 0},${1 - k})`;
        ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      }, 300);

      // ---------- the blast ----------
      if (exploded) {
        const te = t - BOMB_TIMING.explode * duration;
        const phase = duration * (1 - BOMB_TIMING.explode);
        const fade = 1 - clamp01((te - phase * 0.6) / (phase * 0.4));
        const R = Math.max(w, h);

        // flash
        if (te < 0.16) {
          const a = Math.pow(1 - te / 0.16, 2);
          const g = ctx.createRadialGradient(tx, ty, 0, tx, ty, R * 0.75);
          g.addColorStop(0, `rgba(255,255,240,${a})`);
          g.addColorStop(0.25, `rgba(255,214,140,${a * 0.8})`);
          g.addColorStop(1, 'rgba(255,140,40,0)');
          ctx.fillStyle = g;
          ctx.fillRect(tx - R, ty - R, R * 2, R * 2);
        }
        // shockwave ring
        if (te < 0.5) {
          const k = te / 0.5;
          const rad = easeOut(k) * (R * 0.75 + 80);
          ctx.lineWidth = 2 + 10 * (1 - k);
          ctx.strokeStyle = dark ? `rgba(255,236,210,${0.55 * (1 - k)})` : `rgba(70,50,35,${0.4 * (1 - k)})`;
          ctx.beginPath();
          ctx.arc(tx, ty, rad, 0, 6.283);
          ctx.stroke();
          ctx.lineWidth = 1;
          ctx.strokeStyle = `rgba(255,170,80,${0.5 * (1 - k)})`;
          ctx.beginPath();
          ctx.arc(tx, ty, rad * 0.92, 0, 6.283);
          ctx.stroke();
        }
        // smoke puffs, spawned as the fireball cools
        if (te > 0.12 && puffs.length < preset.puffs && Math.random() < 0.6) {
          puffs.push(particle(tx + rnd(-30, 30), ty + rnd(-20, 20), rnd(-30, 30), rnd(-60, -25), rnd(0.7, 1.2), rnd(26, 46)));
        }
        stepDraw(puffs, dt, (p, k) => {
          const rr = p.size * (1 + k * 1.6);
          const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rr);
          const c = dark ? '120,115,110' : '70,66,62';
          g.addColorStop(0, `rgba(${c},${0.38 * (1 - k) * fade})`);
          g.addColorStop(1, `rgba(${c},0)`);
          ctx.fillStyle = g;
          ctx.fillRect(p.x - rr, p.y - rr, rr * 2, rr * 2);
        }, -20, 0, 1.2);
        // fireball
        stepDraw(blobs, dt, (p, k) => {
          const rr = p.size * (0.6 + k * 1.4);
          const hot = 1 - k;
          const col = k < 0.18 ? '255,244,214' : k < 0.45 ? '255,160,48' : k < 0.7 ? '214,72,18' : dark ? '90,80,74' : '60,52,48';
          const a = (k < 0.7 ? 0.9 : 0.5 * (1 - k) / 0.3) * fade;
          const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rr);
          g.addColorStop(0, `rgba(${col},${a})`);
          g.addColorStop(0.55, `rgba(${col},${a * 0.6 * hot + 0.1 * a})`);
          g.addColorStop(1, `rgba(${col},0)`);
          ctx.fillStyle = g;
          ctx.fillRect(p.x - rr, p.y - rr, rr * 2, rr * 2);
        }, -60, 0, 3.2);
        // sparks: hot streaks
        ctx.lineCap = 'round';
        stepDraw(sparks, dt, (p, k) => {
          ctx.strokeStyle = `rgba(255,${230 - 150 * k | 0},${120 - 100 * k | 0},${(1 - k) * fade})`;
          ctx.lineWidth = p.size;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 0.022, p.y - p.vy * 0.022);
          ctx.stroke();
        }, 900, 0, 1.5);
        // charred debris chips
        stepDraw(chips, dt, (p, k) => {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = k < 0.25 ? `rgba(255,120,40,${fade})` : dark ? `rgba(70,64,60,${fade})` : `rgba(30,26,24,${fade})`;
          ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66);
          ctx.restore();
        }, 1500, 0, 0.8);

        // shards of the real post
        for (const s of shards) {
          s.vy += 1700 * dt;
          s.vx *= Math.exp(-0.8 * dt);
          s.x += s.vx * dt;
          s.y += s.vy * dt;
          s.r += s.vr * dt;
          const sc = 1 - 0.12 * clamp01(te / phase);
          s.node.style.transform = `translate(${s.x}px, ${s.y}px) rotate(${s.r}deg) scale(${sc})`;
          s.node.style.opacity = String(fade);
        }
      }
      ctx.restore();
    }

    if (u >= 1 && engineDefaults.freezeAt === undefined) {
      life.settle('done');
      return false;
    }
    return true;
  });

  return life.handle;
}

/** Advance + draw a particle list; removes dead ones. */
function stepDraw(list: P[], dt: number, draw: (p: P, k: number) => void, gravity: number, lift = 0, drag = 0) {
  for (let i = list.length - 1; i >= 0; i--) {
    const p = list[i];
    p.age += dt;
    if (p.age >= p.life) {
      list[i] = list[list.length - 1];
      list.pop();
      continue;
    }
    const d = Math.exp(-drag * dt);
    p.vx *= d;
    p.vy = p.vy * d + (gravity + lift) * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.rot += p.vr * dt;
    draw(p, p.age / p.life);
  }
}

/** Radial shards: rays from the blast centre crossed by jittered rings, gap-free. */
function buildShards(layer: FragmentLayer, cx: number, cy: number, rays: number, rings: number, out: Shard[]) {
  const { width: w, height: h } = layer;
  const far = Math.hypot(w, h) * 2;
  const minDim = Math.min(w, h);
  const angles = Array.from({ length: rays }, (_, k) => ((k + rnd(-0.3, 0.3)) / rays) * Math.PI * 2);
  // ring radii per ray and per sector midpoint (shared so neighbours tile)
  const ringR = (j: number) => (j === 0 ? 0 : j === rings ? far : minDim * (0.22 + 0.32 * (j - 1)) + rnd(-0.06, 0.06) * minDim);
  const rayR = angles.map(() => Array.from({ length: rings + 1 }, (_, j) => ringR(j)));
  const midR = angles.map(() => Array.from({ length: rings + 1 }, (_, j) => ringR(j)));
  const P = (a: number, r: number) => [cx + Math.cos(a) * r, cy + Math.sin(a) * r] as const;
  const maxCorner = Math.max(Math.hypot(cx, cy), Math.hypot(w - cx, cy), Math.hypot(cx, h - cy), Math.hypot(w - cx, h - cy));

  for (let k = 0; k < rays; k++) {
    const a0 = angles[k];
    const a1 = k + 1 < rays ? angles[k + 1] : angles[0] + Math.PI * 2;
    const m = (a0 + a1) / 2;
    const k1 = (k + 1) % rays;
    // ring 0 → 1 is vaporized by the blast; it isn't rendered as a shard.
    for (let j = 1; j < rings; j++) {
      const inner = Math.min(rayR[k][j], rayR[k1][j], midR[k][j]);
      if (inner > maxCorner) continue;
      const pts = [
        P(a0, rayR[k][j]), P(a0, rayR[k][j + 1]), P(m, midR[k][j + 1]),
        P(a1, rayR[k1][j + 1]), P(a1, rayR[k1][j]), P(m, midR[k][j]),
      ];
      // centroid of the part inside the post
      let sx = 0, sy = 0;
      for (const [x, y] of pts) {
        sx += Math.min(w, Math.max(0, x));
        sy += Math.min(h, Math.max(0, y));
      }
      const gx = sx / pts.length;
      const gy = sy / pts.length;
      const node = layer.piece(`polygon(${pts.map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(',')})`);
      node.style.transformOrigin = `${gx}px ${gy}px`;
      const dx = gx - cx;
      const dy = gy - cy;
      const d = Math.max(1, Math.hypot(dx, dy));
      const sp = rnd(520, 980) * (1.15 - 0.4 * Math.min(1, d / maxCorner));
      out.push({ node, cx: gx, cy: gy, vx: (dx / d) * sp, vy: (dy / d) * sp - rnd(180, 420), vr: rnd(-560, 560), x: 0, y: 0, r: 0 });
    }
  }
}

/** Classic cartoon bomb. Returns the fuse tip position (for sparks). */
function drawBomb(ctx: CanvasRenderingContext2D, x: number, y: number, rot: number, R: number, throb: number, fuse: number, t: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  // shadow-ish rim glow when about to blow
  if (throb > 0) {
    ctx.fillStyle = `rgba(255,70,20,${0.25 * throb})`;
    ctx.beginPath();
    ctx.arc(0, 0, R * 1.45, 0, 6.283);
    ctx.fill();
  }
  const g = ctx.createRadialGradient(-R * 0.38, -R * 0.38, R * 0.1, 0, 0, R);
  g.addColorStop(0, '#7a8089');
  g.addColorStop(0.35, '#2c3036');
  g.addColorStop(1, '#0a0b0d');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, 6.283);
  ctx.fill();
  if (throb > 0) {
    ctx.fillStyle = `rgba(255,60,20,${0.35 * throb})`;
    ctx.fill();
  }
  // specular
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.ellipse(-R * 0.4, -R * 0.45, R * 0.22, R * 0.13, -0.6, 0, 6.283);
  ctx.fill();
  // cap
  ctx.fillStyle = '#3d4249';
  ctx.fillRect(-R * 0.32, -R * 1.18, R * 0.64, R * 0.34);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(-R * 0.32, -R * 1.18, R * 0.64, 1.5);
  // fuse
  const len = R * 1.3 * fuse;
  const ex = Math.sin(t * 3) * 2 + len * 0.55;
  const ey = -R * 1.18 - len * 0.8;
  ctx.strokeStyle = '#b8935a';
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, -R * 1.18);
  ctx.quadraticCurveTo(len * 0.05, -R * 1.18 - len * 0.7, ex, ey);
  ctx.stroke();
  // spark
  const flick = 0.75 + 0.25 * Math.sin(t * 60);
  const sg = ctx.createRadialGradient(ex, ey, 0, ex, ey, 9 * flick);
  sg.addColorStop(0, 'rgba(255,255,230,1)');
  sg.addColorStop(0.35, 'rgba(255,190,70,0.9)');
  sg.addColorStop(1, 'rgba(255,100,20,0)');
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.arc(ex, ey, 9 * flick, 0, 6.283);
  ctx.fill();
  ctx.restore();
  // tip in the caller's coordinate space (undo the local rotate + translate)
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  return { x: x + ex * c - ey * s, y: y + ex * s + ey * c };
}
