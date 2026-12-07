import * as THREE from 'three';
import { tagSurfaces } from '../../render/surfaces';
import { toonMaterial } from '../../render/materials';
import { HUB, HAVEN_LOTS, HAVEN_PATHS, HAVEN_QUAY, HAVEN_PIERS, plazaRadius, havenPaved, havenLotDist } from '../../shared/terrain';
import { addBoxSolid, addCircle, addPlatform, addRoom } from '../collide';
import { rng, fbm } from '../noise';
import * as F from '../flora';
import type { HubKit, HubPiece } from './types';

/**
 * Tidehaven, the hub town: lays the buildings from ./pieces/*.ts out on the island,
 * registers their colliders and floors, and builds the paving, the quay and the piers.
 * Positions are relative to the island's centre (the fountain); +Z is south, toward the
 * harbour. The buildings' lots, the streets and the quay are part of the island's plan
 * (shared/terrain.ts), which keeps the ground level under them.
 */

const kits = Object.values(import.meta.glob<{ default: HubKit }>('./pieces/*.ts', { eager: true }))
  .map((m) => m.default)
  .filter((k) => k && k.pieces);
const makers: Record<string, () => HubPiece> = Object.assign({}, ...kits.map((k) => k.pieces));

/** Yaw that turns a piece's front (+Z) to face the point (tx, tz) from (x, z). */
const faceTo = (x: number, z: number, tx: number, tz: number) => Math.atan2(tx - x, tz - z);

/** Lamp posts (hub-local x, z): where the lanes meet the square, down the harbour street, along the quay. */
export const HAVEN_LAMPS: [number, number][] = [
  [-22.5, 5.5], [-13.5, -19.5], [9.5, -22.5], [22.5, -6.5], [21.5, 14], [1.5, 22.5], [-10.5, 21.5],
  [-14.6, 36], [-9.4, 46.5], [-37.5, 62], [-17, 62], [3.5, 62], [-48.5, 55.5], [12, 55.5],
  [-36, -18.8], [-49, -24.6], [40, 7.6], [-7.6, -36], [24.5, 22.5],
];

/** alt: a piece to stand in while the one named by id hasn't been delivered. */
interface Place { id: string; alt?: string; x: number; z: number; rot: number }

/** Where everything stands. Pieces a builder hasn't delivered yet are skipped. */
const LAYOUT: Place[] = (() => {
  const L: Place[] = [{ id: 'fountain', x: 0, z: 0, rot: 0 }];
  // Market stalls in a loose ring round the fountain; the west side is the tavern's.
  const stalls: [string, number, number, number][] = [
    ['stall-fish', -15, 9, 0.12], ['stall-curio', -9.5, -14.5, -0.1], ['stall-outfitter', 4.5, -17.5, 0.06],
    ['stall-food', 15.5, -11, -0.14], ['stall-tea', 16.5, 9, 0.1],
  ];
  for (const [id, x, z, skew] of stalls) L.push({ id, x, z, rot: faceTo(x, z, 0, 0) + skew });
  L.push({ id: 'board', x: 8, z: 15.5, rot: faceTo(8, 15.5, 0, 0) + 0.1 });
  // The tavern, the shipwright, the chapel, the houses along the lanes, the warehouses on the quay.
  for (const l of HAVEN_LOTS) L.push({ id: l.id, alt: l.alt, x: l.x, z: l.z, rot: l.rot });
  // Lamps where the lanes meet the square, down the harbour street and along the quay.
  for (const [x, z] of HAVEN_LAMPS) L.push({ id: 'lamppost', x, z, rot: 0 });
  for (const [x, z, r] of [[-33.5, 56, 0.4], [10.5, 58.5, -0.8], [-30, 10.5, 1.2], [19, 31, 2.2]]) L.push({ id: 'crates', x, z, rot: r });
  return L;
})();

/** Piers reaching south into the harbour from the foot of the quay steps, where sailors tie up. */
const PIERS = HAVEN_PIERS.xs.map((x) => ({ x }));
const PIER_Z0 = HAVEN_PIERS.z0, PIER_Z1 = HAVEN_PIERS.z1, PIER_TOP = HAVEN_PIERS.top, PIER_W = HAVEN_PIERS.w;

export interface TownSpot { id: string; piece: string; pos: THREE.Vector3; facing: number }

export interface Town {
  group: THREE.Group;
  /** Named points in world space: 'npc:barkeep', 'use:shop', ... with the piece they belong to. */
  spots: TownSpot[];
  /** Every swinging door, where it stands and which way its house faces. */
  doors: { x: number; z: number; rot: number }[];
  /**
   * cam: the camera's position, so roofs lift away when you look around indoors. people:
   * where sailors and townsfolk stand, so doors open for them.
   */
  update(dt: number, time: number, night: number, cam?: THREE.Vector3, people?: { x: number; z: number }[]): void;
  /** The lamp posts, in HAVEN_LAMPS order: set .light to light one. */
  lamps: HubPiece[];
}

