/**
 * The burn field: for every point of the burning element, the normalized time
 * (0..1) at which the fire front reaches it. Built once per burn on the CPU so
 * the GPU renderer, the Canvas 2D fallback and the particle spawner all agree
 * on where the fire is.
 */

/**
 * Band positions in css px relative to the burn front (positive = already
 * burnt). Expressed in pixels (via the field gradient) so edges stay equally
 * crisp where the fire races and where it crawls. Shared by both renderers.
 */
export const BANDS = {
  scorchStart: -34, // browning begins
  charStart: -12, // blackening begins
  glowStart: -4, // incandescent rim
  hole: 4, // material is consumed after this
};

/** Burn front position for normalized animation time u ∈ [0,1]. */
export function frontAt(u: number): number {
  const p = Math.min(1, Math.max(0, u));
  // Slow ignition, then accelerating spread; overshoots so smoke and
  // residual glow can die out in the final ~15% of the animation.
  return -0.03 + 1.6 * (0.3 * p + 0.7 * p * p);
}

function hash(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function valueNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy, seed);
  const b = hash(ix + 1, iy, seed);
  const c = hash(ix, iy + 1, seed);
  const d = hash(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

export function fbm(x: number, y: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise(x, y, seed + i * 17);
    norm += amp;
    // rotate + scale to break grid alignment
    const nx = 1.6 * x + 1.2 * y;
    y = -1.2 * x + 1.6 * y;
    x = nx;
    amp *= 0.5;
  }
  return sum / norm;
}

export interface BurnField {
  width: number; // css px
  height: number;
  cols: number;
  rows: number;
  cell: number; // css px per cell
  data: Float32Array; // ignition time 0..1, row-major, row 0 = top
  grad: Float32Array; // |∇t| per css px, same layout
}

/** Lower bound for |∇t| so px distances stay bounded at the ignition point. */
export const MIN_GRAD = 0.0004;

/** Neighbour offsets for the spread: 8-connected plus knight moves to avoid octagonal fronts. */
const NEIGHBOURS: [number, number][] = [
  [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1],
  [2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2],
];

/**
 * Build the ignition-time field for a w×h element ignited at (ox, oy)
 * (element-local css px). Fire spreads from the ignition point over a noisy
 * "fuel" speed map (Dijkstra / fast-marching on a coarse grid), so the front
 * is contiguous, fingers out unevenly and climbs faster than it creeps down.
 */
