import { BANDS, type BurnField, frontDistance } from './field';

/**
 * CPU particle system for embers (light, rising, glowing) and ash (heavy,
 * fluttering, falling). Struct-of-arrays, fixed capacity, no allocation per
 * frame. Coordinates are overlay-local css px.
 */

export const FLOATS_PER_PARTICLE = 8; // x, y, size, kind, r, g, b, a (premultiplied)

export interface ParticleConfig {
  maxEmbers: number;
  maxAsh: number;
  spawnRate: number; // multiplier
}

const EMBER = 0;
const ASH = 1;

export class ParticleSystem {
  readonly capacity: number;
  count = 0;
  private x: Float32Array;
  private y: Float32Array;
  private vx: Float32Array;
  private vy: Float32Array;
  private age: Float32Array;
  private life: Float32Array;
  private size: Float32Array;
  private kind: Uint8Array;
  private seed: Float32Array;
  private embers = 0;
  private ash = 0;
  readonly vertices: Float32Array;

  constructor(private cfg: ParticleConfig, private rand: () => number = Math.random) {
    this.capacity = cfg.maxEmbers + cfg.maxAsh;
    const n = this.capacity;
    this.x = new Float32Array(n);
    this.y = new Float32Array(n);
    this.vx = new Float32Array(n);
    this.vy = new Float32Array(n);
    this.age = new Float32Array(n);
    this.life = new Float32Array(n);
    this.size = new Float32Array(n);
    this.kind = new Uint8Array(n);
    this.seed = new Float32Array(n);
    this.vertices = new Float32Array(n * FLOATS_PER_PARTICLE);
  }

  private add(kind: number, x: number, y: number, vx: number, vy: number, life: number, size: number) {
    if (this.count >= this.capacity) return;
    if (kind === EMBER ? this.embers >= this.cfg.maxEmbers : this.ash >= this.cfg.maxAsh) return;
    const i = this.count++;
    this.x[i] = x;
    this.y[i] = y;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.age[i] = 0;
    this.life[i] = life;
    this.size[i] = size;
    this.kind[i] = kind;
    this.seed[i] = this.rand();
    if (kind === EMBER) this.embers++;
    else this.ash++;
  }

