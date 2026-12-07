import * as THREE from 'three';
import { Character, type CharacterLook } from '../../entities/character';
import { toonMaterial } from '../../render/materials';
import { terrainHeight } from '../islands';
import { platformAt, resolve } from '../collide';
import { HUB, HAVEN_LOTS, HAVEN_PATHS, HAVEN_PIERS } from '../../shared/terrain';
import { HAVEN_LAMPS, type TownSpot } from './town';
import { bardPlaying } from './tune';

/**
 * Tidehaven's people: strollers, dockhands, a fisher, the lamplighter, the evening crowd
 * in the tavern, and now and then a rush when a fleet ties up.
 *
 * Nobody here is sent over the network. Where everyone is, at any moment, is worked out
 * from the shared sea clock alone (hashes of the walker's number and the time slot), so
 * every player in a sea sees the same people in the same places. Only the gulls, which
 * take fright at you, are your own.
 */

// ───────────────────────── deterministic dice ─────────────────────────

/** A number in [0, 1) from up to four integers. The same everywhere, every time. */
export function hash(a: number, b = 0, c = 0, d = 0): number {
  let h = 0x9e3779b9 ^ Math.imul(a | 0, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15) ^ Math.imul(b | 0, 0xc2b2ae35), 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 13) ^ Math.imul(c | 0, 0x165667b1), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 16) ^ Math.imul(d | 0, 0x2f6b1c3d), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const lookFrom = (seed: number): CharacterLook => {
  const r = (n: number, k: number) => Math.floor(hash(seed, k, 31) * n);
  return { skin: r(6, 1), hair: r(7, 2), beard: r(2, 3), coat: r(19, 4), pants: r(19, 5), sash: r(19, 6), hat: r(6, 7), hatColor: r(19, 8), style: r(7, 9), outfit: r(8, 10), accent: r(19, 11) };
};

// ───────────────────────── when and how busy ─────────────────────────

/** Each stroller's day is cut into slots; in each they come out, wander, and go home. */
const SLOT = 150_000;
const WALKERS = 60;
/** Rushes are decided per window of this length. */
const RUSH_MS = 360_000;
/** How long after the lamplighter stops at a lamp it lights. */
const LIGHT_AFTER = 1200;

export type RushKind = 'fleet' | 'fish' | 'market';
export const RUSH_TEXT: Record<RushKind, string> = {
  fleet: 'A merchant fleet has tied up at the piers. Tidehaven is suddenly packed!',
  fish: 'The fishing boats are in: the quay is crowded with sailors and buyers.',
  market: 'The market bell rings. Folk pour into the square!',
};

function density(dT: number, rush: boolean): number {
  if (rush) return 0.95;
  if (dT < 0.22 || dT > 0.86) return 0.06; // night: a few late wanderers
  if (dT < 0.3) return 0.18; // early risers
  if (dT < 0.45) return 0.4; // morning market
  if (dT < 0.6) return 0.28; // midday lull
  if (dT < 0.74) return 0.36; // evening stroll
  return 0.16;
}

// ───────────────────────── the walk graph ─────────────────────────

interface GNode { x: number; z: number; adj: { to: number; w: number }[] }
type PoiKind = 'shop' | 'board' | 'fountain' | 'seat' | 'view' | 'chat';
/** A place to stop: walk to (x, z); a seat is then sat on at (sx, y, sz). */
interface Poi { kind: PoiKind; x: number; z: number; y?: number; sx?: number; sz?: number; facing: number; node: number; lamp?: number }
/** How likely each kind of place is picked, per place. */
const PICK: Record<PoiKind, number> = { shop: 1, board: 0.9, fountain: 0.45, chat: 0.5, seat: 0.8, view: 0.35 };
interface Exit { x: number; z: number; node: number; pier: boolean }

const ground = (x: number, z: number) => Math.max(terrainHeight(x, z), platformAt(x, z, 1e9));
function blocked(x: number, z: number): boolean {
  const p = { x, z };
  resolve(p, ground(x, z) + 0.05, 0.32, 1.7);
  return Math.abs(p.x - x) + Math.abs(p.z - z) > 1e-3;
}
/** Can someone walk straight from a to b: dry, unblocked, no cliffs? */
function clearLine(ax: number, az: number, bx: number, bz: number): boolean {
  const d = Math.hypot(bx - ax, bz - az);
  const n = Math.max(1, Math.ceil(d / 0.45));
  let prev = ground(ax, az);
  for (let k = 0; k <= n; k++) {
    const x = ax + ((bx - ax) * k) / n, z = az + ((bz - az) * k) / n;
    const y = ground(x, z);
    if (y < 0.5 || blocked(x, z) || Math.abs(y - prev) > 0.55) return false;
    prev = y;
  }
  return true;
}
/** Yaw that makes a character (front -Z) face along (dx, dz). */
const yawTo = (dx: number, dz: number) => Math.atan2(-dx, -dz);

class Graph {
  nodes: GNode[] = [];
  private routes = new Map<number, number[]>();

  add(lx: number, lz: number): void {
    const x = HUB.x + lx, z = HUB.z + lz;
    if (ground(x, z) < 0.5 || blocked(x, z)) return;
    this.nodes.push({ x, z, adj: [] });
  }

  link(maxD: number) {
    const N = this.nodes;
    for (let a = 0; a < N.length; a++) for (let b = a + 1; b < N.length; b++) {
      const d = Math.hypot(N[a].x - N[b].x, N[a].z - N[b].z);
      if (d > maxD || !clearLine(N[a].x, N[a].z, N[b].x, N[b].z)) continue;
      N[a].adj.push({ to: b, w: d });
      N[b].adj.push({ to: a, w: d });
    }
  }

