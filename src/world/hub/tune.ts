/**
 * The tavern bard's tunes, made up from the shared sea clock. Which tune, which bar and
 * which note are all worked out from the clock alone, so everyone in the tavern hears the
 * same jig at the same moment, and walking in joins it mid-tune. Nothing is sent.
 */

/** One eighth note, in ms. A 6/8 jig at about 110 dotted crotchets a minute. */
export const EIGHTH = 180;
const BAR = 6;
const PHRASE = 8 * BAR; // eight bars
/** A tune is AABB: two phrases, each played twice. */
export const TUNE_EIGHTHS = PHRASE * 4;
export const TUNE_MS = TUNE_EIGHTHS * EIGHTH;

export interface Tune {
  /** Melody per eighth: a MIDI note to strike, 0 to hold the last one, -1 for silence. */
  mel: Int8Array;
  /** Bass root per bar (MIDI). */
  bass: number[];
  key: number;
  name: string;
}

function rng(seed: number) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

const NAMES_A = ['The Drowned', 'Old', 'The Salt', 'Black', 'The Widow', 'Merry', 'The Gull', 'Lantern', 'The Bell', 'Rum'];
const NAMES_B = ['Bosun', 'Mermaid', 'Reel', 'Anchor', 'Lass', 'Tide', 'Barrel', 'Kraken', 'Harbour', 'Fiddler'];

const cache = new Map<number, Tune>();

/** The tune with this number (tunes are numbered by the clock: floor(clock / TUNE_MS)). */
export function tuneAt(n: number): Tune {
  const hit = cache.get(n);
  if (hit) return hit;
  const r = rng(n * 7919 + 13);
  // D, G, A or E major / mixolydian: fiddle keys.
  const key = [62, 67, 69, 64][Math.floor(r() * 4)];
  const mixo = r() < 0.35;
  const scale = [0, 2, 4, 5, 7, 9, mixo ? 10 : 11];
  const deg = (d: number) => key + Math.floor(d / 7) * 12 + scale[((d % 7) + 7) % 7];
  // Chords by scale degree: I, IV, V, vi.
  const progA = [[0, 0, 3, 4, 0, 0, 4, 0], [0, 3, 0, 4, 0, 5, 4, 0]][Math.floor(r() * 2)];
  const progB = [[3, 3, 0, 0, 3, 3, 4, 0], [5, 3, 0, 4, 5, 3, 4, 0]][Math.floor(r() * 2)];
  // Jig rhythms for one bar: 1 = strike, 0 = hold.
  const rhythms = [[1, 1, 1, 1, 1, 1], [1, 0, 1, 1, 1, 1], [1, 1, 1, 1, 0, 1], [1, 0, 1, 1, 0, 1], [1, 1, 1, 1, 0, 0]];
  const phrase = (prog: number[], high: number): number[] => {
    const out: number[] = [];
    let d = high + 2;
    for (let b = 0; b < 8; b++) {
      const root = prog[b];
      const tones = [root, root + 2, root + 4];
      const rh = b === 7 ? [1, 0, 0, 1, 0, 0] : rhythms[Math.floor(r() * rhythms.length)];
      for (let k = 0; k < BAR; k++) {
        if (!rh[k]) { out.push(0); continue; }
        // Strong beats land on chord tones; others step.
        if (k === 0 || k === 3) {
          let best = tones[0] + high, bd = 99;
          for (const t of tones) for (const o of [-7, 0, 7]) {
            const c = t + o + high;
            const dist = Math.abs(c - d) + (r() < 0.3 ? 1 : 0);
            if (dist < bd) { bd = dist; best = c; }
          }
          d = best;
        } else d += r() < 0.5 ? (r() < 0.5 ? 1 : -1) : (r() < 0.5 ? 2 : -1);
        d = Math.max(high - 2, Math.min(high + 9, d));
        if (b === 7 && k === 3) d = high + 7; // land on the octave tonic
        out.push(deg(d));
      }
    }
    return out;
  };
  const A = phrase(progA, 0), B = phrase(progB, 3);
  const A2 = A.slice(); A2[PHRASE - 3] = deg(7); // second ending
  const mel = new Int8Array([...A, ...A2, ...B, ...B]);
  const bass = [...progA, ...progA, ...progB, ...progB].map((c) => deg(c) - 24);
  const name = `${NAMES_A[Math.floor(r() * NAMES_A.length)]} ${NAMES_B[Math.floor(r() * NAMES_B.length)]}`;
  const t: Tune = { mel, bass, key, name };
  cache.set(n, t);
  if (cache.size > 8) cache.delete(cache.keys().next().value!);
  return t;
}

/** Does the bard play now? Dusk till dawn, resting one tune in four. dayT: 0..1 of the day. */
export function bardPlaying(clock: number, dayT: number): boolean {
  const night = dayT > 0.7 || dayT < 0.24;
  return night && Math.floor(clock / TUNE_MS) % 4 !== 3;
}
