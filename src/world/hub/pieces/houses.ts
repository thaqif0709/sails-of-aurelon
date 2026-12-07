/**
 * Tidehaven's townhouses: eight buildings that make the harbour town look grown over
 * centuries. A tall brick merchant's house, a long weatherboard house, a fieldstone
 * fisherman's cottage under thatch, a jettied corner house with a turret, a tarred harbour
 * warehouse, a whitewashed cottage with a garden, a seafarers' chapel and a terrace of three.
 *
 * "Texture" here is geometry and vertex colour: brick courses, stone blocks, plank lines and
 * tile rows are small coloured quads laid just proud of each wall. Every piece is built in
 * local space (origin at the footprint centre, door toward +Z) and merged into one mesh per
 * shared material. None of the houses can be entered.
 */
import * as THREE from 'three';
import { glowMaterial, glowSprite } from '../glow';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toonMaterial } from '../../../render/materials';
import { surfaceMaterial } from '../../../render/surfaces';
import type { HubKit, HubPiece } from '../types';
import { buildRoom, carve, carveTris, roomHoles, type Hole, type RoomSpec } from '../interior';

// ───────────────────────── shared materials ─────────────────────────

/** Everything lit: one vertex-coloured toon material for the whole kit. */
const MAT = surfaceMaterial();
/** Chimney smoke puffs (instanced, tinted per instance). */
const MAT_INST = toonMaterial({ emissive: '#30383c' });
/** Glowing bits (lantern glass, gold stars): a touch dimmer by day. */
const GLOW = new THREE.MeshBasicMaterial({ vertexColors: true });
/** Window panes of lived-in rooms: dusky glass by day, lamplit at night. */
const WIN = new THREE.MeshBasicMaterial({ color: '#40566a' });
/** Window panes of empty rooms: they stay dark at night. */
const WIN_OFF = new THREE.MeshBasicMaterial({ color: '#40566a' });
/** Soft additive halo, only visible at night. */
const HALO = glowMaterial('#ffd27a');

const WIN_DAY = new THREE.Color('#40566a'), WIN_NIGHT = new THREE.Color('#ffcf7a'), WIN_DARK = new THREE.Color('#1d2738');

function setNight(night: number, time: number): void {
  const n = Math.min(1, Math.max(0, night));
  GLOW.color.setScalar(0.8 + 0.2 * n + n * 0.04 * Math.sin(time * 7.3));
  WIN.color.copy(WIN_DAY).lerp(WIN_NIGHT, n);
  WIN_OFF.color.copy(WIN_DAY).lerp(WIN_DARK, n);
  HALO.opacity = n * (0.5 + 0.06 * Math.sin(time * 5.1));
}

// ───────────────────────── palette ─────────────────────────

const WOOD = '#8a6a44', WOOD_D = '#6a4a30', WOOD_L = '#a98458', TIMBER = '#5a3e28', TIMBER_D = '#43301f';
const STONE = '#b8ad98', STONE_D = '#8f8678', STONE_L = '#cfc5b0', WHITE = '#f2efe6';
const BRASS = '#d9b25a', GOLD = '#f0c648', IRON = '#3a3a44', LAMP = '#ffd27a';
const LEAF = '#4f8f4a', LEAF_D = '#3a7040', MOSS = '#6f8f45', MOSS_D = '#56743a';
const ROPE = '#c9a96a', CANVAS = '#d8c090', TERRA = '#b5563a';
const FLOWERS = ['#e86a8a', '#f0c040', '#e8503a', '#f4f0e0'];

interface Tiles { pal: string[]; lip: string; ridge: string; cw: number; rl: number; lift?: number; hole?: number; moss?: number; mossPal?: string[] }
const PANTILE: Tiles = { pal: ['#c8683e', '#b85a36', '#d47a4a', '#c06038'], lip: '#8e4028', ridge: '#a84e30', cw: 0.7, rl: 0.75, hole: 0.03 };
const PANTILE_OLD: Tiles = { pal: ['#a85a3c', '#98503a', '#b4684a', '#8c4a36'], lip: '#6e3626', ridge: '#8a4630', cw: 0.85, rl: 0.9, hole: 0.035, moss: 0.03 };
const SLATE: Tiles = { pal: ['#6a7480', '#5c6672', '#78828c', '#626c7a'], lip: '#434c58', ridge: '#4c5662', cw: 0.75, rl: 0.75, hole: 0.02 };
const SLATE_BLUE: Tiles = { pal: ['#4f6480', '#465a74', '#5a708c', '#4a607c'], lip: '#34455c', ridge: '#3c4e66', cw: 0.8, rl: 0.8 };
const SLATE_PLUM: Tiles = { pal: ['#5e4c5c', '#544252', '#6a5868', '#584658'], lip: '#3c2e3c', ridge: '#463646', cw: 0.7, rl: 0.75, hole: 0.03 };
const SHINGLE: Tiles = { pal: ['#7a5a3e', '#6a4c34', '#8a6a4a', '#5c4230'], lip: '#3e2c20', ridge: '#4e3828', cw: 0.75, rl: 0.75, moss: 0.04 };
const THATCH: Tiles = { pal: ['#c9a85a', '#b89548', '#d4b468', '#bea050'], lip: '#8a6f38', ridge: '#a8873e', cw: 0.5, rl: 0.8, lift: 0.24, moss: 0.08, mossPal: ['#9a9c4e', '#868e46', '#a8a456'] };
const COPPER: Tiles = { pal: ['#5aa890', '#4a9882', '#6ab89e', '#52a08a'], lip: '#357a68', ridge: '#3f8a76', cw: 0.9, rl: 0.9, lift: 0.07 };

// ───────────────────────── geometry builder ─────────────────────────

type Col = string | ((x: number, y: number, z: number) => string);
const colors = new Map<string, THREE.Color>();
function C(hex: string): THREE.Color {
  let c = colors.get(hex);
  if (!c) { c = new THREE.Color(hex); colors.set(hex, c); }
  return c;
}
const darker = new Map<string, string>();
/** The same colour, scaled in brightness (cached). */
function dk(hex: string, f: number): string {
  const key = hex + f;
  let out = darker.get(key);
  if (!out) { out = '#' + C(hex).clone().multiplyScalar(f).getHexString(); darker.set(key, out); }
  return out;
}
const pick = (pal: string[], r: number): string => pal[Math.min(pal.length - 1, Math.floor(r * pal.length))];

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Each piece resets this, so its random detail is the same on every build. */
let SEED = 1;
const nextRng = (): (() => number) => rng(SEED++ * 7919);

const UP = new THREE.Vector3(0, 1, 0);

/** Collects flat-coloured solids (per-face colour) and merges them into one mesh. */
class Geo {
  private parts: THREE.BufferGeometry[] = [];
  private stack: THREE.Matrix4[] = [new THREE.Matrix4()];
  tris = 0;

  /** Enter a sub-frame: translate, then yaw / pitch / roll. */
  push(x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0): this {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(1, 1, 1));
    this.stack.push(this.stack[this.stack.length - 1].clone().multiply(m));
    return this;
  }
  pop(): this { this.stack.pop(); return this; }

  /** Boxes to cut out of everything added from now on (a room and its doorway). */
  holes: Hole[] = [];

  addM(src: THREE.BufferGeometry, col: Col, m: THREE.Matrix4): this {
    const full = new THREE.Matrix4().multiplyMatrices(this.stack[this.stack.length - 1], m);
    if (this.holes.length) {
      const cut = carve(src, full, this.holes);
      if (cut === 'clip') {
        this.place(src, col, full);
        const geo = this.parts[this.parts.length - 1];
        carveTris(geo, this.holes);
        if (!geo.getAttribute('normal')) geo.computeVertexNormals();
        return this;
      }
      if (cut) { for (const [g2, m2] of cut) this.place(g2, col, m2); return this; }
    }
    return this.place(src, col, full);
  }
  private place(src: THREE.BufferGeometry, col: Col, full: THREE.Matrix4): this {
    const geo = src.index ? src.toNonIndexed() : src;
    geo.deleteAttribute('uv');
    const pos = geo.getAttribute('position');
    const arr = new Float32Array(pos.count * 3);
    for (let k = 0; k < pos.count; k += 3) {
      const c = typeof col === 'string' ? C(col) : C(col(
        (pos.getX(k) + pos.getX(k + 1) + pos.getX(k + 2)) / 3,
        (pos.getY(k) + pos.getY(k + 1) + pos.getY(k + 2)) / 3,
        (pos.getZ(k) + pos.getZ(k + 1) + pos.getZ(k + 2)) / 3));
      for (let j = 0; j < 3; j++) { arr[(k + j) * 3] = c.r; arr[(k + j) * 3 + 1] = c.g; arr[(k + j) * 3 + 2] = c.b; }
    }
    geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    geo.applyMatrix4(full);
    geo.computeVertexNormals();
    this.tris += pos.count / 3;
    this.parts.push(geo);
    return this;
  }
  /** Ready-made triangles: flat arrays of positions and colours, three numbers per vertex. */
  raw(pos: number[], col: number[]): this {
    if (!pos.length) return this;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
    geo.applyMatrix4(this.stack[this.stack.length - 1]);
    if (this.holes.length) carveTris(geo, this.holes);
    geo.computeVertexNormals();
    this.tris += pos.length / 9;
    this.parts.push(geo);
    return this;
  }
  add(src: THREE.BufferGeometry, col: Col, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): this {
    return this.addM(src, col, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)));
  }
  box(col: Col, w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): this {
    return this.add(new THREE.BoxGeometry(w, h, d), col, x, y, z, rx, ry, rz);
  }
  /** Upright cylinder / frustum centred on (x, y, z). */
  cyl(col: Col, rTop: number, rBot: number, h: number, seg: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): this {
    return this.add(new THREE.CylinderGeometry(rTop, rBot, h, seg), col, x, y, z, rx, ry, rz);
  }
  ball(col: Col, r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1): this {
    return this.add(new THREE.SphereGeometry(r, 6, 4), col, x, y, z, 0, 0, 0, sx, sy, sz);
  }
  /** Tiny faceted blob: flowers, knobs, leaves. */
  gem(col: Col, r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, rz = 0): this {
    return this.add(new THREE.OctahedronGeometry(r, 0), col, x, y, z, 0, 0, rz, sx, sy, sz);
  }
  /** A flat rectangle facing +Z (two triangles): panes, glazing bars, painted marks. */
  quad(col: Col, w: number, h: number, x: number, y: number, z: number, rz = 0): this {
    return this.add(new THREE.PlaneGeometry(w, h), col, x, y, z, 0, 0, rz);
  }
  /** A flat disc facing +Z. */
  disc(col: Col, r: number, x: number, y: number, z: number, seg = 10): this {
    return this.add(new THREE.CircleGeometry(r, seg), col, x, y, z);
  }
  /** A tapered rod from one point to another. */
  limb(col: Col, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r0: number, r1 = r0, sides = 5): this {
    const a = new THREE.Vector3(x0, y0, z0), b = new THREE.Vector3(x1, y1, z1);
    const dir = b.clone().sub(a);
    const len = dir.length();
    const q = new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize());
    return this.addM(new THREE.CylinderGeometry(r1, r0, len, sides), col, new THREE.Matrix4().compose(a.add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)));
  }
  mesh(mat: THREE.Material): THREE.Mesh | null {
    if (!this.parts.length) return null;
    const geo = mergeGeometries(this.parts, false);
    for (const p of this.parts) p.dispose();
    this.parts = [];
    return new THREE.Mesh(geo, mat);
  }
}

/** One building's geometry, sorted by material. */
class B {
  g = new Geo();     // lit, vertex-coloured
  lit = new Geo();   // panes that glow at night
  off = new Geo();   // panes that stay dark
  glow = new Geo();  // lanterns, stars
  constructor(seed: number) { SEED = seed; }
  push(x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0): this {
    for (const k of [this.g, this.lit, this.off, this.glow]) k.push(x, y, z, ry, rx, rz);
    return this;
  }
  pop(): this {
    for (const k of [this.g, this.lit, this.off, this.glow]) k.pop();
    return this;
  }
  /** Carve a room and its doorway out of everything built after this. */
  cut(spec: RoomSpec): RoomSpec {
    const h = roomHoles(spec);
    for (const k of [this.g, this.lit, this.off, this.glow]) k.holes = [...k.holes, ...h];
    return spec;
  }
}

/**
 * Make a finished house enterable: drop its one big collider (the solid at index `body`)
 * and build the room behind the door.
 */
function enterable(p: HubPiece, spec: RoomSpec, body = 0): HubPiece {
  p.solids.splice(body, 1);
  buildRoom(p, spec);
  return p;
}

/** Triangular prism: base `span` wide across Z, h high, ridge along X, len long. */
function prismX(len: number, span: number, h: number): THREE.BufferGeometry {
  const a = span / 2, e = len / 2;
  const A0 = [-a, 0, e], B0 = [a, 0, e], C0 = [0, h, e], A1 = [-a, 0, -e], B1 = [a, 0, -e], C1 = [0, h, -e];
  const tris = [A0, B0, C0, B1, A1, C1, A1, A0, C0, A1, C0, C1, B0, B1, C1, B0, C1, C0, A0, A1, B1, A0, B1, B0];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tris.flat()), 3));
  g.rotateY(Math.PI / 2);
  g.computeVertexNormals();
  return g;
}

function quadXY(pos: number[], col: number[], x0: number, y0: number, x1: number, y1: number, z: number, c: THREE.Color): void {
  pos.push(x0, y0, z, x1, y0, z, x1, y1, z, x0, y0, z, x1, y1, z, x0, y1, z);
  for (let i = 0; i < 6; i++) col.push(c.r, c.g, c.b);
}

interface PanelOpt {
  /** Course height and unit width. */
  rh: number; cw: number;
  /** Colour of one unit: its centre (panel frame) and two random numbers. */
  col: (x: number, y: number, r: number, r2: number) => string;
  /** Odd courses start with this fraction of a unit (0.5 = running bond, 1 = stacked). */
  bond?: number;
  /** Mortar gap around each unit (the wall behind shows through). */
  gap?: number;
  /** Random variation of unit widths / course heights, 0..1. */
  jit?: number; rjit?: number;
  /** Wall width at a given height (gables, stepped tops). */
  wAt?: (y: number) => number;
  /** A shadow line under every course (overlapping boards). */
  strip?: (c: string) => string;
}

