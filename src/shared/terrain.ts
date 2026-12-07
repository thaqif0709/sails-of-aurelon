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

/** Tidehaven, the hub town: its centre (the fountain), the level its streets stand at, and its rough radius. */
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

// ───────────────────────── Tidehaven ─────────────────────────
//
// The hub island is drawn from a plan rather than a circle: a coastline made of a few
// overlapping lobes with bays bitten out of it, a hill behind the town, a rocky western
// headland, a sand spit to the south-east, and the town itself, whose streets, quay and
// building lots are pressed flat into the ground at HUB.ground. All positions are metres
// from the island's centre; +X is east, +Z is south, toward the harbour.

/** A building lot: the piece that stands there, and its footprint (front faces +Z before rot). */
export interface HavenLot { id: string; alt?: string; x: number; z: number; rot: number; w: number; d: number }

const HALF = Math.PI / 2;
/** Yaw that turns a piece's front (+Z) to face the point (tx, tz) from (x, z). */
const faceTo = (x: number, z: number, tx: number, tz: number) => Math.atan2(tx - x, tz - z);

/** Every building in town. The town lays these out; the ground under each is level. */
export const HAVEN_LOTS: HavenLot[] = [
  // The tavern looks east across the square; the shipwright works the shore by the slip.
  { id: 'tavern', x: -33.5, z: -3, rot: HALF, w: 17.8, d: 16.5 },
  { id: 'shipwright', x: 33, z: 47, rot: 0, w: 22, d: 18 },
  // The chapel stands at the north-east corner of the square, under the hill.
  { id: 'chapel', x: 21.5, z: -28, rot: faceTo(21.5, -28, 4, -8), w: 6, d: 9 },
  // Harbour street: houses down both sides, warehouses on the quay.
  { id: 'house-row', alt: 'house-a', x: -19.5, z: 32, rot: HALF, w: 12, d: 7 },
  { id: 'house-tall', alt: 'house-b', x: -25, z: 45.5, rot: HALF, w: 5, d: 7 },
  { id: 'house-stone', alt: 'house-b', x: 1.5, z: 33, rot: -HALF, w: 6, d: 6 },
  { id: 'warehouse', alt: 'house-a', x: -43, z: 47.5, rot: 0, w: 14, d: 9 },
  { id: 'warehouse', alt: 'house-b', x: 5, z: 46.5, rot: 0, w: 14, d: 9 },
  // Tanners' lane, north-west of the square.
  { id: 'house-a', x: -27, z: -30, rot: 0.15, w: 7, d: 7 },
  { id: 'house-wide', alt: 'house-b', x: -42, z: -31.5, rot: -0.1, w: 11, d: 7 },
  { id: 'cottage', alt: 'house-a', x: -55, z: -27.5, rot: 0.25, w: 4.5, d: 5 },
  { id: 'house-b', x: -51, z: -11.5, rot: Math.PI + 0.08, w: 7, d: 7 },
  // Chapel steps, the lane up toward the hill.
  { id: 'house-stone', alt: 'house-a', x: -12.5, z: -31, rot: HALF, w: 6, d: 6 },
  { id: 'house-tall', alt: 'house-b', x: 3.5, z: -32.5, rot: -HALF, w: 5, d: 7 },
  // Cove lane, east of the square.
  { id: 'house-corner', alt: 'house-b', x: 33, z: -5.5, rot: 0, w: 8, d: 8 },
  { id: 'house-a', x: 45, z: -4.5, rot: 0.1, w: 7, d: 7 },
  { id: 'cottage', alt: 'house-b', x: 54, z: -5, rot: -0.3, w: 4.5, d: 5 },
  { id: 'house-row', alt: 'house-a', x: 37, z: 13.5, rot: Math.PI, w: 12, d: 7 },
  { id: 'house-b', x: 51, z: 13, rot: Math.PI - 0.15, w: 7, d: 7 },
];