  /** Drop everything not reachable from the node nearest (x, z). */
  keepConnected(x: number, z: number) {
    const start = this.nearestAny(x, z);
    const seen = new Set<number>([start]);
    const q = [start];
    while (q.length) for (const e of this.nodes[q.pop()!].adj) if (!seen.has(e.to)) { seen.add(e.to); q.push(e.to); }
    const map = new Map<number, number>();
    const kept: GNode[] = [];
    this.nodes.forEach((n, i) => { if (seen.has(i)) { map.set(i, kept.length); kept.push(n); } });
    for (const n of kept) n.adj = n.adj.filter((e) => map.has(e.to)).map((e) => ({ to: map.get(e.to)!, w: e.w }));
    this.nodes = kept;
  }

  private nearestAny(x: number, z: number): number {
    let best = 0, bd = Infinity;
    this.nodes.forEach((n, i) => { const d = Math.hypot(n.x - x, n.z - z); if (d < bd) { bd = d; best = i; } });
    return best;
  }

  /** The nearest node a straight walk from (x, z) reaches, or -1. */
  attach(x: number, z: number, maxD = 14): number {
    const order = this.nodes.map((n, i) => ({ i, d: Math.hypot(n.x - x, n.z - z) })).filter((o) => o.d < maxD).sort((a, b) => a.d - b.d);
    for (const o of order.slice(0, 8)) if (clearLine(x, z, this.nodes[o.i].x, this.nodes[o.i].z)) return o.i;
    return -1;
  }

  route(a: number, b: number): number[] {
    const key = a * 4096 + b;
    const hit = this.routes.get(key);
    if (hit) return hit;
    const N = this.nodes.length;
    const dist = new Float64Array(N).fill(Infinity);
    const prev = new Int32Array(N).fill(-1);
    const done = new Uint8Array(N);
    dist[a] = 0;
    for (;;) {
      let u = -1, ud = Infinity;
      for (let i = 0; i < N; i++) if (!done[i] && dist[i] < ud) { ud = dist[i]; u = i; }
      if (u < 0 || u === b) break;
      done[u] = 1;
      for (const e of this.nodes[u].adj) if (ud + e.w < dist[e.to]) { dist[e.to] = ud + e.w; prev[e.to] = u; }
    }
    const path: number[] = [];
    for (let v = b; v >= 0; v = prev[v]) { path.push(v); if (v === a) break; }
    path.reverse();
    if (path[0] !== a) path.unshift(a);
    this.routes.set(key, path);
    return path;
  }
}

// ───────────────────────── plans: a walker's slot as a function of time ─────────────────────────

interface Seg { t0: number; t1: number; ax: number; az: number; bx: number; bz: number; poi?: Poi; jx?: number; jz?: number }
interface Plan { segs: Seg[]; t0: number; t1: number; speed: number }

function polyline(g: Graph, from: { x: number; z: number; node: number }, to: { x: number; z: number; node: number }): number[][] {
  const pts: number[][] = [[from.x, from.z]];
  for (const n of g.route(from.node, to.node)) pts.push([g.nodes[n].x, g.nodes[n].z]);
  pts.push([to.x, to.z]);
  return pts;
}
const lengthOf = (pts: number[][]) => { let L = 0; for (let k = 1; k < pts.length; k++) L += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); return L; };

/** Walk the polyline from time t at speed v (m/s), shifted sideways by `side` metres. */
function walkSegs(out: Seg[], pts: number[][], t: number, v: number, side: number): number {
  for (let k = 1; k < pts.length; k++) {
    const [ax, az] = pts[k - 1], [bx, bz] = pts[k];
    const d = Math.hypot(bx - ax, bz - az);
    if (d < 1e-3) continue;
    const nx = -(bz - az) / d * side, nz = (bx - ax) / d * side;
    const inner = k > 1 && k < pts.length - 1 ? 1 : 0.4;
    const dt = (d / v) * 1000;
    out.push({ t0: t, t1: t + dt, ax: ax + nx * inner, az: az + nz * inner, bx: bx + nx * inner, bz: bz + nz * inner });
    t += dt;
  }
  return t;
}

// ───────────────────────── gulls ─────────────────────────

class Gull {
  readonly root = new THREE.Group();
  private wingL = new THREE.Group();
  private wingR = new THREE.Group();
  private state: 'perch' | 'fly' | 'land' = 'perch';
  private t = Math.random() * 10;
  private away = new THREE.Vector3();
  private phase = Math.random() * 6;
  constructor(readonly perch: THREE.Vector3, mats: { white: THREE.Material; grey: THREE.Material; beak: THREE.Material }) {
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material, parent: THREE.Object3D = this.root) => {
      const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      o.position.set(x, y, z);
      parent.add(o);
      return o;
    };
    box(0.2, 0.18, 0.42, 0, 0.16, 0, mats.white);
    box(0.14, 0.14, 0.14, 0, 0.3, -0.2, mats.white);
    box(0.05, 0.04, 0.12, 0, 0.28, -0.32, mats.beak);
    box(0.12, 0.05, 0.16, 0, 0.18, 0.26, mats.grey);
    for (const [w, s] of [[this.wingL, -1], [this.wingR, 1]] as const) {
      w.position.set(s * 0.1, 0.2, 0);
      box(0.42, 0.03, 0.2, s * 0.21, 0, 0, mats.grey, w);
      this.root.add(w);
    }
    this.root.position.copy(perch);
    this.root.rotation.y = Math.random() * 6;
  }
  update(dt: number, you: THREE.Vector3) {
    this.t += dt;
    const near = you.distanceTo(this.perch) < 7;
    if (this.state === 'perch') {
      this.wingL.rotation.z = 0.15; this.wingR.rotation.z = -0.15;
      this.root.position.copy(this.perch);
      this.root.position.y += Math.max(0, Math.sin(this.t * 3 + this.phase)) * 0.01;
      if (near) {
        this.state = 'fly'; this.t = 0;
        this.away.set(this.perch.x - you.x, 0, this.perch.z - you.z).normalize();
        if (!Number.isFinite(this.away.x)) this.away.set(1, 0, 0);
      }
      return;
    }
    const flap = Math.sin(this.t * 13 + this.phase) * 0.9;
    this.wingL.rotation.z = flap; this.wingR.rotation.z = -flap;
    // Up and away, then a wide lazy circle over the harbour.
    const R = 9, w = 0.45;
    const cx = this.perch.x + this.away.x * 16, cz = this.perch.z + this.away.z * 16;
    const a0 = Math.atan2(this.perch.z - cz, this.perch.x - cx);
    const circle = new THREE.Vector3(cx + Math.cos(a0 + this.t * w) * R, this.perch.y + 7 + Math.sin(this.t * 0.7) * 1.5, cz + Math.sin(a0 + this.t * w) * R);
    if (this.state === 'fly') {
      const f = Math.min(1, this.t / 2.5);
      const prev = this.root.position.clone();
      this.root.position.lerpVectors(this.perch, circle, f * f * (3 - 2 * f));
      const dx = this.root.position.x - prev.x, dz = this.root.position.z - prev.z;
      if (dx * dx + dz * dz > 1e-6) this.root.rotation.y = yawTo(dx, dz);
      if (this.t > 18 && you.distanceTo(this.perch) > 13) { this.state = 'land'; this.away.copy(this.root.position); this.t = 0; }
    } else {
      const f = Math.min(1, this.t / 3);
      this.root.position.lerpVectors(this.away, this.perch, f * f * (3 - 2 * f));
      this.root.rotation.y = yawTo(this.perch.x - this.away.x, this.perch.z - this.away.z);
      if (f >= 1) { this.state = 'perch'; this.t = 0; }
      if (near && f > 0.3) { this.state = 'fly'; this.t = 0; }
    }
  }
}

