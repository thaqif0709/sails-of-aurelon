/**
 * Murmured speech in no language, synthesised the way old speech machines did it but
 * with the roughness that makes a voice sound alive.
 *
 * The source is a train of glottal pulses (the puffs of air through the vocal folds),
 * each one a little early or late (jitter) and a little louder or softer (shimmer), with
 * breath noise riding on every pulse. It runs through a cascade of four resonators (the
 * formants of the mouth and throat) whose frequencies glide sample by sample from sound
 * to sound. Stops, hisses and hums are made the same way, from the same source.
 *
 * The phrase itself (which sounds, how long, what pitch) is planned on the main thread
 * and handed to an AudioWorklet that renders it and then stops.
 */

/** One sound in a phrase: a target the voice glides toward over `dur` seconds. */
export interface Seg {
  dur: number;
  /** Pitch, Hz. */
  f0: number;
  /** Formant frequencies F1..F4, Hz. */
  F: [number, number, number, number];
  /** Voicing loudness 0..1. */
  voice: number;
  /** Frication (hiss) loudness 0..1, and the hiss's centre frequency. */
  hiss: number;
  hissF: number;
  /** How quickly the voice moves to this target (seconds); short for stops. */
  glide: number;
}

export const VOICE_WORKLET = /* js */ `
class MurmurVoice extends AudioWorkletProcessor {
  constructor(opts) {
    super();
    const o = opts.processorOptions;
    this.segs = o.segs;
    this.breath = o.breath;
    this.k = 0;
    this.segEnd = this.segs[0].dur;
    this.t = 0;
    const s = this.segs[0];
    this.f0 = s.f0; this.F = s.F.slice(); this.voice = 0; this.hiss = 0; this.hissF = s.hissF;
    this.ph = 0; this.jit = 1; this.shim = 1; this.prevFlow = 0;
    this.res = [0, 1, 2, 3, 4].map(() => ({ y1: 0, y2: 0, a: 0, b: 0, c: 0 }));
    this.BW = [70, 95, 150, 220];
    this.seed = o.seed || 1;
    this.done = false;
    this.tail = 0.25;
  }
  rnd() { this.seed = (this.seed * 1664525 + 1013904223) >>> 0; return this.seed / 4294967296; }
  coef(r, f, bw) {
    const T = 1 / sampleRate;
    r.c = -Math.exp(-2 * Math.PI * bw * T);
    r.b = 2 * Math.exp(-Math.PI * bw * T) * Math.cos(2 * Math.PI * f * T);
    r.a = 1 - r.b - r.c;
  }
  step(r, x) { const y = r.a * x + r.b * r.y1 + r.c * r.y2; r.y2 = r.y1; r.y1 = y; return y; }
  process(_in, outputs) {
    const out = outputs[0][0];
    if (!out) return !this.done;
    const T = 1 / sampleRate;
    for (let i = 0; i < out.length; i++) {
      this.t += T;
      while (this.k < this.segs.length && this.t > this.segEnd) { this.k++; if (this.k < this.segs.length) this.segEnd += this.segs[this.k].dur; }
      const s = this.k < this.segs.length ? this.segs[this.k] : null;
      // Glide toward the current target; after the last one, fade out.
      const g = s ? 1 - Math.exp(-T / s.glide) : 1 - Math.exp(-T / 0.04);
      const tv = s ? s.voice : 0, th = s ? s.hiss : 0;
      this.voice += (tv - this.voice) * g;
      this.hiss += (th - this.hiss) * g;
      if (s) {
        this.f0 += (s.f0 - this.f0) * g * 0.6;
        for (let j = 0; j < 4; j++) this.F[j] += (s.F[j] - this.F[j]) * g;
        this.hissF += (s.hissF - this.hissF) * g;
      } else if (this.voice < 0.002 && this.hiss < 0.002) {
        this.tail -= T;
        if (this.tail <= 0) { this.done = true; }
      }
      if ((i & 15) === 0) {
        for (let j = 0; j < 4; j++) this.coef(this.res[j], this.F[j], this.BW[j] * (1 + j * 0.1));
        this.coef(this.res[4], this.hissF, this.hissF * 0.35);
      }
      // Glottal pulse: a smooth open-and-close of the folds, once per period, with jitter.
      this.ph += this.f0 * this.jit * T;
      if (this.ph >= 1) {
        this.ph -= 1;
        this.jit = 1 + (this.rnd() - 0.5) * 0.035;
        this.shim = 1 + (this.rnd() - 0.5) * 0.22;
      }
      const ph = this.ph;
      let flow = 0;
      if (ph < 0.55) flow = 0.5 * (1 - Math.cos(Math.PI * ph / 0.55));
      else if (ph < 0.72) flow = Math.cos(0.5 * Math.PI * (ph - 0.55) / 0.17);
      const dflow = (flow - this.prevFlow) * 40;
      this.prevFlow = flow;
      const noise = this.rnd() * 2 - 1;
      // Breath rides on the open phase of each pulse.
      const src = this.voice * (dflow * this.shim + noise * this.breath * (0.25 + flow));
      let y = src;
      for (let j = 0; j < 4; j++) y = this.step(this.res[j], y);
      const h = this.step(this.res[4], noise * this.hiss) * 0.5;
      out[i] = (y * 0.12 + h);
    }
    for (let c = 1; c < outputs[0].length; c++) outputs[0][c].set(out);
    return !this.done;
  }
}
registerProcessor('murmur-voice', MurmurVoice);
`;

