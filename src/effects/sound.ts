/**
 * Procedural effect sounds with the Web Audio API (fire, shredder, bomb).
 * Fire: a soft ignition whoosh, a low burning roar and paper-like crackles. No assets, no network.
 * The AudioContext is created lazily on the first (user-initiated) burn and
 * suspended again when idle.
 */

import { BOMB_TIMING } from './bomb';
import type { EffectKind } from '../shared/settings';

let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;
let idleTimer: ReturnType<typeof setTimeout> | undefined;

function getContext(): AudioContext | null {
  if (typeof AudioContext === 'undefined') return null;
  if (!ctx) {
    ctx = new AudioContext();
    const len = ctx.sampleRate * 2;
    noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }
  return ctx;
}

function noiseSource(ac: AudioContext): AudioBufferSourceNode {
  const src = ac.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  return src;
}

interface Voice {
  ac: AudioContext;
  now: number;
  dur: number;
  master: GainNode;
}

function begin(durationMs: number, volume: number, tail = 800): Voice | null {
  const ac = getContext();
  if (!ac || volume <= 0) return null;
  void ac.resume();
  clearTimeout(idleTimer);
  const master = ac.createGain();
  master.gain.value = Math.min(1, volume) * 0.7;
  master.connect(ac.destination);
  idleTimer = setTimeout(() => {
    master.disconnect();
    void ctx?.suspend();
  }, durationMs + tail);
  return { ac, now: ac.currentTime + 0.01, dur: durationMs / 1000, master };
}

/** Gain envelope helper: [time, value] points after `0.0001` at the start. */
function env(g: GainNode, points: [number, number][]) {
  g.gain.setValueAtTime(0.0001, points[0][0]);
  for (const [t, v] of points.slice(1)) g.gain.exponentialRampToValueAtTime(Math.max(0.0001, v), t);
}

function noiseBurst(v: Voice, start: number, end: number, filter: BiquadFilterType, freq: number, gain: GainNode, q = 0.8) {
  const src = noiseSource(v.ac);
  const f = v.ac.createBiquadFilter();
  f.type = filter;
  f.frequency.value = freq;
  f.Q.value = q;
  src.connect(f).connect(gain).connect(v.master);
  src.start(start, Math.random() * 1.5);
  src.stop(end + 0.05);
  return f;
}

/** Sound for any effect; timings follow each effect's animation timeline. */
export function playEffectSound(effect: EffectKind, durationMs: number, volume: number): void {
  if (effect === 'shred') playShredSound(durationMs, volume);
  else if (effect === 'bomb') playBombSound(durationMs, volume);
  else playBurnSound(durationMs, volume);
}

/** Shredder: electric motor hum with paper being torn through cutters. */
function playShredSound(durationMs: number, volume: number): void {
  const v = begin(durationMs, volume);
  if (!v) return;
  const { ac, now, dur } = v;
  const on = now + dur * 0.06;
  const off = now + dur * 0.88;

  // Motor: two detuned saws through a lowpass, slight speed wobble.
  const motorGain = ac.createGain();
  env(motorGain, [[on, 0], [on + 0.12, 0.16], [off - 0.1, 0.14], [off + 0.15, 0.0001]]);
  const lp = ac.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 700;
  lp.connect(motorGain).connect(v.master);
  for (const f of [118, 121.5]) {
    const o = ac.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(f * 0.6, on);
    o.frequency.exponentialRampToValueAtTime(f, on + 0.15);
    o.frequency.setValueAtTime(f, off - 0.05);
    o.frequency.exponentialRampToValueAtTime(f * 0.5, off + 0.15);
    o.connect(lp);
    o.start(on);
    o.stop(off + 0.2);
  }

  // Paper: bandpassed noise, chopped by a fast LFO (cutter teeth).
  const feedStart = now + dur * 0.1;
  const feedEnd = now + dur * 0.8;
  const paperGain = ac.createGain();
  env(paperGain, [[feedStart, 0], [feedStart + 0.08, 0.5], [feedEnd - 0.1, 0.42], [feedEnd + 0.08, 0.0001]]);
  const chop = ac.createGain();
  chop.gain.value = 0.5;
  const lfo = ac.createOscillator();
  lfo.frequency.value = 34;
  const lfoAmt = ac.createGain();
  lfoAmt.gain.value = 0.5;
  lfo.connect(lfoAmt).connect(chop.gain);
  lfo.start(feedStart);
  lfo.stop(feedEnd + 0.1);
  const src = noiseSource(ac);
  const bp = ac.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 2600;
  bp.Q.value = 0.7;
  src.connect(bp).connect(chop).connect(paperGain).connect(v.master);
  src.start(feedStart, Math.random());
  src.stop(feedEnd + 0.1);
}