export function buildTown(): Town {
  const group = new THREE.Group();
  group.name = 'tidehaven';
  const spots: TownSpot[] = [];
  const pieces: HubPiece[] = [];
  const lamps: HubPiece[] = [];
  const lanterns: THREE.Vector3[] = [];
  const Y = HUB.ground;
  // Roofs to hide while the camera is inside their building.
  // Doors that swing open for whoever walks up to them.
  const doors: { leaf: THREE.Object3D; x: number; z: number; swing: number; open: number; rot: number }[] = [];
  const roofs: { obj: THREE.Object3D; x: number; z: number; c: number; s: number; hw: number; hd: number; top: number }[] = [];

  for (const p of LAYOUT) {
    const make = makers[p.id] ?? (p.alt ? makers[p.alt] : undefined);
    if (!make) continue;
    const piece = make();
    pieces.push(piece);
    if (p.id === 'lamppost') lamps.push(piece);
    const wx = HUB.x + p.x, wz = HUB.z + p.z;
    piece.group.position.set(wx, Y, wz);
    piece.group.rotation.y = p.rot;
    group.add(piece.group);
    const c = Math.cos(p.rot), s = Math.sin(p.rot);
    // Local (x, z) to world, matching Object3D rotation about Y.
    const tx = (x: number, z: number) => wx + x * c + z * s;
    const tz = (x: number, z: number) => wz - x * s + z * c;
    for (const b of piece.solids) addBoxSolid(tx(b.x, b.z), tz(b.x, b.z), b.w, b.d, b.rot + p.rot, Y + b.y0, Y + b.y1);
    for (const o of piece.circles) addCircle(tx(o.x, o.z), tz(o.x, o.z), o.r, Y + o.y0, Y + o.y1);
    for (const f of piece.platforms) addPlatform(tx(f.x, f.z), tz(f.x, f.z), f.w, f.d, f.rot + p.rot, Y + f.top);
    for (const r of piece.rooms ?? []) addRoom(tx(r.x, r.z), tz(r.x, r.z), r.w, r.d, r.rot + p.rot, Y + r.y0, Y + r.y1);
    for (const d of piece.doors ?? []) doors.push({ leaf: d.leaf, x: tx(d.x, d.z), z: tz(d.x, d.z), swing: d.swing, open: 0, rot: p.rot });
    piece.group.traverse((o) => {
      if (o.name.endsWith('-roof')) roofs.push({ obj: o, x: wx, z: wz, c, s, hw: piece.footprint.w * 0.45, hd: piece.footprint.d * 0.4, top: Y + 7 });
    });
    for (const sp of piece.spots) {
      spots.push({ id: sp.id, piece: p.id, pos: new THREE.Vector3(tx(sp.x, sp.z), Y + sp.y, tz(sp.x, sp.z)), facing: sp.facing + p.rot });
    }
    for (const l of piece.lanterns ?? []) lanterns.push(new THREE.Vector3(tx(l.x, l.z), Y + l.y, tz(l.x, l.z)));
  }

  // Real light from the lamps: a few point lights handed to the lit lamps nearest the
  // camera (lighting every lamp at once would be too slow), fading as they change hands.
  const LIGHTS = 10, NEAREST = 8, LAMP_I = 34, LANTERN_I = 16;
  const lampLights = Array.from({ length: LIGHTS }, () => {
    const l = new THREE.PointLight('#ffc27a', 0, 15, 1.6);
    l.castShadow = false;
    group.add(l);
    return { l, lamp: -1, level: 0 };
  });
  // Light sources: the lamp posts first (lit by the lamplighter), then shop and yard
  // lanterns (lit at dusk with the shop).
  const nLamps = lamps.length;
  const srcPos = (k: number) => (k < nLamps ? lamps[k].group.position.clone().setY(lamps[k].group.position.y + 3.5) : lanterns[k - nLamps]);
  const lampLevel = (k: number, night: number) => Math.min(1, Math.max(0, k < nLamps ? lamps[k].light ?? night : night));
  const lampFlicker = Array.from({ length: lamps.length + lanterns.length }, () => Math.random() * 10);

  group.add(buildPaving(Y));
  group.add(buildPiers());
  tagSurfaces(group);

  return {
    group,
    spots,
    lamps,
    doors,
    update(dt, time, night, cam, people) {
      for (const p of pieces) p.update?.(dt, time, night);
      for (const d of doors) {
        const near = people?.some((q) => (q.x - d.x) ** 2 + (q.z - d.z) ** 2 < 2.6 * 2.6) ?? false;
        // Open briskly, close a little slower, with an ease so it doesn't snap.
        d.open += ((near ? 1 : 0) - d.open) * Math.min(1, dt * (near ? 6 : 3));
        d.leaf.rotation.y = d.swing * d.open * d.open * (3 - 2 * d.open);
      }
      if (!cam) return;
      // Which lit lamps are nearest the camera?
      const want: number[] = [];
      if (Math.hypot(cam.x - HUB.x, cam.z - HUB.z) < HUB.r * 1.6) {
        lampFlicker.map((_f, k) => ({ k, d: srcPos(k).distanceToSquared(cam), on: lampLevel(k, night) > 0.05 }))
          .filter((o) => o.on).sort((a, b) => a.d - b.d).slice(0, NEAREST).forEach((o) => want.push(o.k));
      }
      for (const L of lampLights) {
        const keep = L.lamp >= 0 && want.includes(L.lamp);
        const target = keep ? lampLevel(L.lamp, night) : 0;
        L.level += (target - L.level) * Math.min(1, dt * 3);
        if (!keep && L.level < 0.02) { L.lamp = -1; L.level = 0; }
      }
      for (const k of want) {
        if (lampLights.some((L) => L.lamp === k)) continue;
        const free = lampLights.find((L) => L.lamp < 0);
        if (!free) break;
        free.lamp = k; free.level = 0;
        free.l.position.copy(srcPos(k));
      }
      for (const L of lampLights) {
        const f = L.lamp >= 0 ? 1 + 0.05 * Math.sin(time * 7.1 + lampFlicker[L.lamp]) : 1;
        L.l.intensity = L.level * (L.lamp < nLamps ? LAMP_I : LANTERN_I) * f;
        L.l.visible = true; // stay in the scene so the shaders never recompile
      }
      for (const r of roofs) {
        const dx = cam.x - r.x, dz = cam.z - r.z;
        const lx = dx * r.c - dz * r.s, lz = dx * r.s + dz * r.c;
        r.obj.visible = !(Math.abs(lx) < r.hw && Math.abs(lz) < r.hd && cam.y < r.top);
      }
    },
  };
}

