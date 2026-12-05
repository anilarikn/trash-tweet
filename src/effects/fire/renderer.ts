import type { BurnField } from './field';
import type { ParticleSystem } from './particles';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Static per-burn parameters handed to a renderer at creation. */
export interface SceneSetup {
  width: number; // overlay css px
  height: number;
  scale: number; // device px per css px (already capped)
  field: BurnField;
  bg: [number, number, number]; // 0..1
  dark: boolean;
  radius: number;
  seed: number;
  fx: boolean; // flames, smoke, particles (off for reduced motion)
  flameH: number;
  smokeH: number;
  smoke: number;
  intensity: number;
}

export interface FrameParams {
  f: number; // burn front
  u: number; // normalized time 0..1
  time: number; // seconds since ignition
  rect: Rect; // element rect, overlay-local css px
  origin: { x: number; y: number }; // overlay-local css px
}

export interface FireRenderer {
  /** false while still preparing (e.g. async shader compile), 'failed' if unusable. */
  ready?(): boolean | 'failed';
  render(frame: FrameParams, particles: ParticleSystem | null): void;
  dispose(): void;
}
