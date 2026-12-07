/**
 * The shape of the world: islands, seabed and trenches, and the exact ground height.
 * Pure maths with no rendering, shared by the game and the sea server (which runs this
 * file directly with Node's type stripping, hence the .ts import).
 */
import { fbm } from '../world/noise.ts';

export type IslandKind = 'outpost' | 'palms' | 'rocky' | 'ruins' | 'atoll' | 'shrine' | 'haven';

export interface Island {
  name: string;
  x: number;
  z: number;
  r: number;
  h: number;
  kind: IslandKind;
  seed: number;
}

/** The starting waters of the Shallows. Deterministic so every client builds the same sea. */
export const ISLANDS: Island[] = [
  { name: 'Tidehaven', x: -260, z: -40, r: 95, h: 3, kind: 'haven', seed: 113 },
  { name: 'Dawnwatch', x: 0, z: -170, r: 72, h: 14, kind: 'outpost', seed: 11 },
  { name: 'Palm Key', x: 270, z: -390, r: 46, h: 9, kind: 'palms', seed: 23 },
  { name: 'Gull Rock', x: -290, z: -310, r: 42, h: 30, kind: 'rocky', seed: 37 },
  { name: 'Shard of Aurelon', x: 140, z: -780, r: 84, h: 24, kind: 'ruins', seed: 41 },
  { name: 'Twin Sisters', x: -530, z: -660, r: 56, h: 18, kind: 'palms', seed: 53 },
  { name: 'Little Sister', x: -430, z: -760, r: 34, h: 12, kind: 'palms', seed: 59 },
  { name: 'Lantern Cay', x: 540, z: -110, r: 40, h: 10, kind: 'shrine', seed: 67 },
  { name: 'Old Spire', x: -140, z: -1180, r: 62, h: 34, kind: 'rocky', seed: 71 },
  { name: 'Driftwood Atoll', x: 680, z: -920, r: 96, h: 5, kind: 'atoll', seed: 83 },
  { name: 'Far Palms', x: -920, z: -260, r: 70, h: 20, kind: 'palms', seed: 97 },
  { name: 'Saltglass Isle', x: 980, z: -480, r: 50, h: 16, kind: 'palms', seed: 101 },
];

export const SEABED = -30;
/** Dawnwatch village, on the beach facing the starting waters. */
export const VILLAGE = { x: 0, z: -153 };

/** Tidehaven, the hub town: a flat round plateau for the town, a beach, and deep water off the harbour. */
export const HUB = (() => {
  const i = { x: -260, z: -40, r: 95 };
  return { ...i, ground: 3, plateau: i.r * 0.62 };
})();

/**
 * Safe harbours: inside these circles nobody can be hurt, and sharks and monsters keep
 * out. Shared by the game and the sea server.
 */
export const SAFE_ZONES = [{ name: 'Tidehaven', x: HUB.x, z: HUB.z, r: HUB.r * 1.75 }]; // the whole harbour, spawn included
export function safeAt(x: number, z: number): string | null {
  for (const s of SAFE_ZONES) if (Math.hypot(x - s.x, z - s.z) < s.r) return s.name;
  return null;
}

const smooth = (t: number) => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k); };

/** The shipwright's slip: a ramp cut into the east shore, then a channel to open water. */
export const SLIP = { x: 29, z0: 52, w: 8 };
function slipCut(dx: number, dz: number): number {
  if (dz < SLIP.z0 - 1) return Infinity;
  const half = SLIP.w / 2 + Math.max(0, dz - 62) * 0.25;
  const side = Math.abs(dx - SLIP.x) - half;
  if (side > 3) return Infinity;
  const floor = Math.max(-6, HUB.ground - 0.5 - (dz - SLIP.z0) / 3);
  // Steep banks either side of the cut.
  return floor + Math.max(0, side) * 2.5;
}

function havenHeight(i: Island, d: number, dx: number, dz: number): number {
  return Math.min(havenBase(i, d, dx, dz), slipCut(dx, dz));
}

function havenBase(i: Island, d: number, dx: number, dz: number): number {
  const dn = d / i.r;
  if (dn < 0.62) return HUB.ground;
  const ripple = (fbm(dx * 0.05, dz * 0.05, i.seed, 2) - 0.5) * 0.6;
  // A grassy bank down to the sand, then the beach, then the harbour shelf.
  if (dn < 0.76) return HUB.ground + (0.7 - HUB.ground) * smooth((dn - 0.62) / 0.14);
  if (dn < 0.98) return 0.7 + (-3.5 - 0.7) * smooth((dn - 0.76) / 0.22) + ripple * smooth((dn - 0.76) / 0.1);
  if (dn < 1.5) return -3.5 + (-16 + 3.5) * smooth((dn - 0.98) / 0.52) + ripple;
  return -16 + (SEABED + 16) * smooth((dn - 1.5) / 0.2);
}