/** Round-ended polylines: smoothed once, then used for distances. */
function chaikin(pts: number[][], rounds: number): number[][] {
  let p = pts;
  for (let r = 0; r < rounds; r++) {
    const q: number[][] = [p[0]];
    for (let k = 0; k < p.length - 1; k++) {
      const a = p[k], b = p[k + 1];
      q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    q.push(p[p.length - 1]);
    p = q;
  }
  return p;
}

/** Paved ways leading off the square: hw is half the width, pts the centreline. */
export const HAVEN_PATHS: { name: string; hw: number; pts: number[][] }[] = [
  { name: 'Harbour Street', hw: 4.4, pts: chaikin([[-4, 17], [-7, 29], [-13, 42], [-17, 51], [-17, 58]], 2) },
  { name: "Tanners' Lane", hw: 2.6, pts: chaikin([[-15, -12], [-28, -21], [-42, -23], [-55, -19.5]], 2) },
  { name: 'Cove Lane', hw: 2.6, pts: chaikin([[18, -1.5], [34, 4], [47, 3], [54.5, 5]], 2) },
  { name: 'Chapel Steps', hw: 2.1, pts: chaikin([[-1.5, -17], [-5, -30], [-2.5, -41]], 2) },
  { name: 'Yard Alley', hw: 2.2, pts: chaikin([[13, 14], [22, 25], [28, 36]], 2) },
];

/**
 * The quay: flagstones along the harbour front. Its seaward strip (z0f..z1f) is a stone
 * wall built out over the beach, with steps down to each pier.
 */
export const HAVEN_QUAY = { x0: -52, x1: 15, z0: 52.5, z1: 63.4, fx0: -40, fx1: 6, fz: 66.2 };
/** Piers run south from the foot of the quay steps. */
export const HAVEN_PIERS = { xs: [-30, -4], z0: 69, z1: 111, top: 1.8, w: 4 };

/** The square's edge: an uneven round that grew, wider east to west. a = atan2(dz, dx). */
export function plazaRadius(a: number): number {
  return Math.min(26.8, 23.2 + 2.0 * Math.cos(2 * a) + 1.3 * Math.sin(3 * a + 2.1) + 0.8 * Math.sin(5 * a + 4.2));
}

function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const vx = bx - ax, vz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / (vx * vx + vz * vz || 1)));
  return Math.hypot(px - ax - vx * t, pz - az - vz * t);
}
function lineDist(px: number, pz: number, pts: number[][]): number {
  let best = Infinity;
  for (let k = 0; k < pts.length - 1; k++) best = Math.min(best, segDist(px, pz, pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1]));
  return best;
}
/** Signed distance to an axis-aligned box given by its bounds: negative inside. */
function boxDist(px: number, pz: number, x0: number, x1: number, z0: number, z1: number): number {
  const ox = Math.max(x0 - px, px - x1), oz = Math.max(z0 - pz, pz - z1);
  return ox > 0 && oz > 0 ? Math.hypot(ox, oz) : Math.max(ox, oz);
}
/** Signed distance to a lot's footprint, stretched by `front` metres out of its door side. */
function lotDist(l: HavenLot, px: number, pz: number, front = 0): number {
  const c = Math.cos(l.rot), s = Math.sin(l.rot);
  const dx = px - l.x, dz = pz - l.z;
  const lx = dx * c - dz * s, lz = dx * s + dz * c;
  return boxDist(lx, lz, -l.w / 2, l.w / 2, -l.d / 2, l.d / 2 + front);
}

/** Metres inside the paving (square, streets, quay) at a point; negative outside. */
export function havenPaved(dx: number, dz: number): number {
  let best = plazaRadius(Math.atan2(dz, dx)) - Math.hypot(dx, dz);
  for (const p of HAVEN_PATHS) {
    if (Math.abs(dx - p.pts[0][0]) > 80) continue;
    best = Math.max(best, p.hw - lineDist(dx, dz, p.pts));
  }
  const q = HAVEN_QUAY;
  best = Math.max(best, -boxDist(dx, dz, q.x0, q.x1, q.z0, q.z1), -boxDist(dx, dz, q.fx0, q.fx1, q.z1 - 1, q.fz));
  return best;
}

/** Metres to the nearest building wall (0 inside one). front widens each lot out of its door side. */
export function havenLotDist(dx: number, dz: number, front = 0): number {
  let best = Infinity;
  for (const l of HAVEN_LOTS) {
    if (Math.abs(dx - l.x) > 40 || Math.abs(dz - l.z) > 40) continue;
    best = Math.min(best, lotDist(l, dx, dz, front));
  }
  return Math.max(0, best);
}