// ───────────────────────── paving ─────────────────────────

const hexes = (a: string[]) => a.map((h) => new THREE.Color(h));
const STONE = {
  flag: hexes(['#a9a397', '#b2aa98', '#9e9a90', '#a39c8c', '#b6ae9e', '#a8a49c']),
  cobble: hexes(['#99948a', '#a39d90', '#8e897f', '#aaa294', '#958d7e', '#9c9a94']),
  slate: hexes(['#6f6c6a', '#767370', '#66635f', '#7a756c']),
  quay: hexes(['#b0aa9c', '#a59f92', '#bab3a3', '#9d988c']),
  kerb: hexes(['#8a857b', '#7f7a70', '#928c80']),
  moss: hexes(['#5f8a3a', '#6f9a3e', '#4d7a34', '#7fa046', '#567f38', '#86a04c']),
  tuft: hexes(['#6fae4e', '#82bc56', '#5a9a44', '#94c45e']),
  worn: new THREE.Color('#7d776b'),
  wet: new THREE.Color('#5d6470'),
  soil: new THREE.Color('#5e5546'),
};

/** Loose triangles with a colour each, merged into one mesh at the end. */
class Soup {
  pos: number[] = [];
  col: number[] = [];
  tri(a: number[], b: number[], c: number[], k: THREE.Color) {
    this.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    for (let n = 0; n < 3; n++) this.col.push(k.r, k.g, k.b);
  }
  /** Corners in order round the quad. */
  quad(a: number[], b: number[], c: number[], d: number[], k: THREE.Color) { this.tri(a, b, c, k); this.tri(a, c, d, k); }
  /** A block's top and whichever of its four sides are asked for (n, s, w, e), down to y0. */
  block(x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, k: THREE.Color, sides = 'nswe') {
    this.quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], k);
    const side = k.clone().multiplyScalar(0.8);
    if (sides.includes('s')) this.quad([x0, y1, z1], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], side);
    if (sides.includes('n')) this.quad([x1, y1, z0], [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], side);
    if (sides.includes('w')) this.quad([x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], side);
    if (sides.includes('e')) this.quad([x1, y1, z1], [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], side);
  }
  get tris() { return this.pos.length / 9; }
  mesh(mat: THREE.Material): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    return m;
  }
}

function segDist(px: number, pz: number, a: number[], b: number[]): number {
  const vx = b[0] - a[0], vz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((px - a[0]) * vx + (pz - a[1]) * vz) / (vx * vx + vz * vz || 1)));
  return Math.hypot(px - a[0] - vx * t, pz - a[1] - vz * t);
}
function lineDist(px: number, pz: number, pts: number[][]): number {
  let best = Infinity;
  for (let k = 0; k < pts.length - 1; k++) best = Math.min(best, segDist(px, pz, pts[k], pts[k + 1]));
  return best;
}