// ───────────────────────── the keepers' names and words ─────────────────────────

export interface KeeperInfo { name: string; lines: string[] }
/** Keyed `${piece}/${spot id}`. The barkeep and the bard also say things that change (see main). */
export const KEEPERS: Record<string, KeeperInfo> = {
  'tavern/npc:barkeep': { name: 'Old Brann, barkeep', lines: ['Sit down before you fall down.'] },
  'tavern/npc:bard': { name: 'Pip the Fiddler', lines: ['I play when the lamps are lit. Come back after sundown.'] },
  'stall-fish/npc:keeper': { name: 'Mara Gill, fishmonger', lines: ['Fresh off the reef? I pay better than Marrow, mind.', 'Watch the gulls. Three herring they\'ve had off me today.', 'Silverscale\'s fetching a good price this week.'] },
  'stall-curio/npc:keeper': { name: 'Old Quill, curio dealer', lines: ['Pearls, teeth, bell-glass... the sea gives up strange things.', 'Bring me something from a monster and I\'ll make you rich.', 'That chimeknot hums at night, you know.'] },
  'stall-outfitter/npc:keeper': { name: 'Hobb, outfitter', lines: ['Deeper dives need better lungs. I can help with that.', 'A sharper harpoon never hurt anyone. Well. Anyone you liked.'] },
  'stall-food/npc:keeper': { name: 'Big Sal, grill', lines: ['Never dive hungry! Skewers are hot!', 'Chowder\'ll keep your lungs full down there.'] },
  'stall-tea/npc:keeper': { name: 'Auntie Wen, tea seller', lines: ['Gull-feather tea brings luck. Probably.', 'Kelp brew: tastes like the harbour, swims like a dolphin.'] },
  'shipwright/npc:shipwright': { name: 'Tamsin Keel, shipwright', lines: ['Every scrape tells a story. Most of them stupid.', 'Bring her round to the slip if she\'s taking water.'] },
  'shipwright/npc:apprentice': { name: 'Nib, apprentice', lines: ['I\'m learning the trade! Mostly how to fetch nails.', 'Tamsin says I can caulk a hull next year.'] },
};

// ───────────────────────── the town's people ─────────────────────────

interface Person {
  c: Character; crate?: THREE.Mesh; rod?: THREE.Object3D; pole?: THREE.Object3D; yaw: number; last: THREE.Vector3;
  /** A sidestep from where the plan puts them, so no two stand in one spot (see separate). */
  ox?: number; oz?: number;
  /** The offset already applied to the root this frame. */
  lastOx?: number; lastOz?: number;
  /** Seated or otherwise rooted this frame: others go round them. */
  rooted?: boolean;
}

export interface FolkOptions { dayMs: number; spots: TownSpot[] }

export class Folk {
  readonly group = new THREE.Group();
  /** Is a rush on right now, and of what kind. */
  rush: RushKind | null = null;
  /** Called when a rush begins (main decides whether you are near enough to hear of it). */
  onRush: (kind: RushKind) => void = () => {};
  /** Who is talking right now (for their murmuring), refreshed every update. */
  readonly talkers: { key: object; pos: THREE.Vector3 }[] = [];
  private g = new Graph();
  private pois: Poi[] = [];
  private exits: Exit[] = [];
  private walkers: Person[] = [];
  private plans: { s: number; plan: Plan | null }[] = [];
  private dock: Person[] = [];
  private dockRoutes: { out: number[][]; back: number[][] }[] = [];
  private fisher: Person;
  private lighter: Person;
  private lighterPlan: Plan | null = null;
  private lighterDay = NaN;
  private patrons: { p: Person; spot: TownSpot }[] = [];
  private gulls: Gull[] = [];
  private dayMs: number;
  private lastRushIdx = NaN;
  /** When the lamplighter lights each lamp this evening (sea clock ms). */
  private lampAt: number[] = [];