/** Loose crates and the like that stand off the paving and want level ground: x, z, radius. */
const PADS = [[-30, 10.5, 4.5], [19, 31, 4.5]];

/** Metres to the nearest thing the town needs level ground under; 0 or less inside it. */
function townDist(dx: number, dz: number): number {
  if (Math.abs(dx) > 100 || dz > 100 || dz < -85) return 60;
  let best = Math.hypot(dx, dz) - 30;                                  // the market square
  best = Math.min(best, boxDist(dx, dz, -36, 2, 22, 61));               // the harbour street
  best = Math.min(best, -havenPaved(dx, dz) - 3);
  for (const l of HAVEN_LOTS) best = Math.min(best, lotDist(l, dx, dz) - 5);
  for (const p of PADS) best = Math.min(best, Math.hypot(dx - p[0], dz - p[1]) - p[2]);
  return best;
}

/** Distance to anything plants must keep clear of: paving, walls and doorways, piers, the slip. */
export function havenClear(dx: number, dz: number): number {
  let best = Math.min(-havenPaved(dx, dz), havenLotDist(dx, dz, 4));
  for (const p of PADS) best = Math.min(best, Math.hypot(dx - p[0], dz - p[1]) - p[2] + 1.5);
  for (const px of HAVEN_PIERS.xs) if (dz > 60) best = Math.min(best, Math.abs(dx - px) - 3);
  if (dz > 50) best = Math.min(best, Math.abs(dx - SLIP.x) - 6);
  return best;
}

const smax = (a: number, b: number, k: number) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + h * h * k * 0.25; };

// The coast: lobes of land (x, z, radius) joined smoothly ...
const LOBES = [[0, -5, 84], [-8, -62, 44], [38, 38, 36], [-46, 36, 42], [-50, -28, 34]];
// ... arms reaching out (ax, az, bx, bz, radius at a, radius at b) ...
const HEAD_W = [-66, 30, -90, 74, 14, 11];
const ARMS = [HEAD_W, [66, 36, 80, 76, 7.5, 6.5], [80, 76, 66, 103, 6.5, 4]];
// ... sea stacks off the headlands ...
const STACKS = [[-89, 95, 5.5], [-75, 104, 3.6], [44, -103, 5], [-98, -44, 4.5]];
// ... and bays bitten out: the harbour, the east cove, a notch in the west shore.
const BITES = [[-14, 118, 46], [90, -42, 33], [-106, 2, 25]];

function armSd(a: number[], dx: number, dz: number): number {
  const vx = a[2] - a[0], vz = a[3] - a[1];
  const t = Math.max(0, Math.min(1, ((dx - a[0]) * vx + (dz - a[1]) * vz) / (vx * vx + vz * vz)));
  return a[4] + (a[5] - a[4]) * t - Math.hypot(dx - a[0] - vx * t, dz - a[1] - vz * t);
}

/** Roughly metres inland of the waterline (negative: out to sea), before the shore's own wobble. */
function coastSd(dx: number, dz: number): number {
  let sd = -Infinity;
  for (const l of LOBES) sd = sd === -Infinity ? l[2] - Math.hypot(dx - l[0], dz - l[1]) : smax(sd, l[2] - Math.hypot(dx - l[0], dz - l[1]), 16);
  for (const a of ARMS) sd = smax(sd, armSd(a, dx, dz), 8);
  for (const b of BITES) sd = Math.min(sd, Math.hypot(dx - b[0], dz - b[1]) - b[2]);
  for (const s of STACKS) sd = Math.max(sd, s[2] - Math.hypot(dx - s[0], dz - s[1]));
  return sd;
}

/** How rocky the shore is here, 0 (sand) to 1 (cliff): the west headland, the stacks, the north coast. */
function rockiness(i: Island, dx: number, dz: number): number {
  let rk = 1 - smooth((-armSd(HEAD_W, dx, dz) - 4) / 14);
  for (const s of STACKS) rk = Math.max(rk, 1 - smooth((Math.hypot(dx - s[0], dz - s[1]) - s[2] - 2) / 6));
  const patch = smooth((fbm(dx * 0.022 + 3, dz * 0.022, i.seed + 7, 2) - 0.4) / 0.2);
  const north = smooth((-dz - 25) / 45);
  const cove = 1 - smooth((Math.hypot(dx - 90, dz + 42) - 37) / 14);
  const south = smooth((dz - 30) / 20);
  return Math.max(rk, Math.max(north * (0.35 + 0.65 * patch), 0.55 * patch * (1 - south)) * (1 - cove));
}

