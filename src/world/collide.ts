/**
 * Solid things you can't walk or swim through: huts, the lighthouse, columns, tree
 * trunks, rocks, wreck hulls. Circles and rotated boxes, each with a height band, in a
 * coarse spatial hash. Also walkable platforms (the dock).
 */

export interface Circle { kind: 'c'; x: number; z: number; r: number; y0: number; y1: number }
export interface Box { kind: 'b'; x: number; z: number; hw: number; hd: number; rot: number; y0: number; y1: number }
export type Solid = Circle | Box;
export interface Platform { x: number; z: number; hw: number; hd: number; rot: number; top: number }

const CELL = 16;
const grid = new Map<string, Solid[]>();
export const platforms: Platform[] = [];

function key(cx: number, cz: number) { return cx + ',' + cz; }

function insert(s: Solid, reach: number) {
  const x0 = Math.floor((s.x - reach) / CELL), x1 = Math.floor((s.x + reach) / CELL);
  const z0 = Math.floor((s.z - reach) / CELL), z1 = Math.floor((s.z + reach) / CELL);
  for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
    const k = key(cx, cz);
    let list = grid.get(k);
    if (!list) grid.set(k, (list = []));
    list.push(s);
  }
}

export function addCircle(x: number, z: number, r: number, y0: number, y1: number) {
  insert({ kind: 'c', x, z, r, y0, y1 }, r);
}

export function addBoxSolid(x: number, z: number, w: number, d: number, rot: number, y0: number, y1: number) {
  insert({ kind: 'b', x, z, hw: w / 2, hd: d / 2, rot, y0, y1 }, Math.hypot(w, d) / 2);
}

export function addPlatform(x: number, z: number, w: number, d: number, rot: number, top: number) {
  platforms.push({ x, z, hw: w / 2, hd: d / 2, rot, top });
}

/** The highest platform top under (x, z) that a body at height y can stand on (within a step up). */
export function platformAt(x: number, z: number, y: number, step = 0.6): number {
  let best = -Infinity;
  for (const p of platforms) {
    const c = Math.cos(p.rot), s = Math.sin(p.rot);
    const dx = x - p.x, dz = z - p.z;
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    if (Math.abs(lx) <= p.hw && Math.abs(lz) <= p.hd && y >= p.top - step) best = Math.max(best, p.top);
  }
  return best;
}

/**
 * True if (x, z) lies under a platform too low to walk beneath and too high to step
 * onto from height y: the side of a pier, seen from the sand below it.
 */
export function underPlatform(x: number, z: number, y: number, step: number, head = 2.1, r = 0.35): boolean {
  for (const p of platforms) {
    if (p.top <= y + step || p.top > y + head) continue;
    const c = Math.cos(p.rot), s = Math.sin(p.rot);
    const dx = x - p.x, dz = z - p.z;
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    if (Math.abs(lx) <= p.hw + r && Math.abs(lz) <= p.hd + r) return true;
  }
  return false;
}

/** True if (x, z) is over a platform standing clear of the sea (a pier, a dock) that a hull would strike. */
export function platformHit(x: number, z: number, minTop = -0.5): boolean {
  for (const p of platforms) {
    if (p.top < minTop) continue;
    const c = Math.cos(p.rot), s = Math.sin(p.rot);
    const dx = x - p.x, dz = z - p.z;
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    if (Math.abs(lx) <= p.hw && Math.abs(lz) <= p.hd) return true;
  }
  return false;
}

/** The nearest platform edge within reach, for climbing out of the water. */
export function platformNear(x: number, z: number, reach: number): Platform | null {
  for (const p of platforms) {
    const c = Math.cos(p.rot), s = Math.sin(p.rot);
    const dx = x - p.x, dz = z - p.z;
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    if (Math.abs(lx) <= p.hw + reach && Math.abs(lz) <= p.hd + reach) return p;
  }
  return null;
}

/**
 * Push a body (radius r, feet at y, height h) out of every solid it overlaps.
 * Mutates and returns pos ({x, z}). Returns true if anything pushed.
 */