/** A wall surface of coloured units facing +Z in the current frame: centred on x, from y0 up to y0 + h, on plane z. */
function panel(g: Geo, x: number, y0: number, z: number, w: number, h: number, o: PanelOpt): void {
  const rnd = nextRng();
  const n = Math.max(1, Math.round(h / o.rh));
  const hs: number[] = [];
  let tot = 0;
  for (let i = 0; i < n; i++) { const hh = 1 + (o.rjit ?? 0) * (rnd() - 0.5); hs.push(hh); tot += hh; }
  const pos: number[] = [], col: number[] = [];
  const gap = (o.gap ?? 0) / 2;
  let y = y0;
  for (let r = 0; r < n; r++) {
    const rh = (hs[r] / tot) * h, ya = y, yb = y + rh;
    y = yb;
    const W = o.wAt ? Math.min(w, o.wAt(yb - 0.001)) : w;
    if (W <= 0.1) continue;
    let xa = -W / 2, first = true;
    while (xa < W / 2 - 1e-4) {
      let cw = o.cw * (1 + (o.jit ?? 0) * (rnd() - 0.5));
      if (first && r % 2) cw *= o.bond ?? 0.5;
      first = false;
      let xb = xa + cw;
      if (W / 2 - xb < o.cw * 0.35) xb = W / 2;
      const c = o.col(x + (xa + xb) / 2, (ya + yb) / 2, rnd(), rnd());
      const sh = o.strip ? rh * 0.26 : 0;
      quadXY(pos, col, x + xa + gap, ya + gap + sh, x + xb - gap, yb - gap, z, C(c));
      if (o.strip) quadXY(pos, col, x + xa, ya, x + xb, ya + sh, z, C(o.strip(c)));
      xa = xb;
    }
  }
  g.raw(pos, col);
}

/**
 * One roof slope in the current frame: x runs along the ridge, z runs down the slope from
 * the ridge line (z = 0), y is the outward normal. Rows of tiles overlap like shingles.
 */
function slope(g: Geo, wTop: number, wBot: number, L: number, t: Tiles): void {
  const rnd = nextRng();
  const rows = Math.max(2, Math.round(L / t.rl)), cl = L / rows, lift = t.lift ?? 0.11;
  const pos: number[] = [], col: number[] = [];
  const put = (c: THREE.Color, ...v: number[]): void => { pos.push(...v); for (let i = 0; i < v.length / 3; i++) col.push(c.r, c.g, c.b); };
  for (let k = 0; k < rows; k++) {
    const s0 = k * cl, s1 = Math.min(L, (k + 1) * cl + (k < rows - 1 ? cl * 0.1 : 0));
    const wa = wTop + (wBot - wTop) * (s0 / L), wb = wTop + (wBot - wTop) * (s1 / L);
    const n = Math.max(1, Math.round((wa + wb) / 2 / t.cw));
    const half = k % 2 ? 0.5 : 0;
    for (let i = 0; i <= n; i++) {
      const f0 = Math.max(0, (i - half) / n), f1 = Math.min(1, (i + 1 - half) / n);
      if (f1 - f0 < 1e-4) continue;
      const r = rnd(), r2 = rnd();
      const hole = r2 < (t.hole ?? 0) && k > 0;
      const c = C(hole ? dk(t.lip, 0.7) : r2 > 1 - (t.moss ?? 0) * (0.5 + k / rows) ? pick(t.mossPal ?? [MOSS, MOSS_D], r) : pick(t.pal, r));
      const n0 = 0.02, n1 = hole ? 0.03 : lift;
      const ax = -wa / 2 + f0 * wa, bx = -wa / 2 + f1 * wa, cx = -wb / 2 + f1 * wb, dx = -wb / 2 + f0 * wb;
      put(c, ax, n0, s0, dx, n1, s1, cx, n1, s1, ax, n0, s0, cx, n1, s1, bx, n0, s0);
    }
    const lc = C(t.lip);
    put(lc, -wb / 2, -0.03, s1, wb / 2, -0.03, s1, wb / 2, lift, s1, -wb / 2, -0.03, s1, wb / 2, lift, s1, -wb / 2, lift, s1);
  }
  g.raw(pos, col);
}

interface RoofOpt { wall?: string | null; barge?: string | null; under?: string }

/** A gable roof in the current frame: ridge along X, eaves at y = 0 along z = ±span / 2. */
function gable(g: Geo, len: number, span: number, rise: number, over: number, overEnd: number, t: Tiles, o: RoofOpt = {}): void {
  const a = Math.atan2(rise, span / 2), L = (span / 2 + over) / Math.cos(a), full = len + 2 * overEnd;
  if (o.wall) g.add(prismX(len, span, rise), o.wall, 0, 0, 0);
  for (const s of [0, 1]) {
    g.push(0, rise, 0, s ? Math.PI : 0, a);
    slope(g, full, full, L, t);
    g.box(o.under ?? dk(t.lip, 0.85), full - 0.04, 0.1, L, 0, -0.06, L / 2);
    if (o.barge) for (const e of [-1, 1]) g.box(o.barge, 0.1, 0.3, L + 0.04, e * (full / 2 + 0.03), 0.02, L / 2);
    g.pop();
  }
  g.box(t.ridge, full + 0.06, 0.22, 0.4, 0, rise + 0.07, 0);
}