// Vowels: F1..F4 (an adult male; scaled for each voice).
const VOWELS: [number, number, number, number][] = [
  [730, 1090, 2440, 3400], // a (father)
  [530, 1840, 2480, 3500], // e (bed)
  [300, 2200, 2960, 3600], // i (see)
  [570, 840, 2410, 3300], // o (law)
  [330, 870, 2240, 3300], // u (boot)
  [500, 1400, 2400, 3400], // schwa
  [660, 1720, 2410, 3400], // ae (cat)
  [440, 1020, 2240, 3300], // oo (book)
];

interface VoiceLike { pitch: number; formant: number; pace: number }

/** Plan a phrase of nonsense syllables for this voice. */
export function planPhrase(v: VoiceLike, rnd: () => number = Math.random): Seg[] {
  const segs: Seg[] = [];
  const fs = v.formant;
  const sc = (F: [number, number, number, number]): [number, number, number, number] => [F[0] * fs, F[1] * fs, F[2] * fs, F[3] * fs];
  const n = 3 + Math.floor(rnd() * 7);
  const question = rnd() < 0.28;
  let last = VOWELS[5];
  const pace = v.pace;
  for (let k = 0; k < n; k++) {
    const along = k / Math.max(1, n - 1);
    const end = k === n - 1;
    const stressed = k === 0 || rnd() < 0.3;
    let f0 = v.pitch * (1.08 - 0.18 * along) * (stressed ? 1.1 : 1) * (1 + (rnd() - 0.5) * 0.06);
    if (end) f0 *= question ? 1.3 : 0.86;
    // The consonant before the vowel.
    const c = rnd();
    if (c < 0.3) { // stop (p, t, k, b, d, g): close, hold, then a short burst
      const voiced = rnd() < 0.5;
      segs.push({ dur: 0.045 / pace, f0, F: sc(last), voice: voiced ? 0.15 : 0, hiss: 0, hissF: 3000, glide: 0.008 });
      segs.push({ dur: 0.018 / pace, f0, F: sc(last), voice: voiced ? 0.4 : 0, hiss: 0.5, hissF: (1500 + rnd() * 2500) * fs, glide: 0.004 });
    } else if (c < 0.52) { // hiss (s, sh, f, h)
      const kind = rnd();
      segs.push({ dur: (0.06 + rnd() * 0.04) / pace, f0, F: sc(last), voice: kind < 0.25 ? 0.25 : 0, hiss: kind < 0.75 ? 0.35 : 0.2, hissF: (kind < 0.4 ? 5800 : kind < 0.75 ? 3200 : 1600) * fs, glide: 0.015 });
    } else if (c < 0.72) { // hum (m, n, l, w): voiced, dark, quieter
      segs.push({ dur: (0.05 + rnd() * 0.03) / pace, f0, F: sc([260, 1050, 2300, 3200]), voice: 0.45, hiss: 0, hissF: 3000, glide: 0.02 });
    }
    // The vowel.
    const V = VOWELS[Math.floor(rnd() * VOWELS.length)];
    const dur = (0.08 + rnd() * 0.08 + (stressed ? 0.05 : 0) + (end ? 0.1 : 0)) / pace;
    segs.push({ dur: dur * 0.5, f0, F: sc(V), voice: stressed ? 1 : 0.75, hiss: 0, hissF: 3000, glide: 0.03 });
    segs.push({ dur: dur * 0.5, f0: f0 * (end ? (question ? 1.08 : 0.94) : 0.98), F: sc(V), voice: stressed ? 0.85 : 0.65, hiss: 0, hissF: 3000, glide: 0.05 });
    last = V;
    if (!end && rnd() < 0.2) segs.push({ dur: (0.07 + rnd() * 0.1) / pace, f0, F: sc(last), voice: 0, hiss: 0, hissF: 3000, glide: 0.03 }); // between words
  }
  return segs;
}