export function buildField(w: number, h: number, ox: number, oy: number, seed: number): BurnField {
  const width = Math.max(1, w);
  const height = Math.max(1, h);
  const cell = Math.min(8, Math.max(3, Math.ceil(Math.max(width, height) / 150)));
  const cols = Math.ceil(width / cell) + 1;
  const rows = Math.ceil(height / cell) + 1;
  const n = cols * rows;
  const s = seed | 0;

  // Fuel speed map: large patches of fast/slow fuel plus fine fibre noise.
  const speed = new Float32Array(n);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * cell;
      const y = r * cell;
      const big = fbm(x / 85, y / 85, s + 3);
      const mid = fbm(x / 32 + 4.1, y / 32 + 1.7, s + 7);
      const k = Math.min(1, Math.max(0, (big - 0.32) / 0.36));
      speed[r * cols + c] = 0.12 + 1.9 * k * k * (3 - 2 * k) * (0.45 + mid);
    }
  }

  const data = new Float32Array(n).fill(Infinity);
  // Binary min-heap of (time, index)
  const heapT = new Float64Array(n * 16 + 1);
  const heapI = new Int32Array(n * 16 + 1);
  let size = 0;
  const push = (t: number, i: number) => {
    let k = size++;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (heapT[p] <= t) break;
      heapT[k] = heapT[p];
      heapI[k] = heapI[p];
      k = p;
    }
    heapT[k] = t;
    heapI[k] = i;
  };
  const pop = () => {
    const t = heapT[0];
    const i = heapI[0];
    const lt = heapT[--size];
    const li = heapI[size];
    let k = 0;
    for (;;) {
      let c = 2 * k + 1;
      if (c >= size) break;
      if (c + 1 < size && heapT[c + 1] < heapT[c]) c++;
      if (heapT[c] >= lt) break;
      heapT[k] = heapT[c];
      heapI[k] = heapI[c];
      k = c;
    }
    heapT[k] = lt;
    heapI[k] = li;
    return [t, i] as const;
  };

  const oc = Math.min(cols - 1, Math.max(0, Math.round(ox / cell)));
  const or = Math.min(rows - 1, Math.max(0, Math.round(oy / cell)));
  data[or * cols + oc] = 0;
  push(0, or * cols + oc);
  while (size > 0) {
    const [t, i] = pop();
    if (t > data[i]) continue;
    const r = (i / cols) | 0;
    const c = i - r * cols;
    for (const [dc, dr] of NEIGHBOURS) {
      const nc = c + dc;
      const nr = r + dr;
      if (nc < 0 || nr < 0 || nc >= cols || nr >= rows || (heapT.length <= size + 1)) continue;
      const j = nr * cols + nc;
      // Upward (dr < 0) spread is fast, downward slow.
      const dir = dr < 0 ? 0.6 : dr > 0 ? 1.3 : 1;
      const cost = (Math.hypot(dc, dr) * cell * dir) / ((speed[i] + speed[j]) * 0.5);
      const nt = t + cost;
      if (nt < data[j]) {
        data[j] = nt;
        push(nt, j);
      }
    }
  }

  for (let i = 0; i < n; i++) if (!Number.isFinite(data[i])) data[i] = 0;
  // Two separable box-blur passes remove grid-scale jitter from the spread;
  // fine organic detail is added back per pixel by the renderer.
  const tmp = new Float32Array(n);
  for (let pass = 0; pass < 2; pass++) {
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const a = data[r * cols + Math.max(0, c - 1)];
        const b = data[r * cols + Math.min(cols - 1, c + 1)];
        tmp[r * cols + c] = (a + data[r * cols + c] * 2 + b) / 4;
      }
    }
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const a = tmp[Math.max(0, r - 1) * cols + c];
        const b = tmp[Math.min(rows - 1, r + 1) * cols + c];
        data[r * cols + c] = (a + tmp[r * cols + c] * 2 + b) / 4;
      }
    }
  }
  // Normalize so the burnt *area* grows steadily: blend the raw arrival time
  // with its rank (CDF). A few slow pockets no longer stretch the timeline.
  let max = 0;
  for (let i = 0; i < n; i++) if (data[i] > max) max = data[i];
  const span = Math.max(1e-3, max);
  const order = new Uint32Array(n);
  for (let i = 0; i < n; i++) order[i] = i;
  order.sort((a, b) => data[a] - data[b]);
  const rank = new Float32Array(n);
  for (let k = 0; k < n; k++) rank[order[k]] = k / Math.max(1, n - 1);
  for (let i = 0; i < n; i++) data[i] = 0.65 * rank[i] + 0.35 * (data[i] / span);
  const grad = new Float32Array(n);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const l = data[r * cols + Math.max(0, c - 1)];
      const rr = data[r * cols + Math.min(cols - 1, c + 1)];
      const u = data[Math.max(0, r - 1) * cols + c];
      const d = data[Math.min(rows - 1, r + 1) * cols + c];
      const gx = (rr - l) / (2 * cell);
      const gy = (d - u) / (2 * cell);
      grad[r * cols + c] = Math.max(MIN_GRAD, Math.hypot(gx, gy));
    }
  }
  return { width, height, cols, rows, cell, data, grad };
}

/** Bilinear sample of the field at element-local css px. */
export function sampleField(field: BurnField, x: number, y: number, arr: Float32Array = field.data): number {
  const fx = Math.min(field.cols - 1.001, Math.max(0, x / field.cell));
  const fy = Math.min(field.rows - 1.001, Math.max(0, y / field.cell));
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = fx - ix;
  const ty = fy - iy;
  const i = iy * field.cols + ix;
  const d = arr;
  const a = d[i] + (d[i + 1] - d[i]) * tx;
  const b = d[i + field.cols] + (d[i + field.cols + 1] - d[i + field.cols]) * tx;
  return a + (b - a) * ty;
}

/** Signed distance in css px past the front (positive = burnt) at front position f. */
export function frontDistance(field: BurnField, f: number, x: number, y: number): number {
  return (f - sampleField(field, x, y)) / sampleField(field, x, y, field.grad);
}