/** A hipped roof in the current frame (a pyramid when w = d): long axis X, eaves at y = 0. */
function hip(g: Geo, w: number, d: number, rise: number, over: number, t: Tiles, soffit: string = dk(t.lip, 0.85)): void {
  const a = Math.atan2(rise, d / 2), L = (d / 2 + over) / Math.cos(a), rl = Math.max(0, w - d), drop = over * Math.tan(a);
  for (const s of [0, 1]) {
    g.push(0, rise, 0, s ? Math.PI : 0, a);
    slope(g, rl, w + 2 * over, L, t);
    g.pop();
    g.push((s ? -1 : 1) * rl / 2, rise, 0, (s ? -1 : 1) * Math.PI / 2, a);
    slope(g, 0, d + 2 * over, L, t);
    g.pop();
  }
  g.box(soffit, w + 2 * over - 0.3, 0.14, d + 2 * over - 0.3, 0, -drop + 0.09, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.limb(t.ridge, sx * rl / 2, rise + 0.05, 0, sx * (w / 2 + over), -drop + 0.08, sz * (d / 2 + over), 0.13, 0.13, 4);
  if (rl > 0) g.box(t.ridge, rl + 0.3, 0.22, 0.4, 0, rise + 0.07, 0);
}

/**
 * Run fn once per wall of a box body centred on (cx, cz). Inside fn the frame is turned so
 * local +Z is the wall's outward normal and the wall plane is z = zf. side: 0 front (+Z),
 * 1 right (+X; local +x runs toward the back), 2 back, 3 left (local +x runs toward the front).
 */
function sides(b: B, cx: number, cz: number, w: number, d: number, fn: (side: number, fw: number, zf: number) => void): void {
  for (let s = 0; s < 4; s++) {
    b.push(cx, 0, cz, [0, Math.PI / 2, Math.PI, -Math.PI / 2][s]);
    fn(s, s % 2 ? d : w, s % 2 ? w / 2 : d / 2);
    b.pop();
  }
}

function makePiece(w: number, d: number, b: B, extra: (THREE.Object3D | null)[] = []): HubPiece {
  const group = new THREE.Group();
  const meshes = [b.g.mesh(MAT), b.lit.mesh(WIN), b.off.mesh(WIN_OFF), b.glow.mesh(GLOW), ...extra];
  for (const m of meshes) if (m) group.add(m);
  group.userData.tris = b.g.tris + b.lit.tris + b.off.tris + b.glow.tris;
  const p: HubPiece = { group, solids: [], circles: [], platforms: [], spots: [], footprint: { w, d } };
  p.update = (_dt, time, night) => setNight(night, time);
  return p;
}

// ───────────────────────── chimney smoke ─────────────────────────

const M4 = new THREE.Matrix4();
const PUFF_GEO = new THREE.IcosahedronGeometry(1, 0);
const PUFFS = 4;

function smokeMesh(): THREE.InstancedMesh {
  const m = new THREE.InstancedMesh(PUFF_GEO, MAT_INST, PUFFS);
  const c = C('#e4e0d8');
  M4.makeScale(0, 0, 0);
  for (let i = 0; i < PUFFS; i++) { m.setMatrixAt(i, M4); m.setColorAt(i, c); }
  return m;
}
/** A column of puffs rising from (x, y, z): they swell, drift and shrink away. */
function puffColumn(m: THREE.InstancedMesh, time: number, x: number, y: number, z: number): void {
  for (let i = 0; i < PUFFS; i++) {
    const t = (time * 0.16 + i / PUFFS) % 1;
    const s = 0.36 * Math.sin(Math.PI * Math.min(1, t * 1.15)) * (0.6 + 0.4 * t) + 0.0001;
    const wob = Math.sin(time * 1.3 + i * 2.4) * 0.12 * t;
    M4.makeScale(s, s, s).setPosition(x + 0.7 * t + wob, y + 2.2 * t, z + 0.2 * t + wob * 0.6);
    m.setMatrixAt(i, M4);
  }
  m.instanceMatrix.needsUpdate = true;
}
/** Give a finished piece a smoking chimney: the puffs start at (x, y, z). */
function addSmoke(p: HubPiece, x: number, y: number, z: number): void {
  const smoke = smokeMesh();
  p.group.add(smoke);
  puffColumn(smoke, 1, x, y, z);
  smoke.computeBoundingSphere();
  p.update = (_dt, time, night) => { setNight(night, time); puffColumn(smoke, time, x, y, z); };
}

// ───────────────────────── shared details ─────────────────────────

interface WinOpt {
  frame?: string;
  bars?: 'cross' | 'sash' | 'grid' | 'star' | 'none';
  sill?: string | null;
  lintel?: string | null;
  shutter?: string | null;
  box?: boolean;
  lit?: boolean;
  arch?: boolean;
  round?: boolean;
}

/** A window on the +Z face of the current frame, centred at (x, y) on plane z. */
function win(b: B, x: number, y: number, z: number, w: number, h: number, o: WinOpt = {}): void {
  const g = b.g, fr = o.frame ?? WHITE, bars = o.bars ?? 'cross';
  const lit = o.lit ?? ((Math.round(x * 7 + y * 13 + z * 5 + w * 31) % 5) + 5) % 5 < 3;
  const pane = lit ? b.lit : b.off;
  const bw = 0.09, zb = z + 0.1;
  if (o.round) {
    const r = w / 2;
    g.cyl(fr, r + 0.15, r + 0.15, 0.14, 10, x, y, z, Math.PI / 2);
    pane.disc('#ffffff', r, x, y, z + 0.085, 10);
    if (bars === 'star') for (let k = 0; k < 4; k++) g.quad(fr, r * 2, bw * 0.8, x, y, zb, (k * Math.PI) / 4);
    else if (bars !== 'none') g.quad(fr, r * 2, bw, x, y, zb).quad(fr, bw, r * 2, x, y, zb);
    return;
  }
  g.box(fr, w + 0.26, h + 0.26, 0.14, x, y, z);
  pane.quad('#ffffff', w, h, x, y, z + 0.085);
  if (o.arch) {
    g.cyl(fr, w / 2 + 0.13, w / 2 + 0.13, 0.14, 10, x, y + h / 2, z, Math.PI / 2);
    pane.disc('#ffffff', w / 2, x, y + h / 2, z + 0.085, 10);
  }
  if (bars === 'cross') g.quad(fr, bw, h, x, y, zb).quad(fr, w, bw, x, y + h * 0.14, zb);
  else if (bars === 'sash') g.quad(fr, w, bw * 1.3, x, y, zb).quad(fr, bw, h, x, y, zb);
  else if (bars === 'grid') {
    g.quad(fr, bw, h, x - w / 6, y, zb).quad(fr, bw, h, x + w / 6, y, zb);
    g.quad(fr, w, bw, x, y + h / 6, zb).quad(fr, w, bw, x, y - h / 6, zb);
  }
  if (o.sill !== null) g.box(o.sill ?? STONE_L, w + 0.42, 0.1, 0.24, x, y - h / 2 - 0.15, z + 0.06);
  if (o.lintel) g.box(o.lintel, w + 0.46, 0.2, 0.12, x, y + h / 2 + 0.2, z + 0.02);
  if (o.shutter) {
    for (const sx of [-1, 1]) {
      const cx = x + sx * (w / 2 + 0.13 + w * 0.23);
      g.box(o.shutter, w * 0.46, h + 0.14, 0.08, cx, y, z + 0.02);
      g.quad(dk(o.shutter, 0.7), w * 0.34, 0.07, cx, y + h * 0.27, z + 0.065).quad(dk(o.shutter, 0.7), w * 0.34, 0.07, cx, y - h * 0.27, z + 0.065);
    }
  }
  if (o.box) {
    g.box(WOOD, w + 0.3, 0.22, 0.3, x, y - h / 2 - 0.26, z + 0.22);
    flowers(g, x, y - h / 2 - 0.15, z + 0.22, w + 0.2);
  }
}

function flowers(g: Geo, x: number, y: number, z: number, w: number, hues: string[] = FLOWERS): void {
  const n = Math.max(2, Math.round(w / 0.4));
  for (let i = 0; i < n; i++) {
    const fx = x - w / 2 + (i + 0.5) * (w / n);
    g.gem(i % 2 ? LEAF : LEAF_D, 0.2, fx, y + 0.05, z, 1.1, 0.9, 0.9);
    g.gem(hues[i % hues.length], 0.1, fx + (i % 2 ? 0.05 : -0.04), y + 0.23, z + 0.05);
  }
}

/** A boxed lantern: iron cap and base on g, glowing glass on glow. Centre of the glass at (x, y, z). */
function lantern(b: B, x: number, y: number, z: number, s = 0.14): void {
  b.glow.cyl(LAMP, s * 0.8, s * 0.6, s * 1.5, 4, x, y, z, 0, Math.PI / 4);
  b.g.cyl(IRON, 0.02, s, s * 0.6, 4, x, y + s * 1.05, z, 0, Math.PI / 4).box(IRON, s * 1.1, s * 0.2, s * 1.1, x, y - s * 0.82, z);
}
/** A lantern on an iron arm sticking out of the +Z wall at (x, y, z). */
function wallLamp(b: B, x: number, y: number, z: number, s = 0.14): void {
  b.g.limb(IRON, x, y + 0.34, z, x, y + 0.34, z + 0.38, 0.025).box(IRON, 0.03, 0.14, 0.03, x, y + 0.27, z + 0.34);
  lantern(b, x, y, z + 0.34, s);
}

interface DoorOpt { frame?: string; step?: number; stepCol?: string; noStep?: boolean; arch?: boolean; fan?: boolean; lamp?: -1 | 0 | 1; lampY?: number; straps?: boolean }

/** A closed door on the +Z face of the current frame, centred on x, standing on a step. */
function door(b: B, x: number, z: number, w: number, h: number, col: string, o: DoorOpt = {}): void {
  const g = b.g, y0 = o.step ?? 0.2, fr = o.frame ?? TIMBER;
  if (y0 > 0 && !o.noStep) g.box(o.stepCol ?? STONE, w + 0.7, y0, 0.7, x, y0 / 2, z + 0.3);
  const fh = h + (o.fan ? 0.5 : 0);
  g.box(fr, w + 0.32, fh + 0.16, 0.16, x, y0 + (fh + 0.16) / 2, z).box(col, w, h, 0.1, x, y0 + h / 2, z + 0.06);
  if (o.arch) {
    g.cyl(fr, w / 2 + 0.16, w / 2 + 0.16, 0.16, 10, x, y0 + h, z, Math.PI / 2);
    g.cyl(col, w / 2, w / 2, 0.1, 10, x, y0 + h, z + 0.06, Math.PI / 2);
  }
  if (o.fan) { b.lit.quad('#ffffff', w, 0.36, x, y0 + h + 0.24, z + 0.09); g.quad(fr, 0.08, 0.36, x, y0 + h + 0.24, z + 0.1); }
  const d = dk(col, 0.72);
  for (const sx of [-1, 1]) g.quad(d, 0.05, h - 0.12, x + sx * w * 0.2, y0 + h / 2, z + 0.115);
  if (o.straps !== false) g.quad(IRON, w - 0.12, 0.09, x, y0 + h * 0.8, z + 0.12).quad(IRON, w - 0.12, 0.09, x, y0 + h * 0.2, z + 0.12);
  g.gem(BRASS, 0.08, x + w * 0.32, y0 + h * 0.5, z + 0.14);
  if (o.lamp) wallLamp(b, x + o.lamp * (w / 2 + 0.38), y0 + (o.lampY ?? 1.85), z + 0.02);
}

function chimney(g: Geo, x: number, y: number, z: number, h: number, w = 0.8, col = '#a8685a', pots = 2, cap = STONE_D): void {
  g.box(col, w, h, w, x, y + h / 2, z).box(dk(col, 0.8), w + 0.1, 0.22, w + 0.1, x, y + h - 0.45, z).box(cap, w + 0.18, 0.16, w + 0.18, x, y + h, z);
  if (pots === 1) g.cyl(TERRA, 0.15, 0.19, 0.36, 6, x, y + h + 0.25, z);
  else if (pots === 2) g.cyl(TERRA, 0.14, 0.17, 0.34, 6, x - w * 0.24, y + h + 0.24, z).cyl(TERRA, 0.14, 0.17, 0.26, 6, x + w * 0.24, y + h + 0.2, z);
}

/** Eight-pointed star, flat in the XY plane. */
function star(g: Geo, col: string, x: number, y: number, z: number, r: number, thick = 0.3): void {
  g.gem(col, r, x, y, z, 1, 0.3, thick).gem(col, r, x, y, z, 0.3, 1, thick);
  g.gem(col, r * 0.62, x, y, z, 1, 0.34, thick, Math.PI / 4).gem(col, r * 0.62, x, y, z, 0.34, 1, thick, Math.PI / 4);
}
function crate(g: Geo, x: number, y: number, z: number, s: number, ry = 0, col = WOOD): void {
  g.push(x, y, z, ry);
  g.box(col, s, s, s, 0, s / 2, 0);
  const e = s * 0.1, o = s / 2;
  g.box(WOOD_D, s + 0.04, e, s + 0.04, 0, e / 2, 0).box(WOOD_D, s + 0.04, e, s + 0.04, 0, s - e / 2, 0);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.box(WOOD_D, e, s, e, sx * o, s / 2, sz * o);
  g.pop();
}
function barrel(g: Geo, x: number, y: number, z: number, r: number, h: number, col = WOOD): void {
  g.cyl(col, r, r * 0.84, h / 2, 8, x, y + h * 0.25, z).cyl(col, r * 0.84, r, h / 2, 8, x, y + h * 0.75, z);
  g.cyl(IRON, r * 0.97, r * 0.93, h * 0.07, 8, x, y + h * 0.16, z).cyl(IRON, r * 0.93, r * 0.97, h * 0.07, 8, x, y + h * 0.84, z);
  g.cyl(WOOD_D, r * 0.74, r * 0.74, 0.03, 8, x, y + h + 0.005, z);
}
function sack(g: Geo, x: number, y: number, z: number, r: number, col = CANVAS, ry = 0): void {
  g.push(x, y, z, ry);
  g.ball(col, r, 0, r * 0.62, 0, 1.05, 0.75, 0.85);
  g.cyl(col, r * 0.3, r * 0.14, r * 0.3, 5, 0, r * 1.25, 0).box(ROPE, r * 0.34, r * 0.07, r * 0.34, 0, r * 1.14, 0);
  g.pop();
}
/** A little fish hanging nose-down from (x, y, z). */
function hungFish(g: Geo, x: number, y: number, z: number, len: number, col: string): void {
  g.gem(col, 1, x, y - len * 0.5, z, len * 0.19, len * 0.5, len * 0.09);
  g.add(new THREE.ConeGeometry(1, 1, 4), col, x, y + len * 0.06, z, 0, 0, Math.PI, len * 0.2, len * 0.26, len * 0.06);
}
/** A sign hanging from an iron arm that sticks out of the +Z wall at (x, y, z); the board faces ±X. */
function bladeSign(b: B, x: number, y: number, z: number, board: string, icon: string): void {
  const g = b.g;
  g.limb(IRON, x, y, z, x, y, z + 1.15, 0.035).limb(IRON, x, y - 0.45, z, x, y - 0.03, z + 0.5, 0.025);
  for (const dz of [0.4, 0.95]) g.box(IRON, 0.03, 0.2, 0.03, x, y - 0.1, z + dz);
  g.box(TIMBER, 0.08, 0.74, 0.86, x, y - 0.56, z + 0.675).box(board, 0.1, 0.6, 0.72, x, y - 0.56, z + 0.675);
  for (const sx of [-1, 1]) b.glow.gem(icon, 0.2, x + sx * 0.06, y - 0.56, z + 0.675, 0.3, 1, 1);
}
/** Colour of a plastered or painted wall: mostly the palette, grime near the ground, the odd pale patch. */
function wash(pal: string[], low: string[], lowH = 1.0, patch: string | null = null): PanelOpt['col'] {
  return (_x, y, r, r2) => (y < lowH && r2 < 0.75 ? (r2 < 0.1 ? MOSS : pick(low, r)) : patch && r2 > 0.94 ? patch : pick(pal, r));
}

// ───────────────────────── 1. tall merchant's house ─────────────────────────

/** Narrow three-storey brick house, crow-stepped gable to the street, hoist beam at the top. */
function houseTall(): HubPiece {
  const b = new B(1000), g = b.g;
  const W = 4.6, D = 6.0, zc = -0.3, zF = zc + D / 2, zB = zc - D / 2;
  const h1 = 3.1, h2 = 2.9, h3 = 2.6, eave = h1 + h2 + h3;
  const MORTAR = '#8e4636', BR = ['#a8523c', '#9a4632', '#b65e44', '#a04c38'], BR_D = ['#7c3a2e', '#6e342a', '#844032'];
  const brick: PanelOpt['col'] = (_x, y, r, r2) => (y < 1.5 && r2 < 0.8 - y * 0.3 ? (r2 < 0.08 ? MOSS_D : pick(BR_D, r)) : r2 > 0.93 ? '#c9785a' : r2 < 0.05 ? '#7c3a2e' : pick(BR, r));
  const WF: WinOpt = { frame: WHITE, bars: 'sash', sill: STONE_L, lintel: STONE_L };
  const room = b.cut({ x0: -W / 2 + 0.3, x1: W / 2 - 0.3, z0: zc - D / 2 + 0.3, z1: zF - 0.3, zFace: zF, floor: 0.25, ceil: h1 - 0.15,
    door: { x: -1.05, w: 1.05, h: 2.2, col: '#2f5a4a' }, kind: 'home', wall: '#e6d6b8', seed: 11 });

  g.box(STONE_D, W + 0.24, 0.5, D + 0.24, 0, 0.25, zc).box(MORTAR, W, eave, D, 0, eave / 2, zc);
  sides(b, 0, zc, W, D, (s, fw, zf) => {
    panel(g, 0, 0.5, zf + 0.03, fw, eave - 0.5, { rh: 0.42, cw: 0.82, col: brick });
    if (s === 1 || s === 3) {
      win(b, -1.1, h1 + 1.5, zf, 0.9, 1.5, WF);
      win(b, 1.2, h1 + h2 + 1.3, zf, 0.9, 1.3, WF);
      win(b, 1.1, 1.95, zf, 0.9, 1.2, { ...WF, lit: false });
    } else if (s === 2) {
      win(b, -1.05, h1 + 1.5, zf, 1.0, 1.5, WF);
      win(b, 1.05, h1 + h2 + 1.3, zf, 1.0, 1.3, WF);
      door(b, 1.0, zf, 0.95, 2.0, '#4a3a2c', { frame: WHITE, step: 0.2 });
    }
  });
  for (const y of [h1, h1 + h2]) g.box(STONE_L, W + 0.14, 0.2, D + 0.14, 0, y, zc);

  // crow-stepped gables, front and back, capped in pale stone
  const NS = 5, SH = 0.7, SI = 0.47, GW = W + 0.3, GT = 0.5;
  const stepW = (k: number): number => GW - 2 * k * SI;
  for (const [zz, ry] of [[zF, 0], [zB, Math.PI]]) {
    b.push(0, 0, zz, ry);
    for (let k = 0; k < NS; k++) {
      g.box(MORTAR, stepW(k), SH, GT, 0, eave + (k + 0.5) * SH, -GT / 2);
      const top = eave + (k + 1) * SH + 0.06;
      if (k < NS - 1) for (const sx of [-1, 1]) g.box(STONE_L, SI + 0.14, 0.14, GT + 0.14, sx * (stepW(k) / 2 - SI / 2 + 0.02), top, -GT / 2);
      else g.box(STONE_L, stepW(k) + 0.16, 0.14, GT + 0.14, 0, top, -GT / 2);
    }
    panel(g, 0, eave, 0.03, GW, NS * SH, { rh: 0.35, cw: 0.82, col: brick, wAt: (y) => stepW(Math.min(NS - 1, Math.max(0, Math.floor((y - eave) / SH)))) });
    b.pop();
  }
  g.push(0, eave, zc, Math.PI / 2);
  gable(g, D - 2 * GT + 0.2, W, 3.0, 0.14, 0, SLATE_PLUM, { wall: MORTAR });
  g.pop();

  // street front
  door(b, -1.05, zF, 1.05, 2.2, '#2f5a4a', { frame: WHITE, step: 0.25, fan: true, lamp: -1 });
  win(b, 1.05, 1.95, zF, 1.15, 1.5, { ...WF, bars: 'grid', lit: true });
  for (const sx of [-1, 1]) {
    win(b, sx * 1.05, h1 + 1.5, zF, 1.0, 1.7, { ...WF, box: sx < 0, lit: sx < 0 });
    win(b, sx * 1.05, h1 + h2 + 1.3, zF, 1.0, 1.4, { ...WF, lit: sx > 0 });
  }
  for (const y of [h1 - 0.55, h1 + h2 - 0.55]) for (const x of [-2.0, 0, 2.0]) g.box(IRON, 0.1, 0.5, 0.06, x, y, zF + 0.05); // wall anchors
  // loft door, hoist beam, block and rope
  const by = eave + 2.4;
  g.box(WHITE, 1.1, 1.5, 0.12, 0, eave + 0.95, zF + 0.01).box('#2f5a4a', 0.9, 1.3, 0.1, 0, eave + 0.95, zF + 0.05).quad(IRON, 0.8, 0.08, 0, eave + 1.3, zF + 0.11).quad(IRON, 0.8, 0.08, 0, eave + 0.6, zF + 0.11);
  g.box(TIMBER, 0.24, 0.26, 1.8, 0, by, zF + 0.6).limb(TIMBER, 0, by - 0.75, zF, 0, by - 0.12, zF + 0.95, 0.08, 0.08, 4);
  g.box(IRON, 0.2, 0.32, 0.18, 0, by - 0.3, zF + 1.3).limb(ROPE, 0, by - 0.4, zF + 1.3, 0, 6.5, zF + 1.3, 0.04).gem(IRON, 0.14, 0, 6.38, zF + 1.3, 0.8, 1.3, 0.8);
  star(b.glow, GOLD, 0, eave + 4 * SH + 0.36, zF + 0.08, 0.27, 0.3);
  bladeSign(b, 0.02, h1 + 0.5, zF, '#2f5a4a', GOLD);
  g.limb('#4a8a78', 2.14, eave - 0.1, zF + 0.12, 2.14, 0.3, zF + 0.12, 0.07);
  chimney(g, -1.55, eave + 0.7, zc - 0.9, 3.0, 0.75, '#9a4632');
  barrel(g, 1.75, 0, zF + 0.45, 0.32, 0.8);
  crate(g, 0.95, 0, zF + 0.42, 0.6, 0.2, WOOD_L);

  const p = makePiece(5, 7, b);
  p.solids.push({ x: 0, z: zc, w: W + 0.3, d: D + 0.2, rot: 0, y0: 0, y1: eave + 3.6 });
  p.solids.push({ x: 0.95, z: zF + 0.42, w: 0.65, d: 0.65, rot: 0.2, y0: 0, y1: 0.6 });
  p.circles.push({ x: 1.75, z: zF + 0.45, r: 0.34, y0: 0, y1: 0.8 });
  p.platforms.push({ x: -1.05, z: zF + 0.3, w: 1.75, d: 0.7, rot: 0, top: 0.25 });
  addSmoke(p, -1.55, eave + 4.0, zc - 0.9);
  return enterable(p, room);
}

// ───────────────────────── 2. long weatherboard house ─────────────────────────

/** Long, low two-storey house in faded sea-green weatherboard under a hipped slate roof, with a lean-to porch. */
function houseWide(): HubPiece {
  const b = new B(2000), g = b.g;
  const W = 10.2, D = 5.0, zc = -0.7, zF = zc + D / 2, pl = 0.45, eave = 5.0;
  const GR = ['#7fb0a0', '#76a898', '#8ab8a6', '#7aaa9e'], GR_D = ['#5f8f84', '#6a988a'];
  const board: PanelOpt['col'] = (_x, y, r, r2) => (y < 1.3 && r2 < 0.6 ? pick(GR_D, r) : r2 > 0.93 ? '#a9cbbb' : r2 < 0.05 ? '#9aa090' : pick(GR, r));
  const SHUT = '#2f5f5a';
  const WF: WinOpt = { frame: WHITE, bars: 'sash', sill: WHITE };
  const room = b.cut({ x0: -W / 2 + 0.3, x1: W / 2 - 0.3, z0: zc - D / 2 + 0.3, z1: zF - 0.3, zFace: zF, floor: 0.3, ceil: 2.95,
    door: { x: -1.35, w: 1.0, h: 2.05, col: '#9a3a34' }, kind: 'home', wall: '#efe6cf', seed: 21 });

  g.box(STONE_D, W + 0.2, pl, D + 0.2, 0, pl / 2, zc).box('#5f8f84', W, eave, D, 0, eave / 2, zc);
  sides(b, 0, zc, W, D, (s, fw, zf) => {
    panel(g, 0, pl, zf + 0.03, fw, eave - pl, { rh: 0.31, cw: 2.6, jit: 0.5, col: board, strip: (c) => dk(c, 0.68) });
    if (s === 1 || s === 3) {
      win(b, -1.1, 3.95, zf, 0.9, 1.25, WF);
      win(b, 1.1, 3.95, zf, 0.9, 1.25, WF);
      win(b, s === 1 ? 0.9 : -0.9, 1.95, zf, 0.95, 1.35, WF);
    } else if (s === 2) {
      for (const x of [-3.6, 0, 3.6]) win(b, x, 3.95, zf, 0.95, 1.25, WF);
      win(b, -2.4, 1.95, zf, 1.0, 1.35, WF);
      door(b, 2.2, zf, 0.95, 2.0, '#8a4a3a', { frame: WHITE, step: 0.3 });
    }
  });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.box(WHITE, 0.26, eave - pl, 0.26, sx * W / 2, (eave + pl) / 2, zc + sz * D / 2);
  g.box(WHITE, W + 0.14, 0.24, D + 0.14, 0, eave - 0.12, zc).box(WHITE, W + 0.18, 0.12, D + 0.18, 0, pl + 0.06, zc);

  g.push(0, eave, zc);
  hip(g, W, D, 2.3, 0.5, SLATE);
  g.pop();
  chimney(g, -2.3, eave + 1.5, zc, 2.3, 0.85, '#a8685a');
  chimney(g, 2.3, eave + 1.5, zc, 2.0, 0.85, '#a8685a', 1);

  // street front
  const px = -1.35, pw = 3.6, pd = 1.5;
  for (const x of [-4.0, -1.35, 1.35, 4.0]) win(b, x, 4.0, zF, 0.95, 1.2, { ...WF, shutter: SHUT });
  win(b, -4.1, 1.95, zF, 1.0, 1.35, WF);
  win(b, 1.65, 1.95, zF, 1.0, 1.35, { ...WF, box: true });
  win(b, 3.85, 1.95, zF, 1.0, 1.35, WF);
  door(b, px, zF, 1.0, 2.05, '#9a3a34', { frame: WHITE, step: 0.3, noStep: true, lamp: 1, lampY: 1.6 });
  // lean-to porch: plank deck, two posts, slate roof
  g.box(WOOD, pw, 0.3, pd, px, 0.15, zF + pd / 2).box(WOOD_D, pw + 0.06, 0.1, 0.08, px, 0.24, zF + pd + 0.02);
  g.box(STONE, 1.5, 0.15, 0.45, px, 0.075, zF + pd + 0.22);
  for (const sx of [-1, 1]) {
    const x = px + sx * (pw / 2 - 0.12);
    g.box(WHITE, 0.18, 2.3, 0.18, x, 1.45, zF + pd - 0.12);
    g.box(WHITE, 0.08, 0.09, pd - 0.2, x, 1.2, zF + pd / 2 - 0.1);
    for (const dz of [0.35, 0.8]) g.box(WHITE, 0.07, 0.9, 0.07, x, 0.75, zF + dz);
  }
  g.box(WHITE, pw, 0.18, 0.18, px, 2.62, zF + pd - 0.12);
  const pa = Math.atan2(0.5, pd + 0.3), pL = Math.hypot(0.5, pd + 0.3);
  g.push(px, 3.14, zF, 0, pa);
  slope(g, pw + 0.4, pw + 0.4, pL, SLATE);
  g.box(WHITE, pw + 0.36, 0.1, pL, 0, -0.06, pL / 2);
  g.pop();
  // rain barrel under a drainpipe, a pot of flowers and a crate on the porch
  g.limb('#3f5f5a', 4.78, eave - 0.25, zF + 0.14, 4.78, 1.15, zF + 0.3, 0.07);
  barrel(g, 4.6, 0, zF + 0.5, 0.38, 1.0, WOOD_D);
  g.cyl(TERRA, 0.24, 0.17, 0.34, 6, px - 1.25, 0.47, zF + 0.95);
  flowers(g, px - 1.25, 0.66, zF + 0.95, 0.5);
  g.box(WOOD_L, 1.1, 0.08, 0.4, px + 1.15, 0.78, zF + 0.4).box(WOOD_D, 0.08, 0.46, 0.36, px + 0.68, 0.53, zF + 0.4).box(WOOD_D, 0.08, 0.46, 0.36, px + 1.62, 0.53, zF + 0.4);

  const p = makePiece(11, 7, b);
  p.solids.push({ x: 0, z: zc, w: W + 0.2, d: D + 0.2, rot: 0, y0: 0, y1: eave + 2.4 });
  p.solids.push({ x: px + 1.15, z: zF + 0.4, w: 1.2, d: 0.5, rot: 0, y0: 0.3, y1: 0.85 });
  for (const sx of [-1, 1]) p.circles.push({ x: px + sx * (pw / 2 - 0.12), z: zF + pd - 0.12, r: 0.14, y0: 0, y1: 2.9 });
  p.circles.push({ x: 4.6, z: zF + 0.5, r: 0.4, y0: 0, y1: 1.05 });
  p.platforms.push({ x: px, z: zF + pd / 2, w: pw, d: pd, rot: 0, top: 0.3 });
  p.platforms.push({ x: px, z: zF + pd + 0.22, w: 1.5, d: 0.45, rot: 0, top: 0.15 });
  p.spots.push({ id: 'seat:1', x: px + 1.15, y: 0.82, z: zF + 0.45, facing: Math.PI });
  addSmoke(p, -2.3, eave + 4.1, zc);
  return enterable(p, room);
}

// ───────────────────────── 3. fieldstone fisherman's cottage ─────────────────────────

/** Squat fieldstone cottage under a thick, mossy thatch, with lobster pots and a net rack by the door. */
function houseStone(): HubPiece {
  const b = new B(3000), g = b.g;
  const W = 5.6, D = 4.4, cx = -0.2, zc = -0.7, zF = zc + D / 2, wall = 2.6, rise = 2.7;
  const MORTAR = '#cdc4ac', ST = ['#8c8a80', '#9a9484', '#7c7a74', '#a69c88', '#8a8070', '#96907c'];
  const stone: PanelOpt['col'] = (_x, y, r, r2) => (y < 0.9 && r2 < 0.45 ? (r2 < 0.2 ? MOSS : MOSS_D) : y < 0.9 ? dk(pick(ST, r), 0.85) : r2 > 0.9 ? '#b8ac94' : pick(ST, r));
  const field: PanelOpt = { rh: 0.48, cw: 0.72, jit: 0.8, rjit: 0.5, gap: 0.09, col: stone };
  const room = b.cut({ x0: cx - W / 2 + 0.35, x1: cx + W / 2 - 0.35, z0: zc - D / 2 + 0.35, z1: zF - 0.35, zFace: zF + 0.02, floor: 0.14, ceil: wall - 0.12,
    door: { x: cx + 0.45, w: 1.0, h: 1.8, col: '#9a3a30' }, kind: 'home', wall: '#d8ccb0', floorCol: '#8a7a68', seed: 31 });

  g.box(MORTAR, W, wall, D, cx, wall / 2, zc);
  sides(b, cx, zc, W, D, (s, fw, zf) => {
    panel(g, 0, 0, zf + 0.04, fw, wall, field);
    if (s === 1 || s === 3) panel(g, 0, wall, zf + 0.04, fw, rise - 0.3, { ...field, wAt: (y) => fw * (1 - (y - wall) / rise) - 0.5 });
    if (s === 3) win(b, 0, wall + 0.75, zf, 0.6, 0.6, { frame: TIMBER, sill: null, lit: true });
    if (s === 2) win(b, -1.2, 1.45, zf, 0.8, 0.8, { frame: TIMBER, sill: STONE_D });
  });
  // big corner stones
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (let k = 0; k < 3; k++) g.box(k % 2 ? '#a69c88' : '#8c8a80', 0.5, 0.5, 0.5, cx + sx * (W / 2 - 0.2), 0.25 + k * 0.8, zc + sz * (D / 2 - 0.2));

  // thatch: steep, thick, rolled at the ridge and pinned with hazel spars
  g.push(cx, wall, zc);
  gable(g, W, D, rise, 0.36, 0.4, THATCH, { wall: MORTAR, under: '#8a6f38' });
  const ta = Math.atan2(rise, D / 2), tL = (D / 2 + 0.36) / Math.cos(ta);
  for (const s of [0, 1]) { // thick eave and verge edges
    g.push(0, rise, 0, s ? Math.PI : 0, ta);
    g.box('#9a7c3c', W + 0.8, 0.3, 0.3, 0, -0.02, tL - 0.12);
    for (const e of [-1, 1]) g.box('#a8873e', 0.3, 0.3, tL, e * (W / 2 + 0.3), 0, tL / 2);
    g.pop();
  }
  g.cyl('#b08f48', 0.34, 0.34, W + 0.9, 6, 0, rise + 0.05, 0, 0, 0, Math.PI / 2);
  for (let i = 0; i < 6; i++) for (const sz of [-1, 1]) g.box(TIMBER, 0.09, 0.07, 0.7, -2.6 + i * 1.04, rise + 0.02, sz * 0.36, sz * 0.9);
  g.pop();

  // stone stack on the east gable
  const sx0 = cx + W / 2;
  g.box((_x, y) => (y > 0.3 ? '#9a9484' : '#8a8070'), 0.75, 2.8, 1.5, sx0 + 0.3, 1.4, zc).box('#8c8a80', 0.7, 2.2, 1.1, sx0 + 0.25, 3.8, zc).box('#a69c88', 0.72, 1.6, 0.8, sx0 + 0.15, 5.5, zc);
  g.box(STONE_D, 0.9, 0.16, 1.0, sx0 + 0.15, 6.3, zc).cyl(TERRA, 0.16, 0.2, 0.36, 6, sx0 + 0.15, 6.55, zc);
  for (const [y, z] of [[0.7, 0.4], [1.9, -0.35], [3.3, 0.2], [4.4, -0.2], [5.5, 0.1]]) g.box('#b8ac94', 0.78, 0.36, 0.5, sx0 + (y > 4.9 ? 0.15 : y > 2.8 ? 0.25 : 0.32), y, zc + z);

  // street front: a low red door under a timber lintel, two small deep windows
  const dx = cx + 0.45;
  door(b, dx, zF + 0.02, 1.0, 1.8, '#9a3a30', { frame: TIMBER_D, step: 0.14, stepCol: STONE_D, lamp: 1, lampY: 1.45 });
  g.box(TIMBER, 1.7, 0.26, 0.24, dx, 2.14, zF + 0.06);
  win(b, cx - 1.65, 1.42, zF + 0.02, 0.95, 0.85, { frame: TIMBER, sill: STONE_D, shutter: '#9a3a30', lit: true });
  g.box(TIMBER, 1.4, 0.2, 0.2, cx - 1.65, 2.02, zF + 0.06);
  win(b, cx + 2.05, 1.35, zF + 0.02, 0.6, 0.65, { frame: TIMBER, sill: STONE_D, bars: 'none' });
  // fish drying under the eave
  g.limb(ROPE, cx + 1.2, 2.25, zF + 0.2, cx + 2.75, 2.25, zF + 0.2, 0.02);
  for (let i = 0; i < 4; i++) hungFish(g, cx + 1.42 + i * 0.38, 2.23, zF + 0.2, 0.42, i % 2 ? '#b8c8d8' : '#9ab0c0');
  // net rack with cork floats
  const nz = zF + 1.75;
  for (const x of [-3.0, -1.2]) g.cyl(WOOD_D, 0.06, 0.08, 1.9, 5, x, 0.95, nz);
  g.limb(WOOD_D, -3.1, 1.8, nz, -1.1, 1.8, nz, 0.045);
  g.box('#4f7a78', 1.7, 1.25, 0.05, -2.1, 1.18, nz + 0.14, 0.2);
  for (let i = 0; i < 4; i++) g.box('#3d6462', 0.05, 1.25, 0.06, -2.75 + i * 0.44, 1.18, nz + 0.15, 0.2);
  for (let i = 0; i < 3; i++) g.box('#3d6462', 1.7, 0.05, 0.06, -2.1, 0.86 + i * 0.36, nz + 0.2 - i * 0.07, 0.2);
  for (let i = 0; i < 5; i++) g.gem(i % 2 ? '#e8743a' : '#f0e0c0', 0.11, -2.82 + i * 0.36, 1.82, nz + 0.03);
  // lobster pots, a buoy, a coil of rope and an oar against the wall
  for (const [x, z, ry] of [[1.55, zF + 1.0, 0.3], [2.35, zF + 1.45, -0.5]]) {
    g.push(x, 0, z, ry);
    g.cyl(WOOD_L, 0.36, 0.36, 0.9, 6, 0, 0.3, 0, 0, 0, Math.PI / 2).box(WOOD_D, 0.96, 0.1, 0.76, 0, 0.05, 0);
    for (const hx of [-0.44, -0.15, 0.15, 0.44]) g.cyl(TIMBER, 0.39, 0.39, 0.06, 6, hx, 0.3, 0, 0, 0, Math.PI / 2);
    g.cyl('#4f7a78', 0.2, 0.2, 0.04, 6, 0.46, 0.32, 0, 0, 0, Math.PI / 2);
    g.pop();
  }
  g.ball('#d84a3a', 0.24, 0.95, 0.24, zF + 1.5).cyl('#f0e8d8', 0.25, 0.25, 0.1, 6, 0.95, 0.24, zF + 1.5).cyl(WOOD_D, 0.03, 0.03, 0.3, 4, 0.95, 0.56, zF + 1.5);
  g.add(new THREE.TorusGeometry(0.26, 0.08, 4, 8), ROPE, 1.2, 0.08, zF + 0.5, Math.PI / 2);
  g.limb(WOOD_L, 2.3, 0, zF + 0.5, 2.1, 2.3, zF + 0.12, 0.04).box(WOOD_L, 0.2, 0.6, 0.04, 2.13, 2.0, zF + 0.17, -0.16, 0, 0.09);

  const p = makePiece(7, 6.5, b);
  p.solids.push({ x: cx, z: zc, w: W + 0.1, d: D + 0.1, rot: 0, y0: 0, y1: wall + rise + 0.3 });
  p.solids.push({ x: sx0 + 0.3, z: zc, w: 0.8, d: 1.5, rot: 0, y0: 0, y1: 6.3 });
  p.solids.push({ x: -2.1, z: nz + 0.1, w: 1.9, d: 0.4, rot: 0, y0: 0.5, y1: 1.9 });
  p.solids.push({ x: 1.55, z: zF + 1.0, w: 0.95, d: 0.75, rot: 0.3, y0: 0, y1: 0.66 }, { x: 2.35, z: zF + 1.45, w: 0.95, d: 0.75, rot: -0.5, y0: 0, y1: 0.66 });
  for (const x of [-3.0, -1.2]) p.circles.push({ x, z: nz, r: 0.1, y0: 0, y1: 1.9 });
  p.circles.push({ x: 0.95, z: zF + 1.5, r: 0.25, y0: 0, y1: 0.5 });
  addSmoke(p, sx0 + 0.15, 6.9, zc);
  return enterable(p, room);
}

// ───────────────────────── 4. jettied corner house with a turret ─────────────────────────

/** Rose-plastered timber house: each floor oversails the one below on two sides, a round turret with a copper cone on the corner. */
function houseCorner(): HubPiece {
  const b = new B(4000), g = b.g;
  const x0 = -3.7, z0 = -3.7; // back-left corner, shared by all three floors
  const floors = [{ w: 6.1, y0: 0, y1: 3.0 }, { w: 6.6, y0: 3.0, y1: 5.7 }, { w: 6.9, y0: 5.7, y1: 8.2 }];
  const ROSE = ['#dea090', '#d69684', '#e4a898', '#da9c8a'], ROSE_D = ['#b87e70', '#c08878'], BODY = '#d69684';
  const plaster = wash(ROSE, ROSE_D, 3.6, '#ecc0b0');
  const ST = ['#8c8a80', '#9a9484', '#7c7a74', '#a69c88'];
  const WF: WinOpt = { frame: TIMBER_D, bars: 'grid', sill: TIMBER };
  // bays with windows on each side of the upper floors (0 = local left, 2 = local right); the turret hides one front and one east bay
  const bays = [[0, 1], [1, 2], [0, 2], [1]];
  // The ground floor's room stops short of the turret on the front-right corner.
  const room = b.cut({ x0: x0 + 0.3, x1: 1.0, z0: z0 + 0.3, z1: z0 + floors[0].w - 0.3, zFace: z0 + floors[0].w, floor: 0.2, ceil: 2.85,
    door: { x: -2.45, w: 1.05, h: 2.1, col: '#2f5f6a' }, kind: 'home', wall: '#ecd8c8', seed: 41 });

  floors.forEach((f, i) => {
    const cx = x0 + f.w / 2, cz = z0 + f.w / 2, h = f.y1 - f.y0, ym = (f.y0 + f.y1) / 2;
    g.box(BODY, f.w, h, f.w, cx, ym, cz);
    sides(b, cx, cz, f.w, f.w, (s, fw, zf) => {
      if (i === 0) {
        panel(g, 0, 0, zf + 0.03, fw, 1.1, { rh: 0.55, cw: 0.9, jit: 0.6, col: (_x, y, r, r2) => (y < 0.5 && r2 < 0.3 ? MOSS_D : pick(ST, r)) });
        panel(g, 0, 1.1, zf + 0.03, fw, 1.9, { rh: 0.95, cw: 1.3, jit: 0.4, col: plaster });
        g.box(STONE_D, fw, 0.12, 0.12, 0, 1.12, zf + 0.03);
        for (const x of [-fw / 2 + 0.13, fw / 2 - 0.13]) g.box(TIMBER, 0.26, 1.9, 0.12, x, 2.05, zf + 0.02);
        if (s === 1) win(b, 0.9, 1.95, zf, 1.0, 1.1, WF);
        if (s === 3) win(b, 0, 1.95, zf, 1.0, 1.1, { ...WF, lit: false });
        if (s === 2) { win(b, -1.5, 1.95, zf, 1.0, 1.1, WF); door(b, 1.4, zf, 0.95, 2.0, '#4a3a2c', { step: 0.15 }); }
        return;
      }
      panel(g, 0, f.y0, zf + 0.03, fw, h, { rh: 0.9, cw: 1.3, jit: 0.4, col: plaster });
      const bw = (fw - 0.26) / 3;
      for (let k = 0; k <= 3; k++) g.box(TIMBER, k % 3 ? 0.2 : 0.26, h, 0.12, -fw / 2 + 0.13 + k * bw, ym, zf + 0.02);
      for (let k = 0; k < 3; k++) {
        const bx = -fw / 2 + 0.13 + (k + 0.5) * bw;
        if (bays[s].includes(k)) {
          win(b, bx, ym + 0.15, zf + 0.02, 1.0, 1.2, { ...WF, box: s === 0 && i === 1 && k === 0, lit: (s + i + k) % 3 !== 0 });
        } else {
          const len = Math.hypot(bw, h) - 0.3, a = Math.atan2(h, bw);
          g.box(TIMBER, len, 0.16, 0.1, bx, ym, zf + 0.02, 0, 0, a).box(TIMBER, len, 0.16, 0.1, bx, ym, zf + 0.025, 0, 0, -a);
        }
      }
    });
    if (i > 0) {
      g.box(TIMBER, f.w + 0.16, 0.28, f.w + 0.16, cx, f.y0, cz);
      // joist ends under the two jettied sides
      const lo = floors[i - 1].w + x0, n = 4;
      for (let k = 0; k < n; k++) {
        const t = x0 + 0.3 + (k * (f.w - 1.6)) / (n - 1);
        g.box(TIMBER_D, 0.2, 0.22, 0.5, t, f.y0 - 0.24, lo + 0.2).box(TIMBER_D, 0.5, 0.22, 0.2, lo + 0.2, f.y0 - 0.24, t);
      }
    }
  });
  const top = floors[2], tcx = x0 + top.w / 2, tcz = z0 + top.w / 2;
  g.box(TIMBER, top.w + 0.16, 0.24, top.w + 0.16, tcx, top.y1 - 0.12, tcz);
  // curved braces under the first jetty
  const j0 = floors[0].w + x0;
  for (const t of [-3.3, -1.5, 0.3]) g.limb(TIMBER, t, 2.25, j0, t, 2.84, j0 + 0.45, 0.09, 0.09, 4).limb(TIMBER, j0, 2.25, t, j0 + 0.45, 2.84, t, 0.09, 0.09, 4);

  // main roof: wooden shingles, ridge along the street, timbered gable ends, a dormer
  g.push(tcx, top.y1, tcz);
  gable(g, top.w, top.w, 3.0, 0.45, 0.35, SHINGLE, { wall: BODY, barge: TIMBER });
  for (const sx of [-1, 1]) g.box(TIMBER, 0.1, 2.7, 0.2, sx * (top.w / 2 + 0.01), 1.35, 0).box(TIMBER, 0.1, 0.18, 3.6, sx * (top.w / 2 + 0.01), 1.35, 0).box(TIMBER, 0.1, 0.18, 6.6, sx * (top.w / 2 + 0.01), 0.1, 0);
  g.pop();
  b.push(-1.9, top.y1, 0);
  g.box(BODY, 1.25, 1.4, 1.7, 0, 1.25, 1.9).box(TIMBER, 1.37, 0.14, 0.1, 0, 0.62, 2.76);
  for (const sx of [-1, 1]) g.box(TIMBER, 0.14, 1.3, 0.14, sx * 0.62, 1.25, 2.72);
  g.add(prismX(2.0, 1.6, 0.65), SHINGLE.lip, 0, 1.95, 1.85, 0, Math.PI / 2);
  win(b, 0, 1.3, 2.76, 0.7, 0.8, { frame: TIMBER_D, sill: null, lit: true });
  b.pop();
  chimney(g, -2.5, top.y1 + 0.9, -2.3, 2.6, 0.85, '#a8685a');

  // the corner turret: eight-sided, banded in timber, under a copper-green cone
  const tx = 2.5, tz = 2.5, tr = 1.3, tTop = 9.4, a8 = Math.PI / 8;
  g.cyl((x, _y, z) => pick(ST, (Math.abs(Math.sin(x * 12.9 + z * 78.2)) * 43.7) % 1), tr + 0.07, tr + 0.07, 1.1, 8, tx, 0.55, tz, 0, a8);
  g.add(new THREE.CylinderGeometry(tr, tr, tTop - 1.1, 8, 5), (x, y, z) => (y < -2.6 ? pick(ROSE_D, 0.5 + 0.49 * Math.sin(x * 9.1 + z * 5.3)) : pick(ROSE, (Math.abs(Math.sin(x * 12.9 + y * 4.1 + z * 78.2)) * 43.7) % 1)), tx, (tTop + 1.1) / 2, tz, 0, a8);
  for (const y of [1.12, 3.0, 5.7, 8.2]) g.cyl(y < 2 ? STONE_D : TIMBER, tr + 0.08, tr + 0.08, y < 2 ? 0.14 : 0.26, 8, tx, y, tz, 0, a8);
  g.cyl(TIMBER, tr + 0.2, tr + 0.06, 0.26, 8, tx, tTop - 0.1, tz, 0, a8);
  const apo = tr * Math.cos(a8);
  for (const [th, ys] of [[0, [4.4, 7.0]], [Math.PI / 4, [1.95, 4.4, 7.0]], [Math.PI / 2, [4.4, 7.0]]] as [number, number[]][]) {
    b.push(tx, 0, tz, th);
    for (const y of ys) win(b, 0, y, apo, 0.5, 1.0, { frame: TIMBER_D, bars: 'cross', sill: TIMBER, lit: y !== 4.4 || th !== 0 });
    b.pop();
  }
  const CH = 3.1;
  g.add(new THREE.ConeGeometry(tr + 0.42, CH, 8, 4), (_x, y) => (y < -CH / 2 + 0.01 ? COPPER.lip : COPPER.pal[Math.floor((y + CH / 2) / (CH / 4) + 0.3) % 2 ? 0 : 2]), tx, tTop + CH / 2, tz, 0, a8);
  g.cyl(COPPER.lip, tr + 0.44, tr + 0.44, 0.12, 8, tx, tTop + 0.04, tz, 0, a8);
  g.cyl(BRASS, 0.04, 0.05, 0.9, 5, tx, tTop + CH + 0.35, tz).gem(BRASS, 0.14, tx, tTop + CH + 0.05, tz);
  g.box('#c84a3a', 0.55, 0.26, 0.03, tx + 0.31, tTop + CH + 0.6, tz);
  star(b.glow, GOLD, tx, tTop + CH + 0.95, tz, 0.24, 0.5);

  // street front: door and a wide shop window, a chart-maker's sign
  const zf0 = z0 + floors[0].w;
  door(b, -2.45, zf0, 1.05, 2.1, '#2f5f6a', { frame: TIMBER_D, step: 0.2, lamp: -1 });
  win(b, -0.35, 1.95, zf0, 1.9, 1.25, { ...WF, lit: true, box: true });
  bladeSign(b, -1.45, 4.35, z0 + floors[1].w, '#2f5f6a', GOLD);
  g.limb('#4a8a78', x0 + 0.14, 8.0, z0 + top.w + 0.1, x0 + 0.14, 3.1, z0 + top.w + 0.1, 0.07).limb('#4a8a78', x0 + 0.14, 3.1, z0 + top.w + 0.1, x0 + 0.14, 0.2, zf0 + 0.12, 0.07);
  barrel(g, -3.3, 0, zf0 + 0.5, 0.32, 0.8);

  const p = makePiece(8, 8, b);
  p.solids.push({ x: x0 + 3.05, z: z0 + 3.05, w: 6.2, d: 6.2, rot: 0, y0: 0, y1: 3.0 });
  p.solids.push({ x: tcx, z: tcz, w: top.w + 0.1, d: top.w + 0.1, rot: 0, y0: 3.0, y1: 11.3 });
  p.circles.push({ x: tx, z: tz, r: tr + 0.1, y0: 0, y1: 12.6 }, { x: -3.3, z: zf0 + 0.5, r: 0.34, y0: 0, y1: 0.8 });
  p.platforms.push({ x: -2.45, z: zf0 + 0.3, w: 1.75, d: 0.7, rot: 0, top: 0.2 });
  addSmoke(p, -2.5, top.y1 + 3.9, -2.3);
  // The room's own walls stand in for the ground floor's collider; close off the rest of it.
  p.solids.push({ x: 1.65, z: -0.65, w: 1.3, d: 6.2, rot: 0, y0: 0, y1: 3.0 });
  return enterable(p, room);
}

// ───────────────────────── 5. harbour warehouse ─────────────────────────

/** Big tarred-timber warehouse on a brick plinth: double loading doors under a hoist gable, goods stacked outside. */
function warehouse(): HubPiece {
  const b = new B(5000), g = b.g;
  const W = 13, D = 7.4, zc = -0.6, zF = zc + D / 2, pl = 1.2, mid = 4.5, eave = 7.6, rise = 3.0;
  const TAR = ['#3a3230', '#2e2826', '#443a34', '#352c2a'], BODY = '#2e2826';
  const BR = ['#8a4636', '#7c3e30', '#96503e'];
  const tar: PanelOpt['col'] = (_x, y, r, r2) => (r2 > 0.94 ? '#5a4c40' : y < 3 && r2 < 0.12 ? '#28302a' : pick(TAR, r));
  const DOOR = ['#3f7a72', '#38706a', '#478279'], CREAM = '#d8ccb0';
  const WF: WinOpt = { frame: CREAM, bars: 'cross', sill: TIMBER };
  const room = b.cut({ x0: -W / 2 + 0.35, x1: W / 2 - 0.35, z0: zc - D / 2 + 0.35, z1: zF - 0.35, zFace: zF + 0.02, floor: 0.25, ceil: mid - 0.15,
    door: { x: 0, w: 3.6, h: 3.9, col: '#38706a', double: true }, kind: 'store', wall: '#8a7458', floorCol: '#7a6a58', seed: 51 });

  g.box(BODY, W, eave, D, 0, eave / 2, zc);
  sides(b, 0, zc, W, D, (s, fw, zf) => {
    panel(g, 0, 0, zf + 0.06, fw + 0.12, pl, { rh: 0.4, cw: 0.9, col: (_x, y, r, r2) => (y < 0.4 && r2 < 0.35 ? MOSS_D : pick(BR, r)) });
    panel(g, 0, pl, zf + 0.03, fw, mid - pl, { rh: 10, cw: 0.5, bond: 1, col: tar });
    panel(g, 0, mid, zf + 0.03, fw, eave - mid, { rh: 10, cw: 0.5, bond: 0.5, col: tar });
    if (s === 1 || s === 3) {
      for (const x of [-1.8, 1.8]) win(b, x, 6.2, zf, 0.8, 0.8, WF);
      win(b, 0, 2.9, zf, 1.0, 1.0, { ...WF, lit: false });
    } else if (s === 2) {
      for (const x of [-4.4, 0, 4.4]) win(b, x, 6.2, zf, 0.8, 0.8, WF);
      door(b, -3.0, zf, 1.0, 2.0, DOOR[0], { frame: TIMBER, step: 0.15 });
    }
  });
  g.box(BR[1], W + 0.12, pl, D + 0.12, 0, pl / 2, zc).box(STONE_D, W + 0.2, 0.14, D + 0.2, 0, pl + 0.04, zc);
  g.box(TIMBER, W + 0.14, 0.22, D + 0.14, 0, mid, zc).box(TIMBER, W + 0.14, 0.24, D + 0.14, 0, eave - 0.12, zc);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.box(TIMBER, 0.3, eave - pl, 0.3, sx * W / 2, (eave + pl) / 2, zc + sz * D / 2);

  // roof: old pantiles, tarred gable ends, a louvred vent with a fish weathervane
  g.push(0, eave, zc);
  gable(g, W, D, rise, 0.5, 0.4, PANTILE_OLD, { wall: BODY, barge: TIMBER });
  for (const sx of [-1, 1]) g.box(TIMBER, 0.1, rise - 0.3, 0.24, sx * (W / 2 + 0.01), (rise - 0.3) / 2, 0);
  g.pop();
  for (const [ry, lit] of [[Math.PI / 2, true], [-Math.PI / 2, false]] as [number, boolean][]) { b.push(0, 0, zc, ry); win(b, 0, eave + 1.0, W / 2, 0.9, 0.9, { round: true, frame: CREAM, lit }); b.pop(); }
  const vx = -3.6, vy = eave + rise;
  g.box((_x, y) => (Math.floor((y + 2) / 0.2) % 2 ? '#443a34' : '#2e2826'), 1.3, 1.0, 1.3, vx, vy + 0.3, zc);
  g.push(vx, vy + 0.8, zc);
  hip(g, 1.3, 1.3, 0.8, 0.25, PANTILE_OLD);
  g.pop();
  g.cyl(IRON, 0.03, 0.03, 0.9, 4, vx, vy + 2.0, zc).gem(BRASS, 1, vx, vy + 2.3, zc, 0.36, 0.12, 0.04).add(new THREE.ConeGeometry(1, 1, 4), BRASS, vx - 0.42, vy + 2.3, zc, 0, 0, -Math.PI / 2, 0.14, 0.2, 0.03);

  // hoist gable over the doors
  const GW = 4.4, gr = 2.3, gd = 3.7;
  g.box(BODY, GW, 0.5, 0.5, 0, eave + 0.2, zF - 0.25);
  g.push(0, eave, zF - gd / 2 + 0.02, Math.PI / 2);
  gable(g, gd, GW, gr, 0.35, 0.35, PANTILE_OLD, { wall: BODY, barge: TIMBER });
  g.pop();
  panel(g, 0, eave - 0.1, zF + 0.05, GW, gr, { rh: 0.38, cw: 0.5, bond: 1, col: tar, wAt: (y) => GW * (1 - (y - eave + 0.1) / gr) - 0.3 });
  const hy = eave + 1.45;
  g.box(TIMBER, 0.28, 0.3, 2.3, 0, hy, zF + 0.85).limb(TIMBER, 0, hy - 0.9, zF + 0.05, 0, hy - 0.14, zF + 1.2, 0.09, 0.09, 4);
  g.box(PANTILE_OLD.lip, 0.9, 0.1, 1.5, 0, hy + 0.34, zF + 1.2, 0, 0, 0.5).box(PANTILE_OLD.pal[0], 0.9, 0.1, 1.5, 0, hy + 0.34, zF + 1.2, 0, 0, -0.5);
  g.box(IRON, 0.26, 0.4, 0.2, 0, hy - 0.38, zF + 1.75).limb(ROPE, 0, hy - 0.5, zF + 1.75, 0, 5.75, zF + 1.75, 0.045);
  g.gem(IRON, 0.15, 0, 5.68, zF + 1.75, 0.8, 1.2, 0.8);
  // a crate in a rope sling, hauled half-way up
  crate(g, 0, 4.75, zF + 1.75, 0.8, 0.5, WOOD_L);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.limb(ROPE, sx * 0.3, 5.5, zF + 1.75 + sz * 0.3, 0, 5.7, zF + 1.75, 0.025);

  // loading doors: two big leaves, strap hinges, braces; loft door above
  const dw = 3.6, dh = 3.9;
  g.box(TIMBER, dw + 0.5, dh + 0.3, 0.2, 0, (dh + 0.3) / 2, zF + 0.02).box(DOOR[1], dw, dh, 0.14, 0, dh / 2, zF + 0.08);
  panel(g, 0, 0.05, zF + 0.16, dw, dh - 0.05, { rh: 10, cw: 0.45, bond: 1, col: (_x, y, r, r2) => (r2 > 0.9 ? '#5a9088' : pick(DOOR, r)) });
  g.quad(TIMBER_D, 0.1, dh, 0, dh / 2, zF + 0.17);
  for (const sx of [-1, 1]) {
    for (const y of [0.6, 2.0, 3.4]) g.quad(IRON, 1.3, 0.14, sx * (dw / 2 - 0.65), y, zF + 0.175);
    g.quad(dk(DOOR[1], 0.7), 2.2, 0.16, sx * 0.9, 1.3, zF + 0.172, sx * 0.72).quad(dk(DOOR[1], 0.7), 2.2, 0.16, sx * 0.9, 2.7, zF + 0.172, sx * 0.72);
    g.gem(IRON, 0.12, sx * 0.25, 1.9, zF + 0.2);
    wallLamp(b, sx * (dw / 2 + 0.75), 3.0, zF + 0.04, 0.18);
  }
  g.box(TIMBER, 2.1, 2.3, 0.16, 0, mid + 0.25 + 1.15, zF + 0.02).box(DOOR[0], 1.8, 2.0, 0.12, 0, mid + 0.25 + 1.15, zF + 0.06);
  g.quad(TIMBER_D, 0.08, 2.0, 0, mid + 1.4, zF + 0.125).quad(IRON, 1.7, 0.1, 0, mid + 0.75, zF + 0.125).quad(IRON, 1.7, 0.1, 0, mid + 2.05, zF + 0.125);
  // painted bands either side of the doors: bars and diamonds, the mark of the harbour company
  for (const sx of [-1, 1]) {
    const bx = sx * 4.25;
    g.box(CREAM, 3.9, 1.0, 0.06, bx, 5.55, zF + 0.05).quad('#b8ac90', 3.9, 0.1, bx, 5.1, zF + 0.085);
    const marks = [0.5, 0.2, 0, 0.5, 0.2, 0.36];
    let x = bx - 1.6;
    marks.forEach((mw, i) => {
      if (mw === 0) { g.quad('#2f6fa8', 0.42, 0.42, x + 0.3, 5.6, zF + 0.09, Math.PI / 4); x += 0.78; }
      else { g.quad(i % 2 ? '#2f6fa8' : '#a83a34', mw, 0.6, x + mw / 2, 5.6, zF + 0.09); x += mw + 0.16; }
    });
    win(b, sx * 3.3, 6.75, zF, 0.75, 0.6, { ...WF, sill: null, lit: sx > 0 });
    win(b, sx * 5.2, 6.75, zF, 0.75, 0.6, { ...WF, sill: null, lit: false });
    win(b, sx * 4.5, 2.9, zF, 1.1, 1.0, { ...WF, bars: 'grid', lit: sx < 0 });
    g.limb('#4a4a50', sx * (W / 2 - 0.35), eave - 0.2, zF + 0.14, sx * (W / 2 - 0.35), 0.2, zF + 0.14, 0.08);
  }
  // stone loading apron
  g.box((_x, y) => (y > 0.1 ? STONE : STONE_D), 6.0, 0.25, 1.3, 0, 0.125, zF + 0.65);

  // goods on the quay: crates and barrels to the west, sacks to the east
  crate(g, -4.6, 0, zF + 0.75, 1.0, 0.1);
  crate(g, -5.65, 0, zF + 0.7, 0.85, -0.15, WOOD_L);
  crate(g, -4.75, 1.0, zF + 0.7, 0.75, 0.4, WOOD_L);
  crate(g, -3.65, 0, zF + 0.6, 0.65, 0.3);
  barrel(g, -6.0, 0, zF + 1.25 + 0.4, 0.4, 1.0);
  const sacks: [number, number, number, number, string, number][] = [
    [3.7, 0, 0.6, 0.48, CANVAS, 0.2], [4.6, 0, 0.6, 0.48, '#e0d4b4', 1.3], [5.5, 0, 0.62, 0.46, '#c8b078', 2.6], [4.15, 0, 1.25, 0.46, '#c8b078', 0.9], [5.1, 0, 1.3, 0.46, CANVAS, 2.0],
    [4.15, 0.52, 0.65, 0.44, '#e0d4b4', 2.2], [5.05, 0.52, 0.68, 0.44, CANVAS, 0.5], [4.6, 1.0, 0.7, 0.42, '#c8b078', 1.5],
  ];
  for (const [x, y, dz, r, c, ry] of sacks) sack(g, x, y, zF + dz, r, c, ry);
  barrel(g, 6.05, 0, zF + 1.2, 0.36, 0.9, WOOD_L);
  g.add(new THREE.TorusGeometry(0.3, 0.09, 4, 8), ROPE, 3.35, 0.09, zF + 1.5, Math.PI / 2);

  const p = makePiece(14, 9, b);
  p.solids.push({ x: 0, z: zc, w: W + 0.2, d: D + 0.2, rot: 0, y0: 0, y1: eave + rise + 0.3 });
  p.solids.push({ x: -4.9, z: zF + 0.72, w: 2.3, d: 1.05, rot: 0, y0: 0, y1: 1.75 }, { x: -3.65, z: zF + 0.6, w: 0.7, d: 0.7, rot: 0.3, y0: 0, y1: 0.65 });
  p.solids.push({ x: 4.6, z: zF + 0.9, w: 2.9, d: 1.5, rot: 0, y0: 0, y1: 1.3 });
  p.solids.push({ x: 0, z: zF + 1.75, w: 0.85, d: 0.85, rot: 0.5, y0: 4.7, y1: 5.6 });
  p.circles.push({ x: -6.0, z: zF + 1.65, r: 0.42, y0: 0, y1: 1.0 }, { x: 6.05, z: zF + 1.2, r: 0.38, y0: 0, y1: 0.9 });
  p.platforms.push({ x: 0, z: zF + 0.65, w: 6.0, d: 1.3, rot: 0, top: 0.25 });
  return enterable(p, room);
}

// ───────────────────────── 6. whitewashed cottage ─────────────────────────

/** Tiny whitewashed cottage with a blue door under orange pantiles, and a walled garden with a bench. */
function cottage(): HubPiece {
  const b = new B(6000), g = b.g;
  const W = 4.6, D = 3.8, zc = -1.3, zF = zc + D / 2, wall = 2.35, rise = 1.9;
  const WW = ['#f2eee2', '#ebe5d6', '#f8f5ec', '#eee9dc'], WW_D = ['#c9c6b4', '#d4d0c0', '#bfc0a8'];
  const white = wash(WW, WW_D, 0.75, '#e0d8c4');
  const BLUE = '#2f6fa8';
  const WF: WinOpt = { frame: BLUE, bars: 'cross', sill: STONE_L };
  const room = b.cut({ x0: -W / 2 + 0.28, x1: W / 2 - 0.28, z0: zc - D / 2 + 0.28, z1: zF - 0.28, zFace: zF, floor: 0.12, ceil: wall - 0.1,
    door: { x: 1.05, w: 0.95, h: 1.8, col: '#2f6fa8' }, kind: 'home', wall: '#f2eee2', seed: 61 });

  g.box('#e6e0d0', W, wall, D, 0, wall / 2, zc).box('#4a4a4e', W + 0.06, 0.32, D + 0.06, 0, 0.16, zc);
  sides(b, 0, zc, W, D, (s, fw, zf) => {
    panel(g, 0, 0.32, zf + 0.04, fw, wall - 0.32, { rh: 0.68, cw: 1.1, jit: 0.5, col: white });
    if (s === 1) { win(b, 0.2, 1.45, zf, 0.8, 0.85, WF); win(b, 0, wall + 0.75, zf, 0.6, 0.6, { round: true, frame: BLUE, lit: true }); }
    if (s === 3) win(b, 0.5, 1.45, zf, 0.8, 0.85, { ...WF, lit: false });
    if (s === 2) win(b, 0.9, 1.45, zf, 0.9, 0.85, { ...WF, shutter: BLUE });
  });
  g.push(0, wall, zc);
  gable(g, W, D, rise, 0.3, 0.3, PANTILE, { wall: '#eee9dc', barge: WHITE });
  g.pop();
  // whitewashed chimney on the west gable
  g.box('#eee9dc', 0.75, 2.5, 0.8, -W / 2 + 0.3, wall + 1.45, zc).box('#d4d0c0', 0.9, 0.16, 0.95, -W / 2 + 0.3, wall + 2.7, zc).cyl(TERRA, 0.16, 0.2, 0.4, 6, -W / 2 + 0.3, wall + 2.95, zc);

  // front: blue door, a shuttered window with flowers, a bench under it
  const dx = 1.05, bx = -0.95;
  door(b, dx, zF, 0.95, 1.8, BLUE, { frame: WHITE, step: 0.12, stepCol: STONE_D });
  win(b, bx, 1.5, zF, 1.05, 0.95, { ...WF, shutter: BLUE, box: true, lit: true });
  g.box(WOOD_L, 1.5, 0.09, 0.45, bx, 0.48, zF + 0.4).box(WOOD_L, 1.5, 0.3, 0.07, bx, 0.8, zF + 0.14);
  for (const sx of [-1, 1]) g.box(WOOD_D, 0.1, 0.46, 0.4, bx + sx * 0.62, 0.23, zF + 0.4);

  // walled garden: low whitewashed wall with a stone cap, a gap in front of the door
  const gx = 2.75, gz = 3.2, wt = 0.3, wh = 0.8, gap0 = dx - 0.65, gap1 = dx + 0.65;
  const walls: [number, number, number, number][] = [
    [-gx + wt / 2, (zF + gz) / 2, wt, gz - zF], [gx - wt / 2, (zF + gz) / 2, wt, gz - zF],
    [(-gx + gap0) / 2, gz - wt / 2, gap0 + gx, wt], [(gap1 + gx) / 2, gz - wt / 2, gx - gap1, wt],
  ];
  for (const [x, z, w, d] of walls) {
    g.box((_x, y) => (y < -0.1 ? '#d4d0c0' : '#f2eee2'), w, wh, d, x, wh / 2, z).box(STONE_L, w + 0.1, 0.1, d + 0.1, x, wh + 0.05, z);
    g.box(MOSS, Math.max(0.2, w - 0.3), 0.14, Math.max(0.2, d - 0.3) + 0.04, x, 0.07, z);
  }
  for (const x of [gap0 - 0.02, gap1 + 0.02]) g.box('#f2eee2', 0.4, 1.05, 0.4, x, 0.525, gz - wt / 2).box(STONE_L, 0.5, 0.1, 0.5, x, 1.1, gz - wt / 2);
  lantern(b, gap0 - 0.02, 1.38, gz - wt / 2, 0.16);
  g.ball(STONE_L, 0.16, gap1 + 0.02, 1.26, gz - wt / 2);
  for (let i = 0; i < 4; i++) g.box(i % 2 ? STONE : STONE_D, 0.75, 0.05, 0.42, dx + (i % 2 ? 0.06 : -0.05), 0.025, zF + 0.95 + i * 0.52);
  // beds along the wall, a lavender row and a little lemon tree
  g.box('#5a4630', 2.3, 0.12, 0.5, -1.45, 0.06, gz - wt - 0.3);
  flowers(g, -1.45, 0.14, gz - wt - 0.3, 2.2);
  g.box('#5a4630', 0.5, 0.12, 1.4, -gx + wt + 0.3, 0.06, zF + 1.45);
  for (let i = 0; i < 3; i++) g.gem(LEAF_D, 0.22, -gx + wt + 0.3, 0.2, zF + 0.95 + i * 0.48, 1, 0.9, 1).gem('#8a6ac8', 0.1, -gx + wt + 0.3, 0.44, zF + 0.95 + i * 0.48, 1, 1.6, 1);
  const tx = gx - wt - 0.45, tz = zF + 0.75;
  g.cyl(TERRA, 0.3, 0.22, 0.4, 6, tx, 0.2, tz).cyl(WOOD_D, 0.05, 0.07, 0.9, 5, tx, 0.85, tz).gem(LEAF, 0.55, tx, 1.65, tz, 1, 1.05, 1).gem(LEAF_D, 0.38, tx + 0.2, 1.4, tz + 0.15);
  for (const [ox, oy, oz] of [[-0.3, 1.55, 0.35], [0.25, 1.85, 0.3], [0.1, 1.35, 0.42]]) g.gem('#f0d040', 0.09, tx + ox, oy, tz + oz);

  const p = makePiece(5.5, 6.5, b);
  p.solids.push({ x: 0, z: zc, w: W + 0.1, d: D + 0.1, rot: 0, y0: 0, y1: wall + rise + 0.2 });
  for (const [x, z, w, d] of walls) p.solids.push({ x, z, w, d, rot: 0, y0: 0, y1: 0.9 });
  p.solids.push({ x: bx, z: zF + 0.35, w: 1.5, d: 0.55, rot: 0, y0: 0, y1: 0.5 });
  p.circles.push({ x: tx, z: tz, r: 0.3, y0: 0, y1: 2.0 });
  p.spots.push({ id: 'seat:1', x: bx, y: 0.52, z: zF + 0.45, facing: Math.PI });
  // Through the gap in the garden wall: waypoints for townsfolk on their way to the bench.
  p.spots.push({ id: 'way:gate-out', x: dx, y: 0, z: gz + 0.9, facing: 0 }, { id: 'way:gate-in', x: dx, y: 0, z: gz - 0.8, facing: 0 });
  addSmoke(p, -W / 2 + 0.3, wall + 3.3, zc);
  return enterable(p, room);
}

// ───────────────────────── 7. seafarers' chapel ─────────────────────────

/** The Star-and-Wave chapel: a pale stone nave and bell tower, round windows, a ship's bell under a copper spire. */
function chapel(): HubPiece {
  const b = new B(7000), g = b.g;
  const NW = 5.0, ND = 5.4, nzc = -1.9, nh = 4.0, nr = 2.6;
  const T = 3.2, tz = 2.2, tF = tz + T / 2, tTop = 7.8, bel = 2.3;
  const PALE = ['#e4dcc8', '#d8d0ba', '#ece6d4', '#dcd4c0'], PALE_D = ['#b8b29c', '#c4bca6', '#a8a890'], BODY = '#d8d0ba';
  const ashlar: PanelOpt = { rh: 0.5, cw: 1.0, jit: 0.3, col: wash(PALE, PALE_D, 1.1, '#f4efe0') };
  const BLUE = '#2f6fa8', TEAL = '#2f6f78', BRONZE = '#c89a40';
  // Inside: through the arch at the foot of the tower, a stone porch, then the nave's door.
  const room = b.cut({ x0: -NW / 2 + 0.3, x1: NW / 2 - 0.3, z0: nzc - ND / 2 + 0.3, z1: nzc + ND / 2 - 0.3, zFace: nzc + ND / 2, floor: 0.3, ceil: nh - 0.15,
    door: { x: 0, w: 1.3, h: 2.2, col: TEAL }, kind: 'chapel', wall: '#ece6d4', floorCol: '#a89c88', seed: 71 });
  const PI = T / 2 - 0.35, P0 = nzc + ND / 2, P1 = tF - 0.35;
  for (const k of [b.g, b.lit, b.off, b.glow]) k.holes.push(
    { x0: -PI, x1: PI, y0: 0.28, y1: 3.0, z0: P0, z1: P1 },
    { x0: -0.65, x1: 0.65, y0: 0.28, y1: 2.62, z0: P1 - 0.05, z1: tF + 0.4 },
  );

  // nave
  g.box(BODY, NW, nh, ND, 0, nh / 2, nzc).box(STONE_D, NW + 0.24, 0.5, ND + 0.24, 0, 0.25, nzc);
  sides(b, 0, nzc, NW, ND, (s, fw, zf) => {
    panel(g, 0, 0.5, zf + 0.03, fw, nh - 0.5, ashlar);
    if (s === 1 || s === 3) {
      for (const x of [-1.35, 1.35]) win(b, x, 2.55, zf, 1.1, 1.1, { round: true, frame: STONE_L, bars: 'cross', lit: true });
      g.box(STONE_L, 0.55, 2.7, 0.5, 0, 1.35, zf + 0.22).box(STONE_L, 0.55, 0.6, 0.12, 0, 2.86, zf + 0.26, 0.75);
    } else if (s === 2) {
      win(b, 0, 3.3, zf, 1.6, 1.6, { round: true, frame: STONE_L, bars: 'star', lit: true });
      panel(g, 0, nh, zf + 0.03, fw, nr - 0.4, { ...ashlar, wAt: (y) => fw * (1 - (y - nh) / nr) - 0.6 });
    }
  });
  g.push(0, nh, nzc, Math.PI / 2);
  gable(g, ND, NW, nr, 0.35, 0.3, SLATE_BLUE, { wall: BODY, barge: STONE_L });
  g.pop();
  star(b.glow, GOLD, 0, nh + nr + 0.55, nzc - ND / 2 - 0.3, 0.3, 0.4);
  g.cyl(STONE_L, 0.06, 0.08, 0.5, 5, 0, nh + nr + 0.2, nzc - ND / 2 - 0.3);

  // tower
  g.box(BODY, T, tTop, T, 0, tTop / 2, tz).box(STONE_D, T + 0.3, 0.6, T + 0.3, 0, 0.3, tz);
  sides(b, 0, tz, T, T, (s, fw, zf) => {
    panel(g, 0, 0.6, zf + 0.03, fw, tTop - 0.6, ashlar);
    if (s === 2) return;
    // wave band: a blue zigzag between two pale courses
    g.box(STONE_L, fw + 0.1, 0.12, 0.1, 0, tTop - 1.8, zf + 0.03).box(STONE_L, fw + 0.1, 0.12, 0.1, 0, tTop - 1.0, zf + 0.03);
    for (let i = 0; i < 6; i++) g.quad(i % 2 ? BLUE : '#3f86c0', 0.62, 0.16, -fw / 2 + 0.3 + i * ((fw - 0.6) / 5), tTop - 1.4, zf + 0.07, i % 2 ? 0.7 : -0.7);
    if (s !== 0) { win(b, 0, 5.0, zf, 0.9, 0.9, { round: true, frame: STONE_L, bars: 'cross' }); win(b, 0, 2.6, zf, 0.55, 1.2, { frame: STONE_L, arch: true, bars: 'none', sill: STONE_L, lit: false }); }
  });
  for (const y of [3.85, tTop]) g.box(STONE_L, T + 0.3, 0.24, T + 0.3, 0, y, tz);
  // corner buttresses on the street side, stepped back as they rise
  for (const sx of [-1, 1]) {
    g.box(PALE[1], 0.75, 3.9, 0.75, sx * (T / 2 - 0.05), 1.95, tF - 0.05).box(STONE_L, 0.85, 0.16, 0.85, sx * (T / 2 - 0.05), 3.96, tF - 0.05);
    g.box(PALE[3], 0.5, 1.7, 0.5, sx * (T / 2 - 0.12), 4.85, tF - 0.12).box(STONE_L, 0.6, 0.14, 0.6, sx * (T / 2 - 0.12), 5.75, tF - 0.12);
    g.box(STONE_D, 0.85, 0.6, 0.85, sx * (T / 2 - 0.05), 0.3, tF - 0.05);
    wallLamp(b, sx * 1.05, 2.3, tF + 0.02, 0.15);
  }
  // door under a star window
  door(b, 0, tF, 1.3, 2.2, TEAL, { frame: STONE_L, step: 0.3, noStep: true, arch: true });
  star(b.glow, GOLD, 0, 0.3 + 2.25, tF + 0.14, 0.2, 0.3);
  win(b, 0, 4.95, tF, 1.4, 1.4, { round: true, frame: STONE_L, bars: 'none', lit: true });
  star(b.glow, GOLD, 0, 4.95, tF + 0.1, 0.67, 0.08);
  g.box(STONE, 2.6, 0.15, 1.1, 0, 0.075, tF + 0.55).box(STONE_L, 2.0, 0.15, 0.7, 0, 0.225, tF + 0.35);

  // open belfry
  const pr = T / 2 - 0.33;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.box(PALE[sx * sz > 0 ? 0 : 1], 0.66, bel, 0.66, sx * pr, tTop + bel / 2, tz + sz * pr);
  g.box(BODY, T + 0.06, 0.4, T + 0.06, 0, tTop + bel + 0.2, tz).box(STONE_L, T + 0.34, 0.2, T + 0.34, 0, tTop + bel + 0.48, tz);
  sides(b, 0, tz, T, T, (_s, fw, zf) => {
    g.box(STONE_L, fw - 1.3, 0.45, 0.2, 0, tTop + 0.34, zf - 0.14);
    for (const sx of [-1, 1]) g.box(BODY, 0.5, 0.5, 0.3, sx * (fw / 2 - 0.72), tTop + bel - 0.12, zf - 0.17, 0, 0, Math.PI / 4);
  });
  g.box(TIMBER, T - 0.4, 0.2, 0.2, 0, tTop + bel - 0.22, tz);
  // copper spire and the star of Aurelon
  const sy = tTop + bel + 0.58, sr = 2.6;
  g.push(0, sy, tz);
  hip(g, T + 0.3, T + 0.3, sr, 0.12, COPPER);
  g.pop();
  g.cyl(BRASS, 0.05, 0.07, 1.0, 5, 0, sy + sr + 0.4, tz).gem(BRASS, 0.17, 0, sy + sr + 0.1, tz);
  for (const ry of [0, Math.PI / 2]) { b.glow.push(0, sy + sr + 1.15, tz, ry); star(b.glow, GOLD, 0, 0, 0, 0.42, 0.25); b.glow.pop(); }

  // the ship's bell swings on its own
  const bg = new Geo();
  bg.cyl(BRONZE, 0.3, 0.5, 0.7, 8, 0, -0.55, 0).cyl('#b0842e', 0.5, 0.64, 0.2, 8, 0, -1.0, 0).cyl(BRONZE, 0.16, 0.3, 0.14, 8, 0, -0.14, 0);
  bg.box(IRON, 0.1, 0.2, 0.1, 0, -0.02, 0).cyl(IRON, 0.035, 0.035, 0.5, 4, 0, -0.95, 0).ball(IRON, 0.11, 0, -1.2, 0);
  const bell = bg.mesh(MAT)!;
  bell.position.set(0, tTop + bel - 0.3, tz);
  const halo = glowSprite(HALO, 3.6);
  halo.position.set(0, tTop + 1.2, tz);

  const p = makePiece(6, 9.5, b, [bell, halo]);
  p.group.userData.tris += bg.tris;
  p.solids.push({ x: 0, z: nzc, w: NW + 0.3, d: ND + 0.3, rot: 0, y0: 0, y1: nh + nr + 0.3 });
  // The tower is hollow at the bottom: its walls, and solid above the porch.
  for (const sx of [-1, 1]) p.solids.push({ x: sx * (PI + 0.5), z: tz, w: 1.0, d: T + 0.5, rot: 0, y0: 0, y1: sy + sr });
  for (const sx of [-1, 1]) p.solids.push({ x: sx * (PI + 0.65) / 2, z: tF - 0.15, w: PI - 0.65, d: 0.5, rot: 0, y0: 0, y1: sy + sr });
  p.solids.push({ x: 0, z: tz, w: T + 0.7, d: T + 0.5, rot: 0, y0: 3.0, y1: sy + sr });
  p.platforms.push({ x: 0, z: (P0 + tF) / 2, w: 2 * PI, d: tF - P0, rot: 0, top: 0.3 });
  (p.rooms ??= []).push({ x: 0, z: (P0 + P1) / 2, w: 2 * PI, d: P1 - P0, rot: 0, y0: 0.3, y1: 2.9 });
  p.platforms.push({ x: 0, z: tF + 0.55, w: 2.6, d: 1.1, rot: 0, top: 0.15 }, { x: 0, z: tF + 0.35, w: 2.0, d: 0.7, rot: 0, top: 0.3 });
  p.update = (_dt, time, night) => {
    setNight(night, time);
    bell.rotation.z = 0.14 * Math.sin(time * 1.15) * (0.6 + 0.4 * Math.sin(time * 0.21));
  };
  return enterable(p, room);
}

// ───────────────────────── 8. terrace of three ─────────────────────────

/** Three narrow houses in a row: a low ochre shop, a tall blue town house and a plum house with a steep gable. */
function houseRow(): HubPiece {
  const b = new B(8000), g = b.g;
  const zB = -3.3;
  // The two end houses can be entered: the ochre shop (A) and the plum house (C).
  const roomA = b.cut({ x0: -3.9 - 1.9 + 0.25, x1: -3.9 + 1.9 - 0.22, z0: zB + 0.3, z1: 2.3 - 0.3, zFace: 2.3, floor: 0.2, ceil: 2.85,
    door: { x: -3.9 + 1.15, w: 0.9, h: 2.05, col: '#4a8a5a' }, kind: 'home', wall: '#f0e0b8', seed: 81, hearth: false });
  const roomC = b.cut({ x0: 3.8 - 2.0 + 0.2, x1: 3.8 + 2.0 - 0.3, z0: zB + 0.3, z1: 2.4 - 0.3, zFace: 2.4, floor: 0.2, ceil: 2.85,
    door: { x: 3.8 - 1.25, w: 0.95, h: 2.05, col: '#2f6f78' }, kind: 'home', wall: '#eadfc4', seed: 82 });

  // A: ochre shop, two storeys, gable to the street, pantiles
  {
    const cx = -3.9, W = 3.8, zF = 2.3, D = zF - zB, zc = (zF + zB) / 2, eave = 5.3, rise = 2.4;
    const OC = ['#e2b458', '#d9aa4e', '#e8bc66', '#deb052'], OC_D = ['#b88e44', '#c0964a'], BODY = '#d9aa4e';
    const col = wash(OC, OC_D, 1.0, '#f0cc80');
    b.push(cx, 0, 0);
    g.box(BODY, W, eave, D, 0, eave / 2, zc).box(STONE_D, W + 0.12, 0.45, D + 0.12, 0, 0.225, zc);
    sides(b, 0, zc, W, D, (s, fw, zf) => {
      if (s === 1) return;
      panel(g, 0, 0.45, zf + 0.03, fw, eave - 0.45, { rh: 0.8, cw: 1.2, jit: 0.4, col });
      if (s === 3) { win(b, 0.6, 4.1, zf, 0.9, 1.2, { shutter: '#4a8a5a' }); win(b, -1.0, 1.9, zf, 0.9, 1.2, { lit: false }); }
      if (s === 2) { win(b, 0, 4.1, zf, 1.0, 1.2, {}); door(b, 0.8, zf, 0.9, 2.0, '#6a4a30', { frame: WHITE, step: 0.15 }); }
    });
    g.box(WHITE, W + 0.1, 0.16, 0.14, 0, 2.95, zF + 0.02);
    g.push(0, eave, zc, Math.PI / 2);
    gable(g, D, W, rise, 0.22, 0.3, PANTILE, { wall: OC[0], barge: WHITE });
    g.pop();
    door(b, 1.15, zF, 0.9, 2.05, '#4a8a5a', { frame: WHITE, step: 0.2, lamp: 0 });
    win(b, -0.75, 1.65, zF, 1.7, 1.35, { bars: 'grid', lit: true });
    // striped awning over the shop window
    for (let i = 0; i < 5; i++) g.box(i % 2 ? '#f2e8d0' : '#c84a3a', 0.42, 0.07, 1.15, -1.59 + i * 0.42, 2.62, zF + 0.5, 0.5);
    g.box('#c84a3a', 2.1, 0.2, 0.05, -0.75, 2.27, zF + 1.02);
    for (const sx of [-1, 1]) g.limb(IRON, -0.75 + sx * 1.0, 2.2, zF, -0.75 + sx * 1.0, 2.36, zF + 1.0, 0.025);
    win(b, 0, 4.15, zF, 1.3, 1.3, { shutter: '#4a8a5a', box: true, lit: true });
    win(b, 0, eave + 0.95, zF, 0.75, 0.75, { round: true, lit: false });
    chimney(g, -1.35, eave + 0.2, zc - 1.0, 2.4, 0.7, '#a8685a', 1);
    crate(g, -1.3, 0, zF + 0.45, 0.55, 0.15, WOOD_L);
    g.box(WOOD_L, 0.7, 0.06, 0.5, -0.5, 0.5, zF + 0.45).box(WOOD_D, 0.6, 0.47, 0.4, -0.5, 0.235, zF + 0.45);
    for (let i = 0; i < 4; i++) g.gem(i % 2 ? '#e04a3a' : '#f0c040', 0.11, -0.7 + i * 0.13, 0.6, zF + 0.4 + (i % 2) * 0.12);
    b.pop();
  }

  // B: tall dusty-blue town house, three storeys, eaves to the street, slate and a dormer, a balcony
  {
    const cx = -0.1, W = 3.8, zF = 2.7, D = zF - zB, zc = (zF + zB) / 2, eave = 8.4, rise = 2.2, h1 = 3.0, h2 = 2.8;
    const BL = ['#6f93b4', '#688cac', '#789cbc', '#6c90b0'], BL_D = ['#56788f', '#5c7e98'], BODY = '#688cac';
    const col = wash(BL, BL_D, 1.0, '#8cacc8');
    b.push(cx, 0, 0);
    g.box(BODY, W, eave, D, 0, eave / 2, zc).box(STONE_D, W + 0.12, 0.5, D + 0.12, 0, 0.25, zc);
    sides(b, 0, zc, W, D, (s, fw, zf) => {
      if (s % 2) { panel(g, 0, 4.8, zf + 0.03, fw, eave - 4.8, { rh: 0.9, cw: 1.3, jit: 0.4, col }); return; }
      panel(g, 0, 0.5, zf + 0.03, fw, eave - 0.5, { rh: 0.8, cw: 1.2, jit: 0.4, col });
      if (s === 2) { win(b, -0.9, 4.4, zf, 0.9, 1.4, { bars: 'sash' }); win(b, 0.9, 7.0, zf, 0.9, 1.2, { bars: 'sash' }); win(b, 0.9, 1.9, zf, 0.9, 1.3, { bars: 'sash', lit: false }); }
    });
    for (const sx of [-1, 1]) g.box(WHITE, 0.26, eave - 0.5, 0.2, sx * (W / 2 - 0.13), (eave + 0.5) / 2, zF);
    g.box(WHITE, W + 0.1, 0.18, 0.2, 0, h1, zF).box(WHITE, W + 0.1, 0.18, 0.2, 0, h1 + h2, zF).box(WHITE, W + 0.2, 0.34, 0.5, 0, eave - 0.1, zF + 0.05);
    g.push(0, eave, zc);
    gable(g, W, D, rise, 0.4, 0, SLATE, { wall: BL[1] });
    g.pop();
    b.push(0, eave, zF);
    g.box(BL[0], 1.2, 1.3, 1.6, 0, 0.75, -0.95).box(WHITE, 1.34, 0.14, 0.12, 0, 0.2, -0.13);
    g.add(prismX(1.9, 1.6, 0.6), SLATE.lip, 0, 1.4, -0.95, 0, Math.PI / 2);
    win(b, 0, 0.82, -0.15, 0.7, 0.8, { sill: null, lit: true });
    b.pop();
    for (const sx of [-1, 1]) chimney(g, sx * 1.45, eave + 1.2, zc - (sx > 0 ? 0.9 : -0.3), sx > 0 ? 2.5 : 2.1, 0.7, '#8c7a70', sx > 0 ? 2 : 1);
    // ground floor: steps up to a white-framed door with a fanlight
    door(b, -0.95, zF, 1.0, 2.2, '#22405e', { frame: WHITE, step: 0.3, fan: true, lamp: 1 });
    win(b, 0.9, 1.95, zF, 1.0, 1.6, { bars: 'sash', lintel: WHITE });
    // first floor: tall arched windows behind an iron balcony
    for (const sx of [-1, 1]) win(b, sx * 0.9, h1 + 1.3, zF, 0.9, 1.7, { arch: true, bars: 'sash', sill: null, lit: sx < 0 });
    g.box(STONE_L, 3.2, 0.14, 0.7, 0, h1 + 0.25, zF + 0.38);
    for (const sx of [-1, 1]) g.limb(IRON, sx * 1.3, h1 - 0.35, zF, sx * 1.3, h1 + 0.16, zF + 0.6, 0.05);
    g.box(IRON, 3.2, 0.07, 0.07, 0, h1 + 1.2, zF + 0.7).box(IRON, 3.2, 0.05, 0.05, 0, h1 + 0.5, zF + 0.7);
    for (let i = 0; i < 7; i++) g.box(IRON, 0.05, 0.9, 0.05, -1.56 + i * 0.52, h1 + 0.75, zF + 0.7);
    for (const sx of [-1, 1]) g.box(IRON, 0.05, 0.9, 0.05, sx * 1.57, h1 + 0.75, zF + 0.4).box(IRON, 0.06, 0.07, 0.6, sx * 1.57, h1 + 1.2, zF + 0.4);
    flowers(g, 0, h1 + 0.36, zF + 0.6, 1.2);
    for (const sx of [-1, 1]) win(b, sx * 0.98, h1 + h2 + 1.25, zF, 0.8, 1.2, { bars: 'sash', shutter: WHITE, lit: sx > 0 });
    b.pop();
  }

  // C: plum house, two storeys and a tall attic under a steep shingled gable, a bay window
  {
    const cx = 3.8, W = 4.0, zF = 2.4, D = zF - zB, zc = (zF + zB) / 2, eave = 5.6, rise = 3.3;
    const PL = ['#b06a7c', '#a86274', '#b87486', '#ac6678'], PL_D = ['#8a5062', '#925868'], BODY = '#a86274', CREAM = '#eadfc4';
    const col = wash(PL, PL_D, 1.0, '#c88898');
    b.push(cx, 0, 0);
    g.box(BODY, W, eave, D, 0, eave / 2, zc).box(STONE_D, W + 0.12, 0.45, D + 0.12, 0, 0.225, zc);
    sides(b, 0, zc, W, D, (s, fw, zf) => {
      if (s === 3) return;
      panel(g, 0, 0.45, zf + 0.03, fw, eave - 0.45, { rh: 0.8, cw: 1.2, jit: 0.4, col });
      if (s === 1) { win(b, -0.8, 4.2, zf, 0.9, 1.2, { frame: CREAM, shutter: CREAM }); win(b, 1.2, 1.9, zf, 0.9, 1.2, { frame: CREAM }); }
      if (s === 2) { win(b, 0, 4.2, zf, 1.0, 1.2, { frame: CREAM }); win(b, -0.9, 1.9, zf, 0.9, 1.2, { frame: CREAM, lit: false }); }
    });
    for (const sx of [-1, 1]) g.box(TIMBER, 0.24, eave - 0.45, 0.16, sx * (W / 2 - 0.12), (eave + 0.45) / 2, zF);
    g.box(TIMBER, W + 0.1, 0.22, 0.18, 0, 2.95, zF).box(TIMBER, W + 0.1, 0.24, 0.18, 0, eave - 0.05, zF);
    g.push(0, eave, zc, Math.PI / 2);
    gable(g, D, W, rise, 0.25, 0.35, SHINGLE, { wall: PL[0], barge: CREAM });
    g.pop();
    g.box(TIMBER, 0.2, rise - 0.5, 0.12, 0, eave + (rise - 0.5) / 2, zF + 0.01).box(TIMBER, 2.2, 0.18, 0.12, 0, eave + 1.9, zF + 0.012);
    for (const sx of [-1, 1]) win(b, sx * 0.85, eave + 0.85, zF, 0.6, 0.95, { frame: CREAM, arch: true, bars: 'none', sill: null, lit: sx < 0 });
    for (const sx of [-1, 1]) win(b, sx * 0.95, 4.25, zF, 0.8, 1.2, { frame: CREAM, shutter: CREAM, lit: sx > 0, box: sx > 0 });
    door(b, -1.25, zF, 0.95, 2.05, '#2f6f78', { frame: CREAM, step: 0.2, lamp: -1 });
    // bay window on a bracket, with its own little roof
    const bx = 0.75, bz = zF + 0.5;
    g.box(PL[2], 1.9, 1.7, 0.5, bx, 1.75, zF + 0.25).box(TIMBER, 2.04, 0.16, 0.6, bx, 0.9, zF + 0.27).box(TIMBER, 2.04, 0.14, 0.6, bx, 2.62, zF + 0.27);
    for (const sx of [-1, 1]) g.limb(TIMBER, bx + sx * 0.8, 0.3, zF, bx + sx * 0.8, 0.84, bz, 0.07, 0.07, 4);
    g.box(SHINGLE.pal[1], 2.2, 0.12, 0.95, bx, 2.86, zF + 0.3, 0.45);
    win(b, bx, 1.8, bz, 1.5, 1.15, { frame: CREAM, bars: 'grid', sill: null, lit: true });
    chimney(g, 1.5, eave + 0.3, zc - 0.9, 3.3, 0.75, '#a8685a');
    g.limb('#4a8a78', W / 2 - 0.3, eave - 0.3, zF + 0.14, W / 2 - 0.3, 0.2, zF + 0.14, 0.07);
    b.pop();
  }

  const p = makePiece(12, 7, b);
  p.solids.push({ x: -3.9, z: -0.5, w: 3.9, d: 5.7, rot: 0, y0: 0, y1: 7.9 });
  p.solids.push({ x: -0.1, z: -0.3, w: 3.8, d: 6.1, rot: 0, y0: 0, y1: 10.8 });
  p.solids.push({ x: 3.8, z: -0.45, w: 4.1, d: 5.8, rot: 0, y0: 0, y1: 9.1 });
  p.solids.push({ x: 4.55, z: 2.65, w: 2.0, d: 0.5, rot: 0, y0: 0.3, y1: 2.9 });
  p.solids.push({ x: -5.2, z: 2.75, w: 0.6, d: 0.6, rot: 0.15, y0: 0, y1: 0.55 }, { x: -4.4, z: 2.75, w: 0.7, d: 0.5, rot: 0, y0: 0, y1: 0.55 });
  p.platforms.push({ x: -1.05, z: 3.0, w: 1.7, d: 0.7, rot: 0, top: 0.3 });
  addSmoke(p, 3.8 + 1.5, 5.6 + 4.0, -0.45 - 0.9);
  // Their rooms bring their own walls: keep the middle house's collider, drop the ends'.
  p.solids.splice(2, 1);
  p.solids.splice(0, 1);
  buildRoom(p, roomA);
  buildRoom(p, roomC);
  return p;
}

// ───────────────────────── kit ─────────────────────────

const kit: HubKit = {
  name: 'houses',
  pieces: {
    'house-tall': houseTall,
    'house-wide': houseWide,
    'house-stone': houseStone,
    'house-corner': houseCorner,
    warehouse,
    cottage,
    chapel,
    'house-row': houseRow,
  },
};

export default kit;