export function resolve(pos: { x: number; z: number }, y: number, r = 0.4, h = 1.8): boolean {
  const list = grid.get(key(Math.floor(pos.x / CELL), Math.floor(pos.z / CELL)));
  if (!list) return false;
  let hit = false;
  for (const s of list) {
    if (y > s.y1 || y + h < s.y0) continue;
    if (s.kind === 'c') {
      const dx = pos.x - s.x, dz = pos.z - s.z;
      const d = Math.hypot(dx, dz);
      const min = s.r + r;
      if (d < min) {
        const nx = d > 1e-4 ? dx / d : 1, nz = d > 1e-4 ? dz / d : 0;
        pos.x = s.x + nx * min;
        pos.z = s.z + nz * min;
        hit = true;
      }
    } else {
      // Into the box's frame (three.js rotation.y convention).
      const c = Math.cos(s.rot), sn = Math.sin(s.rot);
      const dx = pos.x - s.x, dz = pos.z - s.z;
      let lx = dx * c - dz * sn;
      let lz = dx * sn + dz * c;
      const ex = s.hw + r, ez = s.hd + r;
      if (Math.abs(lx) < ex && Math.abs(lz) < ez) {
        const px = ex - Math.abs(lx), pz = ez - Math.abs(lz);
        if (px < pz) lx = Math.sign(lx || 1) * ex;
        else lz = Math.sign(lz || 1) * ez;
        pos.x = s.x + lx * c + lz * sn;
        pos.z = s.z - lx * sn + lz * c;
        hit = true;
      }
    }
  }
  return hit;
}

/**
 * Rooms: the inside of a building you can walk into, as a rotated box from floor to
 * ceiling. While you stand in one, the camera is kept inside it, so walls and the ceiling
 * never come between you and the camera.
 */
export interface Room { x: number; z: number; hw: number; hd: number; rot: number; y0: number; y1: number }
export const rooms: Room[] = [];
export function addRoom(x: number, z: number, w: number, d: number, rot: number, y0: number, y1: number) {
  rooms.push({ x, z, hw: w / 2, hd: d / 2, rot, y0, y1 });
}
/** Same local frame as the other boxes: rotation about Y by rot. */
function toRoom(r: Room, x: number, z: number): [number, number] {
  const dx = x - r.x, dz = z - r.z, c = Math.cos(r.rot), s = Math.sin(r.rot);
  return [dx * c - dz * s, dx * s + dz * c];
}
export function roomAt(x: number, y: number, z: number): Room | null {
  for (const r of rooms) {
    if (y < r.y0 - 0.5 || y > r.y1) continue;
    const [lx, lz] = toRoom(r, x, z);
    if (Math.abs(lx) <= r.hw && Math.abs(lz) <= r.hd) return r;
  }
  return null;
}
/**
 * Pull a camera position toward `from` (a point inside the room) until it is inside the
 * room, `pad` metres clear of its walls and ceiling. Returns the fraction of the way kept.
 */
export function clampInRoom(r: Room, from: { x: number; y: number; z: number }, pos: { x: number; y: number; z: number }, pad = 0.3): number {
  const [ax, az] = toRoom(r, from.x, from.z), [bx, bz] = toRoom(r, pos.x, pos.z);
  let t = 1;
  const lim = (a: number, b: number, lo: number, hi: number) => {
    if (b > hi && b !== a) t = Math.min(t, Math.max(0, (hi - a) / (b - a)));
    if (b < lo && b !== a) t = Math.min(t, Math.max(0, (lo - a) / (b - a)));
  };
  lim(ax, bx, -r.hw + pad, r.hw - pad);
  lim(az, bz, -r.hd + pad, r.hd - pad);
  lim(from.y, pos.y, r.y0 + 0.4, r.y1 - pad);
  pos.x = from.x + (pos.x - from.x) * t;
  pos.y = from.y + (pos.y - from.y) * t;
  pos.z = from.z + (pos.z - from.z) * t;
  return t;
}