interface HavenPoint { h: number; rock: number; town: number }

function havenPoint(i: Island, d: number, dx: number, dz: number): HavenPoint {
  const td = townDist(dx, dz);
  const flat = 1 - smooth(td / 5);
  const town = 1 - smooth(td / 14);
  const wide = 1 - smooth(td / 34);
  const wobble = (fbm(dx * 0.013 + 9, dz * 0.013, i.seed + 2, 2) - 0.5) * 22 + (fbm(dx * 0.06, dz * 0.06, i.seed + 4, 2) - 0.5) * 6;
  const sd = coastSd(dx, dz) + wobble * (1 - wide);
  const rock = rockiness(i, dx, dz);
  const ripple = (fbm(dx * 0.05, dz * 0.05, i.seed, 2) - 0.5) * 0.6;
  let h: number;
  if (sd >= 0) {
    // The lie of the land: a hill behind the town with a shoulder to the north-west, a
    // rise on the west headland and a knoll over the cove, cut into rough terraces.
    const hill = 6.8 * smooth(1 - Math.hypot((dx + 8) / 54, (dz + 76) / 37));
    const shoulder = 3.2 * smooth(1 - Math.hypot(dx + 52, dz + 56) / 27);
    const crag = 4.2 * smooth(1 - (-armSd(HEAD_W, dx, dz) + 14) / 30);
    const knoll = 2.4 * smooth(1 - Math.hypot(dx - 50, dz + 58) / 24);
    let rise = Math.max(hill, shoulder) + crag + knoll;
    const step = rise / 2.3, f = Math.floor(step);
    rise += ((f + smooth((step - f - 0.3) / 0.4)) * 2.3 - rise) * 0.6;
    const roll = (fbm(dx * 0.045, dz * 0.045, i.seed + 21, 3) - 0.5) * 1.8;
    const land = HUB.ground + (rise + roll) * (1 - town);
    // The shore: sand shelving up to a grassy bank, or rock climbing straight out of the sea.
    const sand = sd < 8 ? sd / 8 : sd < 15 ? 1 + (HUB.ground - 1) * smooth((sd - 8) / 7) : HUB.ground + (sd - 15) * 0.4;
    const shore = sand + (sd * 1.5 + 0.1 - sand) * rock + ripple * smooth(sd / 4) * (1 - town);
    h = Math.min(land, shore);
    h += (HUB.ground - h) * flat;
  } else {
    const out = -sd * (1 + rock * 0.8);
    h = out < 18 ? -4.5 * Math.pow(out / 18, 0.85) : -4.5 - 11.5 * smooth((out - 18) / 45);
    h += ripple * smooth(out / 8);
  }
  // Below the quay wall the beach is cut down, so the piers stand clear on their posts.
  const q = HAVEN_QUAY;
  if (dz > q.z1 + 0.2) {
    const k = smooth((dx - q.fx0 + 6) / 4) * smooth((q.fx1 + 6 - dx) / 4);
    h = Math.min(h, h + (1.0 - h) * k);
  }
  // Out past the shelf the bottom falls away to the open seabed.
  if (h < 0) h += (SEABED - h) * smooth((d - 128) / 28) * smooth(-h / 5);
  return { h, rock, town };
}

/** What the ground is like at a world point on Tidehaven: for colouring and planting. */
export function havenSurface(x: number, z: number): { rock: number; town: number; paved: number; clear: number } {
  const dx = x - HUB.x, dz = z - HUB.z;
  const i = ISLANDS[0];
  return { rock: rockiness(i, dx, dz), town: 1 - smooth(townDist(dx, dz) / 14), paved: havenPaved(dx, dz), clear: havenClear(dx, dz) };
}

/** The shipwright's slip: a ramp cut into the shore below the yard, then a channel to open water. */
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
  return Math.min(havenPoint(i, d, dx, dz).h, slipCut(dx, dz));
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
  const step = Math.max(1.4, i.r / 48);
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
