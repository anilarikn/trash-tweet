import { BANDS, frontDistance, valueNoise } from './field';
import type { ParticleSystem } from './particles';
import type { FireRenderer, FrameParams, SceneSetup } from './renderer';

const CELL = 4; // css px per low-res pixel

function ramp(x: number, out: number[]) {
  // deep red → orange → yellow → near white
  const k = Math.min(1, Math.max(0, x));
  out[0] = 0.55 + 0.45 * Math.min(1, k / 0.4);
  out[1] = 0.04 + (k < 0.4 ? 0.32 * (k / 0.4) : 0.32 + 0.6 * Math.min(1, (k - 0.4) / 0.6));
  out[2] = 0.0 + (k > 0.7 ? 0.75 * ((k - 0.7) / 0.3) : 0.02);
}

/**
 * Lightweight Canvas 2D fallback for when WebGL2 is unavailable (or too many
 * GPU contexts are alive). Renders the same burn field at low resolution and
 * upscales it with smoothing.
 */
export function createCanvasRenderer(canvas: HTMLCanvasElement, s: SceneSetup): FireRenderer | null {
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const lw = Math.ceil(s.width / CELL);
  const lh = Math.ceil(s.height / CELL);
  const low = document.createElement('canvas');
  low.width = lw;
  low.height = lh;
  const lctx = low.getContext('2d');
  if (!lctx) return null;
  const img = lctx.createImageData(lw, lh);
  const px = img.data;
  const bg = s.bg.map((v) => Math.round(v * 255));
  const c3 = [0, 0, 0];
  const seed = s.seed % 997;

  return {
    render(fr: FrameParams, particles: ParticleSystem | null) {
      const { rect, f, time } = fr;
      for (let y = 0; y < lh; y++) {
        for (let x = 0; x < lw; x++) {
          const cx = x * CELL + CELL / 2;
          const cy = y * CELL + CELL / 2;
          let r = 0, g = 0, b = 0, a = 0;
          const inside = cx >= rect.x && cx < rect.x + rect.w && cy >= rect.y && cy < rect.y + rect.h;
          if (inside) {
            const d =
              frontDistance(s.field, f, cx - rect.x, cy - rect.y) + (valueNoise(cx * 0.05, cy * 0.05, seed) - 0.5) * 14;
            if (d > BANDS.hole) {
              r = bg[0]; g = bg[1]; b = bg[2]; a = 255;
            } else if (d > BANDS.glowStart) {
              ramp((d - BANDS.glowStart) / (BANDS.hole - BANDS.glowStart), c3);
              r = c3[0] * 255; g = c3[1] * 255; b = c3[2] * 255; a = 255;
            } else if (d > BANDS.charStart) {
              const k = (d - BANDS.charStart) / (BANDS.glowStart - BANDS.charStart);
              a = (0.55 + 0.42 * k) * 255;
              r = 12 * (a / 255); g = 9 * (a / 255); b = 8 * (a / 255);
            } else if (d > BANDS.scorchStart) {
              const k = (d - BANDS.scorchStart) / (BANDS.charStart - BANDS.scorchStart);
              a = k * 0.5 * 255;
              r = 97 * k * 0.5; g = 51 * k * 0.5; b = 18 * k * 0.5;
            }
          }
          if (s.fx) {
            let fl = 0;
            for (let i = 1; i <= 4; i++) {
              const h = i / 4;
              const qx = cx;
              const qy = cy + h * s.flameH;
              if (qx < rect.x || qx >= rect.x + rect.w || qy < rect.y || qy >= rect.y + rect.h) continue;
              const dq = frontDistance(s.field, f, qx - rect.x, qy - rect.y);
              if (dq > -16 && dq < 20) fl += (1 - h * 0.85) * (dq < 0 ? 1 + dq / 16 : 1 - Math.max(0, dq - 4) / 16);
            }
            fl = (fl / 2) * (0.25 + 1.6 * valueNoise(cx * 0.065, (cy + time * 120) * 0.025, seed + 3));
            fl = Math.min(1, Math.max(0, (fl * s.intensity - 0.2) / 0.75));
            if (fl > 0) {
              ramp(fl, c3);
              const fa = fl * 0.9;
              r = c3[0] * 255 * fa + r * (1 - fa);
              g = c3[1] * 255 * fa + g * (1 - fa);
              b = c3[2] * 255 * fa + b * (1 - fa);
              a = fa * 255 + a * (1 - fa);
            }
          }
          // ImageData is straight alpha; un-premultiply
          const i4 = (y * lw + x) * 4;
          const k = a > 0 ? 255 / a : 0;
          px[i4] = r * k;
          px[i4 + 1] = g * k;
          px[i4 + 2] = b * k;
          px[i4 + 3] = a;
        }
      }
      lctx.putImageData(img, 0, 0);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(low, 0, 0, lw * CELL * s.scale, lh * CELL * s.scale);

      if (particles && particles.count > 0) {
        const n = particles.writeVertices(time, s.height, s.dark);
        const v = particles.vertices;
        ctx.setTransform(s.scale, 0, 0, s.scale, 0, 0);
        for (let i = 0; i < n; i++) {
          const o = i * 8;
          const alpha = v[o + 7];
          if (alpha <= 0.01) continue;
          const inv = 1 / alpha;
          ctx.fillStyle = `rgba(${(v[o + 4] * inv * 255) | 0},${(v[o + 5] * inv * 255) | 0},${(v[o + 6] * inv * 255) | 0},${alpha})`;
          const size = v[o + 2];
          ctx.fillRect(v[o] - size / 2, v[o + 1] - size / 2, size, size);
        }
      }
    },
    dispose() {
      low.width = low.height = 0;
      canvas.width = canvas.height = 0;
    },
  };
}
