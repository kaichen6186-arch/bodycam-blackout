export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function damp(a: number, b: number, lambda: number, dt: number): number {
  return lerp(a, b, 1 - Math.exp(-lambda * dt));
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2D(ix: number, iy: number, seed: number): number {
  let n = ix * 374761393 + iy * 668265263 + seed * 1442695041;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

export function tileableValueNoise(x: number, y: number, period: number, seed: number): number {
  const fx = ((x % period) + period) % period;
  const fy = ((y % period) + period) % period;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const tx = fx - x0;
  const ty = fy - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);

  const n00 = hash2D(x0, y0, seed);
  const n10 = hash2D(x1, y0, seed);
  const n01 = hash2D(x0, y1, seed);
  const n11 = hash2D(x1, y1, seed);

  const nx0 = lerp(n00, n10, sx);
  const nx1 = lerp(n01, n11, sx);
  return lerp(nx0, nx1, sy);
}

export function tileableFbm(
  u: number,
  v: number,
  basePeriod: number,
  octaves: number,
  seed: number
): number {
  let value = 0;
  let amp = 0.5;
  let norm = 0;
  let period = basePeriod;
  for (let i = 0; i < octaves; i++) {
    value += tileableValueNoise(u * period, v * period, period, seed + i * 101) * amp;
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return value / norm;
}

export class SpringDamper1D {
  value: number;
  velocity = 0;
  target: number;
  stiffness: number;
  damping: number;

  constructor(initial = 0, stiffness = 180, damping = 18) {
    this.value = initial;
    this.target = initial;
    this.stiffness = stiffness;
    this.damping = damping;
  }

  impulse(vel: number): void {
    this.velocity += vel;
  }

  update(dt: number): number {
    const safeDt = Math.min(dt, 0.05);
    const force = (this.target - this.value) * this.stiffness;
    this.velocity += (force - this.velocity * this.damping) * safeDt;
    this.value += this.velocity * safeDt;
    return this.value;
  }

  reset(val = 0): void {
    this.value = val;
    this.target = val;
    this.velocity = 0;
  }
}

export class SpringDamper3D {
  x: SpringDamper1D;
  y: SpringDamper1D;
  z: SpringDamper1D;

  constructor(stiffness = 180, damping = 18) {
    this.x = new SpringDamper1D(0, stiffness, damping);
    this.y = new SpringDamper1D(0, stiffness, damping);
    this.z = new SpringDamper1D(0, stiffness, damping);
  }

  setTarget(tx: number, ty: number, tz: number): void {
    this.x.target = tx;
    this.y.target = ty;
    this.z.target = tz;
  }

  impulse(ix: number, iy: number, iz: number): void {
    this.x.impulse(ix);
    this.y.impulse(iy);
    this.z.impulse(iz);
  }

  update(dt: number): void {
    this.x.update(dt);
    this.y.update(dt);
    this.z.update(dt);
  }

  reset(): void {
    this.x.reset(0);
    this.y.reset(0);
    this.z.reset(0);
  }
}