/** Points every `step` metres along a polyline, with the direction of travel at each. */
function walk(pts: number[][], step: number): { x: number; z: number; tx: number; tz: number }[] {
  const out: { x: number; z: number; tx: number; tz: number }[] = [];
  let carry = 0;
  for (let k = 0; k < pts.length - 1; k++) {
    const a = pts[k], b = pts[k + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const tx = (b[0] - a[0]) / len, tz = (b[1] - a[1]) / len;
    let s = carry;
    for (; s < len; s += step) out.push({ x: a[0] + tx * s, z: a[1] + tz * s, tx, tz });
    carry = s - len;
  }
  return out;
}

/** Where feet go: the lines people walk across the square, on top of the streets themselves. */
const DESIRE: number[][][] = [
  [[-4, 17], [-2.5, 7.5]], [[-24.5, -3], [-7.5, -1.5]], [[-15, -12], [-5.5, -4.5]], [[18, -1.5], [7.5, 0]],
  [[-1.5, -17], [-0.5, -7.5]], [[13, 14], [5.5, 5.5]], [[-17, 58], [-30, 64]], [[-17, 58], [-4, 64]], [[-40, 59], [6, 59]],
];

/**
 * The paving: flagstones in rings round the fountain, cobbled streets and lanes with
 * kerbs, the flagged quay with its wall and steps, and the green that grows wherever
 * feet don't keep it down. Built in the island's local space; y = 0 is the ground.
 */
function buildPaving(y: number): THREE.Group {
  const g = new THREE.Group();
  g.name = 'paving';
  g.position.set(HUB.x, y, HUB.z);
  const rand = rng(7719);
  const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];
  const soup = new Soup();
  const tufts: { x: number; y: number; z: number; s: number; sy: number; c: THREE.Color }[] = [];
  const blooms: { x: number; z: number; s: number; kind: number }[] = [];
  const Q = HAVEN_QUAY;
  const inQuay = (x: number, z: number) => (x > Q.x0 && x < Q.x1 && z > Q.z0 && z < Q.z1) || (x > Q.fx0 && x < Q.fx1 && z >= Q.z1 - 0.5 && z < Q.fz);
  const inPlaza = (x: number, z: number, pad = 0) => Math.hypot(x, z) < plazaRadius(Math.atan2(z, x)) + pad;
  const onPath = (x: number, z: number, pad: number, skip = -1) => HAVEN_PATHS.some((p, k) => k !== skip && Math.abs(x - p.pts[0][0]) < 80 && lineDist(x, z, p.pts) < p.hw + pad);

  /** 0 in the open, 1 hard against the paving's edge or a wall. */
  const edge = (x: number, z: number) => 1 - Math.max(0, Math.min(1, (Math.min(havenPaved(x, z), havenLotDist(x, z) + 0.4) - 0.3) / 3.2));
  const wear = (x: number, z: number) => {
    let w = 0;
    for (const p of HAVEN_PATHS) { const d = lineDist(x, z, p.pts) / (p.hw * 0.6); w = Math.max(w, Math.exp(-d * d)); }
    for (const l of DESIRE) { const d = segDist(x, z, l[0], l[1]) / 2.1; w = Math.max(w, Math.exp(-d * d)); }
    const ring = (Math.hypot(x, z) - 6.2) / 1.8;
    return Math.max(w, Math.exp(-ring * ring));
  };
  const tuft = (x: number, z: number, s: number, yy = 0.02) => tufts.push({ x, y: yy, z, s, sy: s * (0.7 + rand() * 0.7), c: pick(STONE.tuft) });

  /**
   * One stone: centre, the unit direction of its length, its length and width.
   * Lays the stone, and whatever green has taken hold in the joints beside it.
   */
  const stone = (cx: number, cz: number, ux: number, uz: number, len: number, wid: number, pal: THREE.Color[], lift = 0) => {
    const lot = havenLotDist(cx, cz);
    if (lot < 0.15) return;                                   // under a building
    const e = edge(cx, cz), w = wear(cx, cz);
    const green = Math.max(0, Math.min(1, e * (1 - 0.75 * w) + (fbm(cx * 0.13, cz * 0.13, 61, 2) - 0.5) * 0.5 - w * 0.12));
    // A few are missing altogether, mostly out at the edges: bare earth and a weed.
    if (rand() < 0.008 + 0.07 * e * e * (1 - w)) {
      if (rand() < 0.7) tuft(cx + (rand() - 0.5) * 0.2, cz + (rand() - 0.5) * 0.2, 0.38 + rand() * 0.35, 0);
      return;
    }
    const vx = -uz, vz = ux;
    const gap = 0.035 + rand() * 0.02;
    const hl = len / 2 - gap, hw = wid / 2 - gap;
    const puddle = fbm(cx * 0.09 + 40, cz * 0.09, 17, 2) < 0.31 && e < 0.7 ? 1 : 0;
    const top = 0.05 + lift + rand() * 0.028 - puddle * 0.022;
    const col = pick(pal).clone().multiplyScalar(0.9 + rand() * 0.2);
    col.lerp(STONE.worn, w * 0.5);
    if (puddle) col.lerp(STONE.wet, 0.5);
    if (rand() < green * 0.3) col.lerp(pick(STONE.moss), 0.25 + rand() * 0.3);     // lichen on the stone itself
    const j = () => (rand() - 0.5) * 0.06;
    const P = (a: number, b: number) => [cx + ux * (a * hl + j()) + vx * (b * hw + j()), top + (rand() - 0.5) * 0.014, cz + uz * (a * hl + j()) + vz * (b * hw + j())];
    const p00 = P(-1, -1), p01 = P(-1, 1), p11 = P(1, 1), p10 = P(1, -1);
    if (rand() < 0.035) {
      // Cracked across: two halves, one settled a little lower and darker, soil showing between.
      const toward = (p: number[], q: number[], t: number) => [p[0] + (q[0] - p[0]) * t, p[1], p[2] + (q[2] - p[2]) * t];
      const c1 = [(p00[0] + p01[0] + p10[0]) / 3, 0, (p00[2] + p01[2] + p10[2]) / 3];
      const c2 = [(p11[0] + p01[0] + p10[0]) / 3, 0, (p11[2] + p01[2] + p10[2]) / 3];
      soup.tri(toward(p00, c1, 0.1), toward(p01, c1, 0.1), toward(p10, c1, 0.1), col);
      const low = col.clone().multiplyScalar(0.82);
      const sink = (p: number[]) => [p[0], p[1] - 0.015, p[2]];
      soup.tri(sink(toward(p10, c2, 0.1)), sink(toward(p01, c2, 0.1)), sink(toward(p11, c2, 0.1)), low);
      if (rand() < 0.5 + green) soup.quad(toward(p01, p00, 0.08), toward(p01, p11, 0.08), toward(p10, p11, 0.08), toward(p10, p00, 0.08), pick(STONE.moss).clone().multiplyScalar(0.85));
    } else soup.quad(p00, p01, p11, p10, col);
    // Moss and grass in the joints: a strip along the long side, sometimes the short one too.
    const pm = Math.min(0.92, 0.035 + 0.85 * green * green + 0.25 * green);
    const strip = (along: boolean, sgn: number) => {
      const half = (along ? hl : hw) * (0.45 + rand() * 0.6), off = (along ? hw : hl) + gap;
      const th = 0.045 + rand() * 0.05 + green * 0.07;
      const mid = (rand() - 0.5) * ((along ? hl : hw) - half) * 2;
      const ax = along ? ux : vx, az = along ? uz : vz, bx = along ? vx : ux, bz = along ? vz : uz;
      const ox = cx + bx * off * sgn + ax * mid, oz = cz + bz * off * sgn + az * mid;
      const yy = top + 0.012;
      const c = pick(STONE.moss).clone().multiplyScalar(0.88 + rand() * 0.24);
      soup.quad(
        [ox - ax * half - bx * th, yy, oz - az * half - bz * th], [ox - ax * half * 0.8 + bx * th, yy, oz - az * half * 0.8 + bz * th],
        [ox + ax * half + bx * th, yy, oz + az * half + bz * th], [ox + ax * half * 0.85 - bx * th, yy, oz + az * half * 0.85 - bz * th], c);
      if (rand() < 0.1 + green * 0.32) tuft(ox + ax * (rand() - 0.5) * half, oz + az * (rand() - 0.5) * half, 0.24 + rand() * 0.28 + green * 0.2);
    };
    if (rand() < pm) strip(true, rand() < 0.5 ? 1 : -1);
    if (rand() < pm * 0.55) strip(false, rand() < 0.5 ? 1 : -1);
    if (rand() < green * green * 0.5) {
      // A cushion of moss over a corner.
      const sx = rand() < 0.5 ? 1 : -1, sz = rand() < 0.5 ? 1 : -1, r = 0.12 + rand() * 0.14;
      const ox = cx + ux * hl * sx + vx * hw * sz, oz = cz + uz * hl * sx + vz * hw * sz;
      const c = pick(STONE.moss);
      soup.tri([ox - r, top + 0.016, oz - r * 0.4], [ox + r * 0.3, top + 0.016, oz + r], [ox + r, top + 0.016, oz - r * 0.7], c);
    }
  };

  // The square: rings of flagstones round the fountain, two darker bands, setts at the rim of the basin.
  {
    let r = 3.75, ring = 0;
    while (r < 27.2) {
      const band = (r > 7.0 && r < 8.2) || (r > 15.6 && r < 16.9);
      const rw = ring < 2 ? 0.45 : band ? 0.58 : 0.6 + rand() * 0.16;
      const rc = r + rw / 2;
      const n = Math.max(8, Math.round((Math.PI * 2 * rc) / (ring < 2 ? 0.5 : band ? 1.25 : 0.82 + rand() * 0.2)));
      const a0 = rand() * Math.PI * 2;
      for (let k = 0; k < n; k++) {
        const a = a0 + (k / n) * Math.PI * 2;
        const x = Math.cos(a) * rc, z = Math.sin(a) * rc;
        if (rc > plazaRadius(a) - 0.1) continue;
        stone(x, z, -Math.sin(a), Math.cos(a), (Math.PI * 2 * rc) / n, rw, band ? STONE.slate : ring < 2 ? STONE.cobble : STONE.flag);
      }
      r += rw;
      ring++;
    }
    // Edging stones round the rim, left open where a street leaves.
    for (let a = 0; a < Math.PI * 2;) {
      const rr = plazaRadius(a) + 0.12;
      const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
      const len = 0.8 + rand() * 0.5;
      if (!onPath(x, z, 0.3) && !inQuay(x, z) && havenLotDist(x, z) > 0.3 && rand() > 0.06) {
        const tx = -Math.sin(a), tz = Math.cos(a), hl = len / 2 - 0.04, hw = 0.17;
        const c = pick(STONE.kerb).clone().multiplyScalar(0.9 + rand() * 0.2), top = 0.11 + rand() * 0.04;
        const P = (u: number, v: number, yy: number) => [x + tx * u * hl + Math.cos(a) * v * hw, yy, z + tz * u * hl + Math.sin(a) * v * hw];
        soup.quad(P(-1, -1, top), P(1, -1, top), P(1, 1, top), P(-1, 1, top), c);
        soup.quad(P(-1, -1, top), P(-1, -1, 0), P(1, -1, 0), P(1, -1, top), c.clone().multiplyScalar(0.78));
        if (rand() < 0.45) tuft(x + Math.cos(a) * 0.35, z + Math.sin(a) * 0.35, 0.6 + rand() * 0.6, 0);
      }
      a += len / rr;
    }
  }

  // Streets and lanes: cobbles in courses across the way, a kerb down each side.
  HAVEN_PATHS.forEach((path, pi) => {
    const rows = walk(path.pts, 0.5);
    rows.forEach((p, k) => {
      const nx = -p.tz, nz = p.tx;
      const wide = 0.52 + (k % 3) * 0.05;
      const shift = (k % 2) * wide * 0.5 + (rand() - 0.5) * 0.08;
      for (let t = -path.hw + shift; t < path.hw; t += wide) {
        const x = p.x + nx * (t + wide / 2), z = p.z + nz * (t + wide / 2);
        if (t + wide / 2 > path.hw - 0.05) continue;
        if (inPlaza(x, z, -0.1) || inQuay(x, z)) continue;
        if (HAVEN_PATHS.some((o, oi) => oi < pi && lineDist(x, z, o.pts) < o.hw)) continue;
        stone(x, z, nx, nz, wide, 0.5, STONE.cobble);
      }
      if (k % 2) return;
      for (const sgn of [-1, 1]) {
        const x = p.x + nx * (path.hw + 0.14) * sgn, z = p.z + nz * (path.hw + 0.14) * sgn;
        if (inPlaza(x, z, 0.4) || inQuay(x, z) || onPath(x, z, 0.1, pi) || havenLotDist(x, z) < 0.3 || rand() < 0.07) continue;
        const hl = 0.46, hw = 0.15, top = 0.12 + rand() * 0.04;
        const c = pick(STONE.kerb).clone().multiplyScalar(0.9 + rand() * 0.2);
        const P = (u: number, v: number, yy: number) => [x + p.tx * u * hl + nx * v * hw, yy, z + p.tz * u * hl + nz * v * hw];
        soup.quad(P(-1, -1, top), P(-1, 1, top), P(1, 1, top), P(1, -1, top), c);
        const dark = c.clone().multiplyScalar(0.78);
        soup.quad(P(-1, -sgn, top), P(-1, -sgn, 0), P(1, -sgn, 0), P(1, -sgn, top), dark);
        if (rand() < 0.4) tuft(x + nx * sgn * 0.3 + p.tx * (rand() - 0.5), z + nz * sgn * 0.3 + p.tz * (rand() - 0.5), 0.6 + rand() * 0.6, 0);
      }
    });
  });

  // The quay: big flags in straight courses, capstones along the wall, steps down to each pier.
  {
    const steps = PIERS.map((p) => p.x), SW = 2.3;
    const onSteps = (x: number) => steps.some((sx) => Math.abs(x - sx) < SW);
    let row = 0;
    for (let z = Q.z0; z < Q.fz - 0.5; row++) {
      const rw = Math.min(0.72 + rand() * 0.25, Q.fz - 0.5 - z + 0.3);
      const zc = z + rw / 2;
      const x0 = zc < Q.z1 ? Q.x0 : Q.fx0, x1 = zc < Q.z1 ? Q.x1 : Q.fx1;
      for (let x = x0 + (row % 2) * 0.6 + rand() * 0.2; x < x1 - 0.5;) {
        const len = Math.min(1.0 + rand() * 0.6, x1 - x);
        if (!inPlaza(x + len / 2, zc, -0.1)) stone(x + len / 2, zc, 1, 0, len, rw, STONE.quay);
        x += len;
      }
      z += rw;
    }
    // The wall itself: three courses of blocks, green and wet at the foot, and the fill behind the flags.
    const WY = -2.7;
    soup.quad([Q.fx0, 0.01, Q.z1 - 1], [Q.fx0, 0.01, Q.fz], [Q.fx1, 0.01, Q.fz], [Q.fx1, 0.01, Q.z1 - 1], STONE.soil);
    const course = (yb: number, yt: number, k: number) => {
      const tone = (c: THREE.Color) => (k === 0 ? c.lerp(STONE.moss[2], 0.35).multiplyScalar(0.8) : c.multiplyScalar(k === 1 ? 0.86 : 0.95));
      for (let x = Q.fx0 - (k % 2) * 0.8; x < Q.fx1;) {
        const len = 1.3 + rand() * 0.7, a = Math.max(Q.fx0, x), b = Math.min(Q.fx1, x + len - 0.05);
        soup.quad([a, yt, Q.fz], [a, yb, Q.fz], [b, yb, Q.fz], [b, yt, Q.fz], tone(pick(STONE.quay).clone()));
        x += len;
      }
      for (const [x, s] of [[Q.fx0, 1], [Q.fx1, -1]]) {
        const a = [x, yt, Q.z1 - 1], b = [x, yb, Q.z1 - 1], c = [x, yb, Q.fz], d = [x, yt, Q.fz];
        const col = tone(pick(STONE.quay).clone());
        if (s > 0) soup.quad(a, b, c, d, col); else soup.quad(d, c, b, a, col);
      }
    };
    course(WY, -1.8, 0); course(-1.8, -0.9, 1); course(-0.9, 0, 2);
    for (let x = Q.fx0; x < Q.fx1 - 0.2;) {
      const len = Math.min(1.5 + rand() * 0.5, Q.fx1 - x);
      if (!onSteps(x + len / 2)) soup.block(x + 0.03, x + len - 0.03, Q.fz - 0.5, Q.fz + 0.06, 0, 0.13 + rand() * 0.03, pick(STONE.quay).clone().multiplyScalar(1.04), 'nswe');
      x += len;
    }
    addPlatform(HUB.x + (Q.fx0 + Q.fx1) / 2, HUB.z + (Q.z1 - 1 + Q.fz) / 2, Q.fx1 - Q.fx0, Q.fz - Q.z1 + 1, 0, y);
    // Nobody walks through the wall from the beach; up on the quay you are above it.
    addBoxSolid(HUB.x + (Q.fx0 + Q.fx1) / 2, HUB.z + (Q.z1 + 0.4 + Q.fz) / 2, Q.fx1 - Q.fx0, Q.fz - Q.z1 - 0.5, 0, y - 4, y - 0.65);
    const N = 4, run = (PIER_Z0 - Q.fz) / N, rise = (y - PIER_TOP) / N;
    for (const sx of steps) {
      for (let k = 1; k <= N; k++) {
        const z0 = Q.fz + run * (k - 1), top = -rise * k;
        const c = pick(STONE.quay).clone().multiplyScalar(0.93 - k * 0.02);
        soup.block(sx - SW, sx + SW, z0, z0 + run + 0.02, WY, top, c, k === N ? 'swe' : 'swe');
        if (rand() < 0.8) soup.quad([sx - SW + 0.1, top + 0.012, z0 + 0.02], [sx - SW + 0.1, top + 0.012, z0 + 0.14], [sx - SW + 1.2 + rand(), top + 0.012, z0 + 0.12], [sx - SW + 1.0, top + 0.012, z0 + 0.02], pick(STONE.moss));
        addPlatform(HUB.x + sx, HUB.z + z0 + run / 2, SW * 2, run + 0.04, 0, y + top);
      }
      // A worn landing stone where the planks begin.
      for (const s of [-1, 1]) tuft(sx + s * (SW + 0.3), Q.fz + 0.4, 0.8, WY + 0.9);
    }
  }

  // Weeds and flowers along the foot of the walls, thinner by the doors.
  for (const l of HAVEN_LOTS) {
    if (l.id === 'shipwright') continue;
    const c = Math.cos(l.rot), s = Math.sin(l.rot);
    const hw = l.w / 2 + 0.25, hd = l.d / 2 + 0.25;
    const per = 4 * (hw + hd);
    for (let d = rand(); d < per; d += 0.55 + rand() * 0.9) {
      let u: number, v: number;
      if (d < 2 * hw) { u = -hw + d; v = hd; if (Math.abs(u) < 1.6 || rand() < 0.5) continue; }   // the front
      else if (d < 2 * hw + 2 * hd) { u = hw; v = hd - (d - 2 * hw); }
      else if (d < 4 * hw + 2 * hd) { u = hw - (d - 2 * hw - 2 * hd); v = -hd; }
      else { u = -hw; v = -hd + (d - 4 * hw - 2 * hd); }
      const x = l.x + u * c + v * s, z = l.z - u * s + v * c;
      if (HAVEN_LOTS.some((o) => o !== l && Math.abs(x - o.x) < 20 && Math.abs(z - o.z) < 20 && havenLotDist(x, z) <= 0)) continue;
      if (rand() < 0.14) blooms.push({ x, z, s: 1.1 + rand() * 0.6, kind: Math.floor(rand() * 3) });
      else tuft(x, z, 0.7 + rand() * 0.8, 0);
    }
  }

  const mat = toonMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const stones = soup.mesh(mat);
  stones.name = 'paving-stones';
  g.add(stones);

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), sc = new THREE.Vector3();
  const grass = new THREE.InstancedMesh(F.grassTuftGeometry(), F.floraMaterial({ sway: 0.3, stiff: 1.5, fade: [70, 110], doubleSide: true }), tufts.length);
  grass.name = 'paving-grass';
  tufts.forEach((t, k) => {
    q.setFromAxisAngle(up, rand() * Math.PI * 2);
    m4.compose(v.set(t.x, t.y, t.z), q, sc.set(t.s, t.sy, t.s));
    grass.setMatrixAt(k, m4);
    grass.setColorAt(k, t.c);
  });
  grass.instanceMatrix.needsUpdate = true;
  if (grass.instanceColor) grass.instanceColor.needsUpdate = true;
  grass.computeBoundingSphere();
  g.add(grass);
  ['#f4f1ea', '#f6c93c', '#ee8fb4'].forEach((hex, kind) => {
    const list = blooms.filter((b) => b.kind === kind);
    if (!list.length) return;
    const im = new THREE.InstancedMesh(F.flowerGeometry(hex), F.floraMaterial({ sway: 0.25, stiff: 1.5, fade: [60, 95], doubleSide: true }), list.length);
    list.forEach((b, k) => {
      q.setFromAxisAngle(up, rand() * Math.PI * 2);
      m4.compose(v.set(b.x, 0, b.z), q, sc.set(b.s, b.s, b.s));
      im.setMatrixAt(k, m4);
    });
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    im.name = 'paving-flowers';
    g.add(im);
  });
  g.userData.triangles = { stones: soup.tris, grass: tufts.length * 7, flowers: blooms.length * 30 };
  return g;
}