function islandHeight(i: Island, x: number, z: number): number {
  const dx = x - i.x, dz = z - i.z;
  const d = Math.hypot(dx, dz);
  if (d > i.r * 1.7) return SEABED;
  if (i.kind === 'haven') return havenHeight(i, d, dx, dz);
  const warp = 0.72 + 0.56 * fbm(dx * 0.018 + i.seed, dz * 0.018 - i.seed, i.seed, 3);
  const dn = d / (i.r * warp);
  const detail = fbm(dx * 0.06, dz * 0.06, i.seed + 5, 3) - 0.5;

  if (i.kind === 'atoll') {
    const lagoon = dn < 0.72 ? -2.6 + detail * 1.2 : SEABED;
    const ring = Math.max(0, 1 - Math.abs(dn - 0.8) / 0.2);
    const r = -6 + (i.h + 6) * Math.pow(ring, 0.8) + detail * 2 * ring;
    const outer = dn < 1.25 ? -10 + 10 * (1.25 - dn) : SEABED;
    return Math.max(lagoon, r, outer, SEABED);
  }

  const s = Math.max(0, 1 - dn);
  let shape: number;
  if (i.kind === 'rocky') shape = Math.pow(s, 0.55);
  else shape = s * s * (3 - 2 * s);
  let h = -12 + (i.h + 12) * shape + detail * i.h * 0.45 * s;
  // A soft beach shelf around sea level.
  if (h > -1.5 && h < 2.2 && i.kind !== 'rocky') h = -1.5 + (h + 1.5) * 0.55;
  if (i.kind === 'rocky') {
    // Sea stacks and a spire.
    const stack = Math.max(0, 1 - Math.hypot(dx - i.r * 0.35, dz + i.r * 0.2) / (i.r * 0.18));
    h = Math.max(h, -12 + (i.h * 1.6) * Math.pow(stack, 0.4));
  }
  // Fade to the seabed at the edge of the island's footprint.
  const edge = Math.max(0, Math.min(1, (dn - 1.1) / 0.5));
  return h * (1 - edge) + Math.max(SEABED, -14) * edge;
}

/** The open-sea floor: low dunes around 30 m down. */
export function seabedHeight(x: number, z: number): number {
  let h = SEABED + (fbm(x * 0.012, z * 0.012, 404, 3) - 0.5) * 9 + Math.sin(x * 0.09 + Math.sin(z * 0.05) * 2) * 0.5;
  for (const t of TRENCHES) {
    const d = Math.hypot(x - t.x, z - t.z) / t.r;
    if (d < 1) { const k = 1 - d * d; h = Math.min(h, h + (t.depth - SEABED) * k * k * (3 - 2 * k)); }
  }
  return h;
}

/** Deep trenches in the open sea, where the oldest wrecks lie. */
export const TRENCHES = [
  { name: 'Saltglass Deep', x: 827, z: -555, r: 55, depth: -50 },
  { name: 'Spire Deep', x: -111, z: -1013, r: 55, depth: -50 },
];

/**
 * Each island's terrain is a grid of flat triangles. Heights for walking come from the
 * very same triangles, so feet meet the ground you see.
 */
export interface HeightGrid { x0: number; z0: number; step: number; n: number; h: Float32Array }
const grids = new Map<Island, HeightGrid>();

export function islandGrid(i: Island): HeightGrid {
  let g = grids.get(i);
  if (g) return g;
  const ext = i.r * 1.55;
  const step = Math.max(2.2, i.r / 28);
  const n = Math.ceil((ext * 2) / step);
  const h = new Float32Array((n + 1) * (n + 1));
  const x0 = i.x - ext, z0 = i.z - ext;
  for (let gx = 0; gx <= n; gx++) for (let gz = 0; gz <= n; gz++) h[gx * (n + 1) + gz] = islandHeight(i, x0 + gx * step, z0 + gz * step);
  g = { x0, z0, step, n, h };
  grids.set(i, g);
  return g;
}

function gridHeight(g: HeightGrid, x: number, z: number): number {
  const fx = (x - g.x0) / g.step, fz = (z - g.z0) / g.step;
  if (fx < 0 || fz < 0 || fx >= g.n || fz >= g.n) return -Infinity;
  const gx = Math.floor(fx), gz = Math.floor(fz);
  const u = fx - gx, v = fz - gz;
  const N = g.n + 1;
  const h00 = g.h[gx * N + gz], h10 = g.h[(gx + 1) * N + gz], h01 = g.h[gx * N + gz + 1], h11 = g.h[(gx + 1) * N + gz + 1];
  if ((gx + gz) % 2 === 0) {
    // Triangles (00, 01, 11) and (00, 11, 10), split on the 00-11 diagonal.
    return v >= u ? h00 + (h11 - h01) * u + (h01 - h00) * v : h00 + (h10 - h00) * u + (h11 - h10) * v;
  }
  // Triangles (00, 01, 10) and (10, 01, 11), split on the 01-10 diagonal.
  return u + v <= 1 ? h00 + (h10 - h00) * u + (h01 - h00) * v : h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
}

/** Ground height at world (x, z), exactly as drawn: the island mesh there, or the seabed. */
export function terrainHeight(x: number, z: number): number {
  let h = seabedHeight(x, z);
  for (const i of ISLANDS) {
    const dx = x - i.x, dz = z - i.z;
    const ext = i.r * 1.55;
    if (Math.abs(dx) > ext || Math.abs(dz) > ext) continue;
    h = Math.max(h, gridHeight(islandGrid(i), x, z));
  }
  return h;
}

export function nearestIsland(x: number, z: number): { island: Island; dist: number } {
  let best = ISLANDS[0];
  let bd = Infinity;
  for (const i of ISLANDS) {
    const d = Math.hypot(x - i.x, z - i.z) - i.r;
    if (d < bd) { bd = d; best = i; }
  }
  return { island: best, dist: bd };
}