  constructor(opts: FolkOptions) {
    this.dayMs = opts.dayMs;
    this.group.name = 'townsfolk';
    this.buildGraph(opts.spots);
    const person = (seed: number): Person => {
      const c = new Character(lookFrom(seed));
      c.bake();
      c.root.visible = false;
      this.group.add(c.root);
      return { c, yaw: 0, last: new THREE.Vector3() };
    };
    for (let i = 0; i < WALKERS; i++) { this.walkers.push(person(i)); this.plans.push({ s: NaN, plan: null }); }

    // Dockhands carry crates between the warehouses and the piers.
    const crateMat = toonMaterial({ color: '#9a7448' });
    const crateGeo = new THREE.BoxGeometry(0.62, 0.5, 0.5);
    const houses = HAVEN_LOTS.filter((l) => l.id === 'warehouse');
    for (let k = 0; k < 3; k++) {
      const p = person(1000 + k);
      p.crate = new THREE.Mesh(crateGeo, crateMat);
      p.crate.position.set(0, 1.12, -0.5);
      p.c.root.add(p.crate);
      this.dock.push(p);
      const w = houses[k % houses.length];
      const door = this.door(w.x, w.z, w.rot, w.d);
      const px = HAVEN_PIERS.xs[k % 2];
      const end = { x: HUB.x + px + (k === 2 ? 1 : -0.8), z: HUB.z + 96 + k * 4 };
      const pierNode = this.g.attach(end.x, end.z);
      if (door.node < 0 || pierNode < 0) { this.dockRoutes.push({ out: [], back: [] }); continue; }
      const out = polyline(this.g, door, { ...end, node: pierNode });
      this.dockRoutes.push({ out, back: out.slice().reverse() });
    }

    // A fisher on the end of the west pier, legs over the edge.
    this.fisher = person(2000);
    const rod = new THREE.Group();
    const rodMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.035, 3.2, 5), toonMaterial({ color: '#6a4a2a' }));
    rodMesh.position.set(0, 1.6, 0);
    rod.add(rodMesh);
    rod.position.set(0.3, 0.75, -0.35);
    rod.rotation.x = -0.9; // forward and up, out over the water
    // The line hangs straight down from the rod's tip to the sea.
    const tipY = 0.75 + 3.2 * Math.cos(0.9), tipZ = -0.35 - 3.2 * Math.sin(0.9);
    const drop = tipY + HAVEN_PIERS.top;
    const line = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, drop, 3), toonMaterial({ color: '#e8e8e8' }));
    line.position.set(0.3, tipY - drop / 2, tipZ);
    this.fisher.c.root.add(line);
    this.fisher.rod = rod;
    this.fisher.c.root.add(rod);

    // The lamplighter, with a long pole.
    this.lighter = person(3000);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.6, 5), toonMaterial({ color: '#4a3424' }));
    pole.position.set(0.45, 2.1, -0.35);
    pole.rotation.x = -0.25;
    const wick = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 4), new THREE.MeshBasicMaterial({ color: '#ffcf6a' }));
    wick.position.set(0, 1.32, 0);
    pole.add(wick);
    this.lighter.pole = pole;
    this.lighter.c.root.add(pole);

    // The evening crowd at the tavern's tables.
    opts.spots.filter((s) => s.piece === 'tavern' && s.id.startsWith('seat:')).forEach((spot, k) => {
      this.patrons.push({ p: person(4000 + k), spot });
    });

    // Gulls on the pier bollards.
    const mats = { white: toonMaterial({ color: '#f2f2ee' }), grey: toonMaterial({ color: '#9aa2aa' }), beak: toonMaterial({ color: '#e8b440' }) };
    for (const px of HAVEN_PIERS.xs) for (let z = HAVEN_PIERS.z0 + 24; z < HAVEN_PIERS.z1; z += 12) for (const side of [-1, 1]) {
      const gull = new Gull(new THREE.Vector3(HUB.x + px + side * (HAVEN_PIERS.w / 2 - 0.35), HAVEN_PIERS.top + 0.6, HUB.z + z), mats);
      this.gulls.push(gull);
      this.group.add(gull.root);
    }
  }

  private door(lx: number, lz: number, rot: number, d: number): Exit {
    const off = d / 2 + 1.1;
    const x = HUB.x + lx + Math.sin(rot) * off, z = HUB.z + lz + Math.cos(rot) * off;
    return { x, z, node: blocked(x, z) ? -1 : this.g.attach(x, z), pier: false };
  }

  private buildGraph(spots: TownSpot[]) {
    const g = this.g;
    // Rings round the fountain, the lanes, the quay, the piers.
    for (const [r, n] of [[6, 12], [10, 16], [14, 22], [19, 26]] as const) for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + r;
      g.add(Math.cos(a) * r, Math.sin(a) * r);
    }
    for (const p of HAVEN_PATHS) {
      let carry = 0;
      for (let k = 1; k < p.pts.length; k++) {
        const [ax, az] = p.pts[k - 1], [bx, bz] = p.pts[k];
        const d = Math.hypot(bx - ax, bz - az);
        for (let s = carry; s < d; s += 3.5) g.add(ax + ((bx - ax) * s) / d, az + ((bz - az) * s) / d);
        carry = (carry - d) % 3.5;
        if (carry < 0) carry += 3.5;
      }
      const last = p.pts[p.pts.length - 1];
      g.add(last[0], last[1]);
    }
    for (let x = -50; x <= 14; x += 4) { g.add(x, 57); g.add(x + 2, 61); }
    for (const px of HAVEN_PIERS.xs) {
      for (const z of [64.2, 65.6, 67.2, 69.5]) g.add(px, z);
      for (let z = 73; z <= 109; z += 4) g.add(px, z);
    }
    // Waypoints pieces mark, like the gap in a garden wall.
    for (const sp of spots) if (sp.id.startsWith('way:')) g.add(sp.pos.x - HUB.x, sp.pos.z - HUB.z);
    g.link(7.5);
    g.keepConnected(HUB.x, HUB.z + 10);

    // Places to go.
    for (const s of spots) {
      if (s.id === 'use:shop' || s.id === 'use:board') {
        const node = g.attach(s.pos.x, s.pos.z);
        if (node >= 0) this.pois.push({ kind: s.id === 'use:board' ? 'board' : 'shop', x: s.pos.x, z: s.pos.z, facing: s.facing, node });
      } else if (s.id.startsWith('seat:') && s.piece !== 'tavern') {
        // Walk up to the front of the bench, then sit.
        const x = s.pos.x - Math.sin(s.facing) * 0.75, z = s.pos.z - Math.cos(s.facing) * 0.75;
        const node = blocked(x, z) ? -1 : g.attach(x, z);
        if (node >= 0) this.pois.push({ kind: 'seat', x, z, y: s.pos.y, sx: s.pos.x, sz: s.pos.z, facing: s.facing, node });
      }
    }
    // Round the fountain's rim: come in from outside to the basin wall.
    const fx = HUB.x, fz = HUB.z;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + 0.2;
      let r = 7;
      while (r > 1.5 && !blocked(fx + Math.cos(a) * (r - 0.2), fz + Math.sin(a) * (r - 0.2))) r -= 0.2;
      const x = fx + Math.cos(a) * (r + 0.25), z = fz + Math.sin(a) * (r + 0.25);
      const node = g.attach(x, z);
      if (node >= 0) this.pois.push({ kind: 'fountain', x, z, facing: yawTo(fx - x, fz - z), node });
    }
    // Spots on the square where two townsfolk stop for a chat, facing each other.
    for (let k = 0; k < 7; k++) {
      const a = hash(k, 61) * Math.PI * 2, r = 8 + hash(k, 62) * 7;
      const x = fx + Math.cos(a) * r, z = fz + Math.sin(a) * r;
      const b = hash(k, 63) * Math.PI * 2;
      const ox = Math.cos(b) * 0.6, oz = Math.sin(b) * 0.6;
      for (const sgn of [1, -1]) {
        const px = x + ox * sgn, pz = z + oz * sgn;
        if (blocked(px, pz)) continue;
        const node = g.attach(px, pz);
        if (node >= 0) this.pois.push({ kind: 'chat', x: px, z: pz, facing: yawTo(-ox * sgn, -oz * sgn), node });
      }
    }
    for (const px of HAVEN_PIERS.xs) {
      const x = HUB.x + px, z = HUB.z + HAVEN_PIERS.z1 - 1.5;
      const node = g.attach(x, z);
      if (node >= 0) this.pois.push({ kind: 'view', x, z, facing: yawTo(0, 1), node });
    }
    for (const lx of [-34, -12, 2]) {
      const x = HUB.x + lx, z = HUB.z + 62.6;
      const node = g.attach(x, z);
      if (node >= 0) this.pois.push({ kind: 'view', x, z, facing: yawTo(0, 1), node });
    }

    // Ways in and out of town: lane ends, front doors, the pier ends.
    for (const p of HAVEN_PATHS) {
      if (p.name === 'Harbour Street') continue;
      const [lx, lz] = p.pts[p.pts.length - 1];
      const x = HUB.x + lx, z = HUB.z + lz;
      const node = g.attach(x, z);
      if (node >= 0) this.exits.push({ x, z, node, pier: false });
    }
    for (const l of HAVEN_LOTS) {
      if (l.id === 'shipwright') continue;
      const e = this.door(l.x, l.z, l.rot, l.d);
      if (e.node >= 0) this.exits.push(e);
    }
    for (const px of HAVEN_PIERS.xs) {
      const x = HUB.x + px + 1, z = HUB.z + HAVEN_PIERS.z1 - 0.6;
      const node = g.attach(x, z);
      if (node >= 0) this.exits.push({ x, z, node, pier: true });
    }
  }

  // ── time ──
  private dT(t: number) { return (((t % this.dayMs) + this.dayMs) % this.dayMs) / this.dayMs; }

  /** Is there a rush in the window holding time t, and of what kind? */
  rushAt(t: number): RushKind | null {
    const idx = Math.floor(t / RUSH_MS);
    const dT = this.dT(idx * RUSH_MS + RUSH_MS / 2);
    if (dT < 0.3 || dT > 0.74) return null;
    const dayBase = Math.floor(t / this.dayMs) * this.dayMs;
    const market = Math.floor((dayBase + 0.4 * this.dayMs) / RUSH_MS);
    if (idx === market) return 'market';
    if (hash(idx, 99) < 0.28) return hash(idx, 98) < 0.6 ? 'fleet' : 'fish';
    return null;
  }

  /** When the next rush starts after time t (for tests and the curious). */
  nextRush(t: number): number {
    for (let idx = Math.floor(t / RUSH_MS) + 1; idx < Math.floor(t / RUSH_MS) + 400; idx++) {
      const s = idx * RUSH_MS;
      if (this.rushAt(s) && !this.rushAt(s - 1)) return s;
    }
    return NaN;
  }

  private plan(i: number, s: number): Plan | null {
    const off = hash(i, 1) * SLOT;
    const T0 = s * SLOT - off, T1 = T0 + SLOT;
    let start = T0;
    const h = hash(i, s, 2);
    let rush = this.rushAt(T0);
    if (h >= density(this.dT(T0), !!rush)) {
      // A rush that begins during this slot brings more people, all at once.
      let rb = NaN;
      for (let idx = Math.floor(T0 / RUSH_MS) + 1; idx * RUSH_MS < T1 - 50_000; idx++) {
        const t = idx * RUSH_MS;
        if (this.rushAt(t) && !this.rushAt(t - 1)) { rb = t; break; }
      }
      if (Number.isNaN(rb)) return null;
      rush = this.rushAt(rb);
      if (h >= density(this.dT(rb), true)) return null;
      start = rb + hash(i, s, 4) * 20_000; // they don't all step off at the same second
    }
    const P = this.pois, E = this.exits;
    if (!P.length || E.length < 2) return null;
    const speed = 1.05 + hash(i, 7) * 0.5;
    const side = (hash(i, 5) - 0.5) * 1.4;
    // Where they go: one to three places.
    let count = 1 + Math.floor(hash(i, s, 3) * 3);
    // A market rush keeps everyone in the square.
    const pool = rush === 'market' ? P.filter((p) => p.kind !== 'view' && p.kind !== 'seat') : P;
    const total = pool.reduce((a, p) => a + PICK[p.kind], 0);
    const pick: Poi[] = [];
    for (let k = 0; pick.length < count && k < 12; k++) {
      let r = hash(i, s, 10 + k) * total, p = pool[0];
      for (const q of pool) { r -= PICK[q.kind]; if (r <= 0) { p = q; break; } }
      if (pick[pick.length - 1] !== p) pick.push(p);
    }
    const nearestExits = (x: number, z: number) => E.slice().sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
    const fromPier = (rush === 'fleet' || rush === 'fish') && start !== T0 ? hash(i, s, 5) < 0.8 : rush === 'fleet' && hash(i, s, 5) < 0.4;
    const piers = E.filter((e) => e.pier);
    const startExit = fromPier && piers.length ? piers[Math.floor(hash(i, s, 6) * piers.length)] : nearestExits(pick[0].x, pick[0].z)[Math.floor(hash(i, s, 6) * 4)];
    const build = (stops: Poi[], endExit: Exit) => {
      const legs: number[][][] = [];
      let at: { x: number; z: number; node: number } = startExit;
      for (const p of stops) { legs.push(polyline(this.g, at, p)); at = p; }
      legs.push(polyline(this.g, at, endExit));
      return legs;
    };
    let endExit = nearestExits(pick[pick.length - 1].x, pick[pick.length - 1].z)[Math.floor(hash(i, s, 8) * 4)];
    let legs = build(pick, endExit);
    const avail = T1 - start;
    let walkMs = legs.reduce((a, l) => a + lengthOf(l), 0) / speed * 1000;
    while (walkMs > avail * 0.75 && pick.length > 1) {
      pick.pop();
      endExit = nearestExits(pick[pick.length - 1].x, pick[pick.length - 1].z)[0];
      legs = build(pick, endExit);
      walkMs = legs.reduce((a, l) => a + lengthOf(l), 0) / speed * 1000;
      count--;
    }
    const v = walkMs > avail * 0.9 ? Math.min(2.4, speed * walkMs / (avail * 0.9)) : speed;
    walkMs = walkMs * speed / v;
    // Time to spare is spent at the stops: longest on a bench.
    const weight: Record<PoiKind, number> = { seat: 2.5, fountain: 1.3, view: 1.6, shop: 1, board: 0.8, chat: 1.8 };
    const wsum = pick.reduce((a, p) => a + weight[p.kind], 0);
    const spare = Math.max(0, avail - walkMs);
    const segs: Seg[] = [];
    let t = start;
    pick.forEach((p, k) => {
      t = walkSegs(segs, legs[k], t, v, side);
      const dwell = (spare * weight[p.kind]) / wsum;
      // Stand a little apart from anyone else at the same counter.
      const j = p.kind === 'seat' || p.kind === 'chat' ? 0 : (hash(i, 11) - 0.5) * 1.2;
      const jx = Math.cos(p.facing) * j, jz = -Math.sin(p.facing) * j;
      const last = segs[segs.length - 1];
      if (last) { last.bx += jx; last.bz += jz; }
      segs.push({ t0: t, t1: t + dwell, ax: p.x, az: p.z, bx: p.x, bz: p.z, poi: p, jx, jz });
      t += dwell;
    });
    t = walkSegs(segs, legs[legs.length - 1], t, v, side);
    return { segs, t0: start, t1: Math.max(t, T1), speed: v };
  }

  private lighterRoute(day: number): Plan | null {
    const dayBase = day * this.dayMs;
    const start = dayBase + 0.69 * this.dayMs, end = dayBase + 0.84 * this.dayMs;
    const chapel = HAVEN_LOTS.find((l) => l.id === 'chapel');
    const home = chapel ? this.door(chapel.x, chapel.z, chapel.rot, chapel.d) : this.exits[0];
    if (!home || home.node < 0) return null;
    // Stand by each lamp, nearest first.
    const stops: Poi[] = [];
    this.lampAt = HAVEN_LAMPS.map(() => NaN);
    for (const [lamp, [lx, lz]] of HAVEN_LAMPS.entries()) {
      const x = HUB.x + lx, z = HUB.z + lz;
      const near = this.g.nodes.map((n, i) => ({ n, i, d: Math.hypot(n.x - x, n.z - z) })).filter((o) => o.d < 12).sort((a, b) => a.d - b.d);
      for (const { n, i, d } of near.slice(0, 6)) {
        const sx = x + ((n.x - x) / d) * 0.95, sz = z + ((n.z - z) / d) * 0.95;
        if (blocked(sx, sz) || !clearLine(sx, sz, n.x, n.z)) continue;
        stops.push({ kind: 'view', x: sx, z: sz, facing: yawTo(x - sx, z - sz), node: i, lamp });
        break;
      }
    }
    const tour: Poi[] = [];
    let at = { x: home.x, z: home.z };
    while (stops.length) {
      let bi = 0, bd = Infinity;
      stops.forEach((s, k) => { const d = Math.hypot(s.x - at.x, s.z - at.z); if (d < bd) { bd = d; bi = k; } });
      at = stops[bi];
      tour.push(stops.splice(bi, 1)[0]);
    }
    const legs: number[][][] = [];
    let from: { x: number; z: number; node: number } = home;
    for (const p of tour) { legs.push(polyline(this.g, from, p)); from = p; }
    legs.push(polyline(this.g, from, home));
    const L = legs.reduce((a, l) => a + lengthOf(l), 0);
    const dwell = 2600;
    const v = Math.max(1.3, L / ((end - start - dwell * tour.length) / 1000));
    const segs: Seg[] = [];
    let t = start;
    tour.forEach((p, k) => {
      t = walkSegs(segs, legs[k], t, v, 0);
      segs.push({ t0: t, t1: t + dwell, ax: p.x, az: p.z, bx: p.x, bz: p.z, poi: p });
      // The wick touches the lamp a moment after the pole goes up.
      if (p.lamp !== undefined) this.lampAt[p.lamp] = t + LIGHT_AFTER;
      t += dwell;
    });
    t = walkSegs(segs, legs[legs.length - 1], t, v, 0);
    return { segs, t0: start, t1: t, speed: v };
  }

  /**
   * How lit lamp k (HAVEN_LAMPS order) is: unlit from late afternoon until the lamplighter
   * reaches it, then lit for the night. undefined: it simply follows night and day.
   */
  lampLight(k: number, clock: number, night: number): number | undefined {
    const plan = this.lighterPlan, at = this.lampAt[k];
    if (!plan || !Number.isFinite(at)) return undefined;
    const dayEnd = (Math.floor(plan.t0 / this.dayMs) + 1) * this.dayMs;
    if (clock < plan.t0 - 0.08 * this.dayMs || clock >= dayEnd) return undefined;
    if (clock < at) return 0;
    return Math.max(night, Math.min(1, 0.6 + (clock - at) / 1500));
  }

  /** Townsfolk are solid: keep the local player from walking through anyone. They don't budge. */
  pushOut(pos: THREE.Vector3) {
    if (!this.group.visible) return;
    const R = 0.6;
    const all: Person[] = [...this.walkers, ...this.dock, this.lighter, this.fisher, ...this.patrons.map((q) => q.p)];
    for (const p of all) {
      const r = p.c.root;
      if (!r.visible || Math.abs(pos.y - r.position.y) > 1.6) continue;
      const dx = pos.x - r.position.x, dz = pos.z - r.position.z;
      const d = Math.hypot(dx, dz);
      if (d >= R) continue;
      const nx = d > 1e-4 ? dx / d : 1, nz = d > 1e-4 ? dz / d : 0;
      pos.x = r.position.x + nx * R; pos.z = r.position.z + nz * R;
    }
  }

  /** Put a person where a plan says they are at time t. Returns false if they're not out. */
  private place(p: Person, plan: Plan | null, t: number, dt: number, extra: { carry?: boolean } = {}): boolean {
    if (!plan || t < plan.t0 || t >= plan.t1) return false;
    const segs = plan.segs;
    let seg = segs[segs.length - 1];
    for (const s of segs) if (t < s.t1) { seg = s; break; }
    if (t < seg.t0) seg = segs[0];
    const f = seg.t1 > seg.t0 ? Math.min(1, Math.max(0, (t - seg.t0) / (seg.t1 - seg.t0))) : 1;
    const root = p.c.root;
    if (seg.poi) {
      const sit = seg.poi.kind === 'seat';
      const x = sit ? seg.poi.sx! : seg.ax + (seg.jx ?? 0), z = sit ? seg.poi.sz! : seg.az + (seg.jz ?? 0);
      p.rooted = sit;
      if (sit) root.position.set(x, seg.poi.y !== undefined ? seg.poi.y : ground(x, z), z);
      else { const qx = x + (p.ox ?? 0), qz = z + (p.oz ?? 0); root.position.set(qx, ground(qx, qz), qz); }
      p.yaw = turn(p.yaw, seg.poi.facing, dt * 4);
      root.rotation.y = p.yaw;
      // A chat is two spots side by side in the list: they take turns to talk.
      const talk = seg.poi.kind === 'chat' ? ((Math.floor(t / 3800 + hash(Math.floor(t / 3800), 5) * 0.4) + this.pois.indexOf(seg.poi)) % 2 === 0 ? 1 : 0.3) : 0;
      p.c.animate(dt, { speed: 0, sit, pole: !!p.pole && t - seg.t0 < 2200, talk });
      if (talk === 1) this.talkers.push({ key: p, pos: root.position });
      if (p.pole) p.pole.rotation.x = t - seg.t0 < 2200 ? -1.1 : -0.25;
    } else {
      const x = seg.ax + (seg.bx - seg.ax) * f + (p.ox ?? 0), z = seg.az + (seg.bz - seg.az) * f + (p.oz ?? 0);
      p.rooted = false;
      root.position.set(x, ground(x, z), z);
      p.yaw = turn(p.yaw, yawTo(seg.bx - seg.ax, seg.bz - seg.az), dt * 8);
      root.rotation.y = p.yaw;
      p.c.animate(dt, { speed: plan.speed, carry: extra.carry });
      if (p.pole) p.pole.rotation.x = -0.25;
    }
    return true;
  }

  /**
   * clock: the shared sea clock (ms). you: where the local player stands (for the gulls).
   * eye: the camera, so people far away aren't animated.
   */
  update(dt: number, clock: number, you: THREE.Vector3, eye: THREE.Vector3) {
    const dT = this.dT(clock);
    this.talkers.length = 0;
    const hubD = Math.hypot(eye.x - HUB.x, eye.z - HUB.z);
    const awake = hubD < HUB.r * 2.2;
    this.group.visible = awake;

    // Rushes: say so once when one starts.
    const idx = Math.floor(clock / RUSH_MS);
    this.rush = this.rushAt(clock);
    if (idx !== this.lastRushIdx) {
      if (!Number.isNaN(this.lastRushIdx) && this.rush && !this.rushAt(idx * RUSH_MS - 1)) this.onRush(this.rush);
      this.lastRushIdx = idx;
    }
    if (!awake) return;

    for (let i = 0; i < WALKERS; i++) {
      const off = hash(i, 1) * SLOT;
      const s = Math.floor((clock + off) / SLOT);
      const memo = this.plans[i];
      if (memo.s !== s) { memo.s = s; memo.plan = this.plan(i, s); }
      const p = this.walkers[i];
      p.c.root.visible = this.place(p, memo.plan, clock, dt);
    }

    // Dockhands: out to the pier empty-handed, back loaded, through the working day.
    this.dock.forEach((p, k) => {
      const r = this.dockRoutes[k];
      p.c.root.visible = false;
      if (!r.out.length) return;
      const v = 1.25;
      const L = lengthOf(r.out);
      const legMs = (L / v) * 1000, pause = 5000;
      const period = 2 * (legMs + pause);
      const phase = hash(k, 77) * period;
      const cyc = Math.floor((clock + phase) / period);
      const c0 = cyc * period - phase;
      const startDT = this.dT(c0);
      if (startDT < 0.27 || startDT > 0.7) return;
      const segs: Seg[] = [];
      let t = walkSegs(segs, r.out, c0, v, 0);
      const pierEnd = r.out[r.out.length - 1];
      const fy = yawTo(1, 0);
      segs.push({ t0: t, t1: t + pause, ax: pierEnd[0], az: pierEnd[1], bx: pierEnd[0], bz: pierEnd[1], poi: { kind: 'view', x: pierEnd[0], z: pierEnd[1], facing: fy, node: 0 } });
      t += pause;
      const backStart = t;
      t = walkSegs(segs, r.back, t, v, 0);
      const carrying = clock >= backStart - pause * 0.4 && clock < t;
      p.crate!.visible = carrying;
      p.c.root.visible = this.place(p, { segs, t0: c0, t1: t, speed: v }, clock, dt, { carry: carrying });
    });

    // The fisher, from first light to evening.
    const fishing = dT > 0.23 && dT < 0.78;
    this.fisher.c.root.visible = fishing;
    if (fishing) {
      const x = HUB.x + HAVEN_PIERS.xs[0] - 1.1, z = HUB.z + HAVEN_PIERS.z1 - 0.15;
      this.fisher.rooted = true;
      this.fisher.c.root.position.set(x, HAVEN_PIERS.top + 0.05, z);
      this.fisher.c.root.rotation.y = yawTo(0, 1);
      this.fisher.c.animate(dt, { speed: 0, sit: true, rod: true });
      this.fisher.rod!.rotation.z = Math.sin(clock / 1700) * 0.05;
    }

    // The lamplighter at dusk.
    const day = Math.floor(clock / this.dayMs);
    if (day !== this.lighterDay) { this.lighterDay = day; this.lighterPlan = this.lighterRoute(day); }
    this.lighter.c.root.visible = this.place(this.lighter, this.lighterPlan, clock, dt);

    // The tavern fills up after dark; fuller still on a rush night.
    const night = dT > 0.74 || dT < 0.2;
    const evening = Math.floor(clock / (SLOT * 4));
    const playing = bardPlaying(clock, dT);
    this.patrons.forEach(({ p, spot }, k) => {
      const fill = playing ? 0.75 : 0.45;
      const here = night && hash(k, evening, 9) < fill;
      p.c.root.visible = here && eye.distanceTo(spot.pos) < 45;
      if (!p.c.root.visible) return;
      p.rooted = true;
      p.c.root.position.copy(spot.pos);
      p.c.root.rotation.y = spot.facing;
      // Round a table they take turns to talk, listen, and drink.
      const turn = Math.floor(clock / 4200);
      const talk = hash(k, turn, 13) < 0.4 ? 1 : 0.3;
      const drink = (clock / 1000 + k * 3.7) % 13 < 1.8;
      p.c.animate(dt, { speed: 0, sit: true, talk, drink });
      if (talk === 1 && !drink) this.talkers.push({ key: p, pos: p.c.root.position });
    });

    this.separate(dt);
    for (const gull of this.gulls) gull.update(dt, you);
  }

  private readonly crowd: Person[] = [];
  /**
   * Townsfolk keep a body's width apart. Plans come from the shared clock and can put two
   * people on one spot or one path; here each person nudges away from anyone too close, by
   * a small offset that eases back to nothing once they're clear. Seated people stay put and
   * everyone else steps round them. Offsets never push anyone into a wall.
   */
  private separate(dt: number) {
    const all = this.crowd;
    all.length = 0;
    for (const p of this.walkers) if (p.c.root.visible) all.push(p);
    for (const p of this.dock) if (p.c.root.visible) all.push(p);
    if (this.lighter.c.root.visible) all.push(this.lighter);
    if (this.fisher.c.root.visible) all.push(this.fisher);
    for (const q of this.patrons) if (q.p.c.root.visible) all.push(q.p);
    const R = 0.78, k = Math.min(1, dt * 9), ease = Math.min(1, dt * 0.6);
    for (const p of all) if (!p.rooted) { p.ox = (p.ox ?? 0) * (1 - ease); p.oz = (p.oz ?? 0) * (1 - ease); }
    for (let i = 0; i < all.length; i++) {
      const a = all[i], pa = a.c.root.position;
      for (let j = i + 1; j < all.length; j++) {
        const b = all[j], pb = b.c.root.position;
        if (a.rooted && b.rooted) continue;
        const dx = pa.x - pb.x, dz = pa.z - pb.z;
        if (Math.abs(dx) > R || Math.abs(dz) > R || Math.abs(pa.y - pb.y) > 1.5) continue;
        const d = Math.hypot(dx, dz);
        if (d >= R) continue;
        // Exactly on top of each other: part along a direction fixed for this pair.
        const h = hash(i, j, 41) * Math.PI * 2;
        const nx = d > 1e-3 ? dx / d : Math.cos(h), nz = d > 1e-3 ? dz / d : Math.sin(h);
        const push = (R - d) * k;
        const wa = a.rooted ? 0 : b.rooted ? 1 : 0.5, wb = 1 - wa;
        if (wa) { a.ox = (a.ox ?? 0) + nx * push * wa; a.oz = (a.oz ?? 0) + nz * push * wa; }
        if (wb) { b.ox = (b.ox ?? 0) - nx * push * wb; b.oz = (b.oz ?? 0) - nz * push * wb; }
      }
    }
    // Move them by the change in offset, clear of walls; keep the offset to what was possible.
    for (const p of all) {
      if (p.rooted) continue;
      let ox = p.ox ?? 0, oz = p.oz ?? 0;
      const m = Math.hypot(ox, oz);
      if (m > 1.6) { ox *= 1.6 / m; oz *= 1.6 / m; }
      const r = p.c.root.position;
      const bx = r.x - (p.lastOx ?? 0), bz = r.z - (p.lastOz ?? 0);
      const q = { x: bx + ox, z: bz + oz };
      resolve(q, r.y, 0.3);
      p.ox = q.x - bx; p.oz = q.z - bz;
      p.lastOx = p.ox; p.lastOz = p.oz;
      r.set(q.x, ground(q.x, q.z), q.z);
    }
  }

  /** How many strollers are out right now (for tests). */
  get count() { return this.walkers.filter((w) => w.c.root.visible).length; }
}

function turn(a: number, b: number, f: number) {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * Math.min(1, f);
}