  /** Burst of sparks at the ignition point. */
  ignite(x: number, y: number, n: number) {
    const r = this.rand;
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (r() - 0.5) * 2.4;
      const sp = 40 + r() * 130;
      this.add(EMBER, x, y, Math.cos(a) * sp, Math.sin(a) * sp, 0.5 + r() * 0.8, 1.6 + r() * 2.2);
    }
  }

  /**
   * Spawn along the burning front. Rejection-samples the field so the spawn
   * rate naturally follows how much edge is currently burning.
   */
  spawn(field: BurnField, f: number, ox: number, oy: number, dt: number, remaining: number) {
    if (remaining <= 0.05) return;
    const r = this.rand;
    const attempts = Math.ceil(dt * 2600 * this.cfg.spawnRate);
    for (let k = 0; k < attempts; k++) {
      const lx = r() * field.width;
      const ly = r() * field.height;
      const d = frontDistance(field, f, lx, ly);
      if (d > BANDS.glowStart - 6 && d < BANDS.hole + 4) {
        if (r() < 0.55) {
          const life = Math.min(remaining, 0.55 + r() * 1.1);
          this.add(EMBER, ox + lx, oy + ly, (r() - 0.5) * 50, -(35 + r() * 95), life, 1.1 + r() * 2.1);
        }
      } else if (d >= BANDS.hole && d < BANDS.hole + 18 && r() < 0.3) {
        const life = Math.min(remaining, 0.9 + r() * 1.2);
        this.add(ASH, ox + lx, oy + ly, (r() - 0.5) * 30, -(10 + r() * 45), life, 2.2 + r() * 3.4);
      }
    }
  }

  update(dt: number, time: number, bottom: number) {
    let i = 0;
    while (i < this.count) {
      this.age[i] += dt;
      if (this.age[i] >= this.life[i] || this.y[i] > bottom + 10) {
        this.remove(i);
        continue;
      }
      const s = this.seed[i] * 6.283;
      const x = this.x[i];
      const y = this.y[i];
      // Cheap divergence-ish turbulence from layered sines.
      const tx = Math.sin(y * 0.045 + time * 3.1 + s) + 0.6 * Math.sin(y * 0.11 - time * 4.7 + s * 2.0);
      const ty = Math.cos(x * 0.05 + time * 2.3 + s);
      if (this.kind[i] === EMBER) {
        this.vx[i] += tx * 160 * dt;
        this.vy[i] += (-55 + ty * 50) * dt; // buoyancy
        const drag = Math.exp(-1.6 * dt);
        this.vx[i] *= drag;
        this.vy[i] *= drag;
      } else {
        this.vx[i] += tx * 110 * dt + Math.sin(time * 7 + s * 3) * 60 * dt; // flutter
        this.vy[i] += 230 * dt; // gravity
        const drag = Math.exp(-2.6 * dt);
        this.vx[i] *= drag;
        this.vy[i] *= drag;
      }
      this.x[i] += this.vx[i] * dt;
      this.y[i] += this.vy[i] * dt;
      i++;
    }
  }

  private remove(i: number) {
    if (this.kind[i] === EMBER) this.embers--;
    else this.ash--;
    const last = --this.count;
    if (i === last) return;
    this.x[i] = this.x[last];
    this.y[i] = this.y[last];
    this.vx[i] = this.vx[last];
    this.vy[i] = this.vy[last];
    this.age[i] = this.age[last];
    this.life[i] = this.life[last];
    this.size[i] = this.size[last];
    this.kind[i] = this.kind[last];
    this.seed[i] = this.seed[last];
  }

  /**
   * Fill `vertices` with renderable data. Colors are premultiplied.
   * `fadeTop`/`fadeBottom` softly hide particles near the overlay edges.
   */
  writeVertices(time: number, height: number, dark: boolean): number {
    const v = this.vertices;
    for (let i = 0; i < this.count; i++) {
      const o = i * FLOATS_PER_PARTICLE;
      const k = this.age[i] / this.life[i];
      const y = this.y[i];
      const edge = Math.min(1, Math.max(0, Math.min(y / 40, (height - y) / 40)));
      let r: number, g: number, b: number, a: number, size: number;
      if (this.kind[i] === EMBER) {
        const heat = 1 - k;
        const flicker = 0.75 + 0.25 * Math.sin(time * 38 + this.seed[i] * 50);
        // white-yellow → orange → deep red
        r = 1;
        g = 0.18 + 0.75 * heat * heat;
        b = 0.05 + 0.5 * heat * heat * heat;
        a = Math.min(1, (1 - k) * 2.2) * flicker * edge;
        size = this.size[i] * (0.6 + 0.6 * heat);
        if (!dark) a = Math.min(1, a * 1.1);
      } else {
        const glow = Math.max(0, 1 - k * 4); // freshly detached flakes still glow
        const fade = Math.min(1, (1 - k) * 3);
        r = 0.16 + 0.75 * glow;
        g = 0.14 + 0.28 * glow;
        b = 0.13 + 0.04 * glow;
        if (dark && glow === 0) {
          r = g = 0.36;
          b = 0.34;
        }
        a = 0.85 * fade * edge;
        size = this.size[i];
      }
      v[o] = this.x[i];
      v[o + 1] = y;
      v[o + 2] = size;
      v[o + 3] = this.kind[i] + this.seed[i] * 0.99;
      v[o + 4] = r * a;
      v[o + 5] = g * a;
      v[o + 6] = b * a;
      v[o + 7] = a;
    }
    return this.count;
  }
}