/** Bomb: incoming whistle, landing thud, fuse hiss, then a deep boom with debris. */
function playBombSound(durationMs: number, volume: number, timing = BOMB_TIMING): void {
  const v = begin(durationMs, volume, 1600);
  if (!v) return;
  const { ac, now, dur } = v;
  const land = now + dur * timing.land;
  const boom = now + dur * timing.explode;

  // Flight: falling whistle.
  {
    const o = ac.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(1500, now);
    o.frequency.exponentialRampToValueAtTime(700, land);
    const g = ac.createGain();
    env(g, [[now, 0], [now + 0.06, 0.07], [land - 0.02, 0.09], [land + 0.01, 0.0001]]);
    o.connect(g).connect(v.master);
    o.start(now);
    o.stop(land + 0.05);
    const wg = ac.createGain();
    env(wg, [[now, 0], [now + (land - now) * 0.7, 0.18], [land, 0.0001]]);
    noiseBurst(v, now, land, 'bandpass', 900, wg, 1.2);
  }
  // Landing thud.
  {
    const o = ac.createOscillator();
    o.frequency.setValueAtTime(140, land);
    o.frequency.exponentialRampToValueAtTime(45, land + 0.15);
    const g = ac.createGain();
    env(g, [[land, 0], [land + 0.008, 0.5], [land + 0.2, 0.0001]]);
    o.connect(g).connect(v.master);
    o.start(land);
    o.stop(land + 0.25);
  }
  // Fuse hiss, getting louder.
  {
    const g = ac.createGain();
    env(g, [[land, 0], [land + 0.05, 0.05], [boom - 0.01, 0.16], [boom + 0.01, 0.0001]]);
    noiseBurst(v, land, boom, 'highpass', 4200, g);
  }
  // Boom: noise body sweeping down + sub thump.
  {
    const g = ac.createGain();
    env(g, [[boom, 0], [boom + 0.006, 1.0], [boom + 0.25, 0.45], [boom + 1.4, 0.0001]]);
    const f = noiseBurst(v, boom, boom + 1.4, 'lowpass', 2400, g, 0.5);
    f.frequency.setValueAtTime(2400, boom);
    f.frequency.exponentialRampToValueAtTime(140, boom + 0.9);
    const o = ac.createOscillator();
    o.frequency.setValueAtTime(90, boom);
    o.frequency.exponentialRampToValueAtTime(28, boom + 0.6);
    const og = ac.createGain();
    env(og, [[boom, 0], [boom + 0.01, 0.9], [boom + 0.7, 0.0001]]);
    o.connect(og).connect(v.master);
    o.start(boom);
    o.stop(boom + 0.75);
  }
  // Debris: scattered ticks.
  for (let i = 0; i < 26; i++) {
    const t = boom + 0.08 + Math.pow(Math.random(), 1.6) * Math.max(0.4, dur * (1 - timing.explode));
    const len = 0.005 + Math.random() * 0.02;
    const g = ac.createGain();
    env(g, [[t, 0], [t + 0.002, 0.08 + Math.random() * 0.25], [t + len, 0.0001]]);
    noiseBurst(v, t, t + len, 'highpass', 1800 + Math.random() * 4000, g);
  }
}

function playBurnSound(durationMs: number, volume: number): void {
  const v = begin(durationMs, volume);
  if (!v) return;
  const { ac, now, dur, master } = v;

  // Ignition: match strike + rising whoosh
  {
    const src = noiseSource(ac);
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 0.9;
    bp.frequency.setValueAtTime(350, now);
    bp.frequency.exponentialRampToValueAtTime(2600, now + 0.28);
    bp.frequency.exponentialRampToValueAtTime(900, now + 0.7);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.55, now + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.75);
    src.connect(bp).connect(g).connect(master);
    src.start(now, Math.random());
    src.stop(now + 0.8);
  }

  // Roar: low filtered noise swelling with the fire
  {
    const src = noiseSource(ac);
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 520;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.32, now + dur * 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(lp).connect(g).connect(master);
    src.start(now, Math.random());
    src.stop(now + dur + 0.05);
  }

  // Crackles: short high-passed noise ticks, densest mid-burn
  const crackles = Math.round(18 + dur * 22);
  for (let i = 0; i < crackles; i++) {
    const k = Math.pow(Math.random(), 0.8);
    const t = now + 0.08 + k * dur * 0.9;
    const len = 0.004 + Math.random() * 0.018;
    const src = noiseSource(ac);
    const hp = ac.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1400 + Math.random() * 3600;
    const g = ac.createGain();
    const peak = (0.15 + Math.random() * 0.55) * Math.sin(Math.PI * Math.min(1, k * 1.15));
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.001, peak), t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    src.connect(hp).connect(g).connect(master);
    src.start(t, Math.random() * 1.8);
    src.stop(t + len + 0.01);
  }
}