function buildPiers(): THREE.Group {
  const g = new THREE.Group();
  const plank = [toonMaterial({ color: '#8a6a48' }), toonMaterial({ color: '#7a5c3c' })];
  const post = toonMaterial({ color: '#5a4430' });
  const plankGeo = new THREE.BoxGeometry(PIER_W, 0.35, 3.05);
  const postGeo = new THREE.BoxGeometry(0.5, 9, 0.5);
  for (const pier of PIERS) {
    const x = HUB.x + pier.x;
    const n = Math.round((PIER_Z1 - PIER_Z0) / 3);
    for (let k = 0; k < n; k++) {
      const z = HUB.z + PIER_Z0 + 1.5 + k * 3;
      const m = new THREE.Mesh(plankGeo, plank[k % 2]);
      m.position.set(x, PIER_TOP - 0.175, z);
      m.receiveShadow = true;
      g.add(m);
      if (k % 3 === 0) for (const side of [-1, 1]) {
        const p = new THREE.Mesh(postGeo, post);
        p.position.set(x + side * (PIER_W / 2), PIER_TOP - 4.3, z);
        g.add(p);
      }
    }
    // Bollards to tie up to along the far half.
    for (let z = PIER_Z0 + 24; z < PIER_Z1; z += 12) for (const side of [-1, 1]) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.6, 6), post);
      b.position.set(x + side * (PIER_W / 2 - 0.35), PIER_TOP + 0.3, HUB.z + z);
      g.add(b);
    }
    addPlatform(x, HUB.z + (PIER_Z0 + PIER_Z1) / 2, PIER_W, PIER_Z1 - PIER_Z0, 0, PIER_TOP);
  }
  return g;
}
