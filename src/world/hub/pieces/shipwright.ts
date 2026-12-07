/**
 * Thrumwell & Daughters, Shipwrights: Tidehaven's boatyard ("the Thrumwell Slip").
 * A tall open-sided building shed over a half-built hull on the stocks (ribs bare on the
 * yard side, planked on the other), a slipway running down into the harbour, the yard
 * office with its serving counter, and the clutter of a working yard around them.
 * Local space: origin at the centre of the 22 x 18 m footprint, front (+Z) faces the water.
 */
import * as THREE from 'three';
import { glowMaterial, glowSprite } from '../glow';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toonMaterial } from '../../../render/materials';
import { DECK_Y, QUARTER_Y, QUARTER_Z, HALF_LEN, halfWidth, deckHeight } from '../../../entities/ship';
import type { HubKit, HubPiece } from '../types';

type Tint = string | ((x: number, y: number, z: number) => THREE.Color);
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const AXIS_Y = V(0, 1, 0), AXIS_Z = V(0, 0, 1);

function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (i: number, j = 0) => {
  const v = Math.sin(i * 127.1 + j * 311.7 + 17.3) * 43758.5453;
  return v - Math.floor(v);
};

/** Collects geometry (coloured per face, so everything stays faceted) into one mesh. */
class Bag {
  private parts: THREE.BufferGeometry[] = [];
  private rng = makeRng(77123);
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private one = V(1, 1, 1);
  /** Optional parent transform applied to everything added while it is set. */
  xf: THREE.Matrix4 | null = null;
  constructor(private colored = true) {}

  /** A base colour nudged lighter or darker so neighbouring timbers don't blend together. */
  shade(hex: string, amt = 0.07): THREE.Color {
    return new THREE.Color(hex).multiplyScalar(1 + (this.rng() * 2 - 1) * amt);
  }

  add(g: THREE.BufferGeometry, tint: Tint, m?: THREE.Matrix4) {
    const geo = g.index ? g.toNonIndexed() : g;
    geo.deleteAttribute('uv');
    geo.computeVertexNormals();
    if (this.colored) {
      const pos = geo.getAttribute('position');
      const arr = new Float32Array(pos.count * 3);
      const flat = typeof tint === 'string' ? this.shade(tint) : null;
      for (let k = 0; k < pos.count; k += 3) {
        const c = flat ?? (tint as (x: number, y: number, z: number) => THREE.Color)(
          (pos.getX(k) + pos.getX(k + 1) + pos.getX(k + 2)) / 3,
          (pos.getY(k) + pos.getY(k + 1) + pos.getY(k + 2)) / 3,
          (pos.getZ(k) + pos.getZ(k + 1) + pos.getZ(k + 2)) / 3,
        );
        for (let v = 0; v < 3; v++) { arr[(k + v) * 3] = c.r; arr[(k + v) * 3 + 1] = c.g; arr[(k + v) * 3 + 2] = c.b; }
      }
      geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    }
    if (m) geo.applyMatrix4(m);
    if (this.xf) geo.applyMatrix4(this.xf);
    this.parts.push(geo);
  }

  private at(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
    this.q.setFromEuler(this.e.set(rx, ry, rz, 'YXZ'));
    return this.m.compose(V(x, y, z), this.q, this.one).clone();
  }

  box(w: number, h: number, d: number, tint: Tint, x: number, y: number, z: number, ry = 0, rx = 0, rz = 0, seg: [number, number, number] = [1, 1, 1]) {
    this.add(new THREE.BoxGeometry(w, h, d, seg[0], seg[1], seg[2]), tint, this.at(x, y, z, rx, ry, rz));
  }

  /** A squared timber from a to b (w across, h deep). */
  beam(a: THREE.Vector3, b: THREE.Vector3, w: number, h: number, tint: Tint, seg = 1) {
    const d = b.clone().sub(a);
    const len = d.length();
    this.q.setFromUnitVectors(AXIS_Z, d.normalize());
    this.add(new THREE.BoxGeometry(w, h, len, 1, 1, seg), tint, new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), this.q, this.one));
  }

  /** A round spar or rope from a to b, radius r0 at a and r1 at b. */
  rod(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, seg: number, tint: Tint, capped = true) {
    const d = b.clone().sub(a);
    const len = d.length();
    this.q.setFromUnitVectors(AXIS_Y, d.normalize());
    this.add(new THREE.CylinderGeometry(r1, r0, len, seg, 1, !capped), tint, new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), this.q, this.one));
  }

  cyl(rTop: number, rBot: number, h: number, seg: number, tint: Tint, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
    this.add(new THREE.CylinderGeometry(rTop, rBot, h, seg), tint, this.at(x, y, z, rx, ry, rz));
  }

  /** Triangles given directly as positions with one colour per triangle. */
  tris(pos: number[], cols: THREE.Color[]) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const arr = new Float32Array(pos.length);
    for (let t = 0; t < cols.length; t++) for (let v = 0; v < 3; v++) { arr[(t * 3 + v) * 3] = cols[t].r; arr[(t * 3 + v) * 3 + 1] = cols[t].g; arr[(t * 3 + v) * 3 + 2] = cols[t].b; }
    g.computeVertexNormals();
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    if (this.xf) g.applyMatrix4(this.xf);
    this.parts.push(g);
  }

  mesh(material: THREE.Material): THREE.Mesh {
    const g = mergeGeometries(this.parts, false)!;
    for (const p of this.parts) p.dispose();
    this.parts = [];
    return new THREE.Mesh(g, material);
  }
}

// ───────────────────────── palette ─────────────────────────
const WOOD = '#8a6a44', WOOD_DARK = '#6a4a30', WOOD_OLD = '#5a4430', WOOD_NEW = '#b89462', SPAR = '#c0a070';
const TAR = '#2a2420', CANVAS = '#efe6d0', ROPE = '#c8b07a', BRASS = '#d9b25a', IRON = '#4a4a50';
const STONE = '#8f8a80', TEAL = '#3a8a8a', RED_LEAD = '#7a2e22', GLOW = '#ffd27a';

// ───────────────────────── layout ─────────────────────────
const W = 22, D = 18;
/** The hull on the stocks: the game's ship at 85 %, stern toward the water for a stern-first launch. */
const HS = 0.85, HX = -4, HY = 1.8, HZ = -0.8;
const SHED_X0 = -8.6, SHED_X1 = 0.6, SHED_ZS = [-8.2, -4.5, -0.8, 2.9];
const EAVE_Y = 5.7, RIDGE_Y = 8.0;
const SLIP_Z0 = 6, SLIP_Z1 = 15, SLIP_DROP = 3, SLIP_W = 6.4;
const BOOTH = { x0: 5.0, x1: 10.6, z0: -8.6, z1: -4.6, floor: 0.2 };
const CRANE = { x: 2.4, z: 5.6, tipX: -0.3, tipZ: 6.7, tipY: 5.3 };
const FIRE = { x: 8.2, z: 6.9 };

function build(): HubPiece {
  const group = new THREE.Group();
  const st = new Bag();      // every static, opaque, single-sided thing
  const ds = new Bag();      // thin shells seen from both sides: hull planking, canvas
  const glow = new Bag(false); // lantern glass and lit windows
  const haloAt: number[][] = []; // soft night-time glow round each lantern
  const solids: HubPiece['solids'] = [];
  const circles: HubPiece['circles'] = [];
  const platforms: HubPiece['platforms'] = [];
  const C = (hex: string) => new THREE.Color(hex);

  // ── ground: trodden earth under the shed, a sawdust-strewn working floor ──
  st.box(SHED_X1 - SHED_X0 + 1.2, 0.06, 13.2, (x, _y, z) => C('#a89468').multiplyScalar(0.94 + 0.1 * hash(Math.floor(x * 0.7), Math.floor(z * 0.7))), HX, 0.0, -2.3, 0, 0, 0, [6, 1, 9]);
  st.box(9.6, 0.05, 12.6, (x, _y, z) => C('#bfa878').multiplyScalar(0.95 + 0.08 * hash(Math.floor(x * 0.6) + 40, Math.floor(z * 0.6))), 5.9, 0.0, 2.4, 0, 0, 0, [6, 1, 8]);

  // ───────────────────────── the hull on the stocks ─────────────────────────
  const P = (x: number, y: number, z: number) => V(HX + x * HS, HY + y * HS, HZ + z * HS);
  const topOf = (z: number) => deckHeight(z) + 0.55 + 0.35 * Math.pow(Math.max(0, -z - 3) / 5, 2);
  const ring = (z: number, inset = 1): number[][] => {
    const w = halfWidth(z) * inset, yt = topOf(z);
    return [
      [-w, yt, z], [-w * 0.98, 0.9, z], [-w * 0.82, -0.2, z], [-w * 0.45, -1.0, z], [0, -1.45, z],
      [w * 0.45, -1.0, z], [w * 0.82, -0.2, z], [w * 0.98, 0.9, z], [w, yt, z],
    ];
  };
  {
    const pos: number[] = [];
    const cols: THREE.Color[] = [];
    const strakeCols = [C('#b89462'), C('#a98556'), C('#c29e6c'), C('#b08c5c')];
    const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, col: THREE.Color) => {
      pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z);
      cols.push(col, col);
    };
    const lerp = (a: number[], b: number[], t: number) => P(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
    const stations: number[] = [];
    for (let z = -HALF_LEN; z <= HALF_LEN + 0.001; z += 1) stations.push(z);
    for (let s = 0; s < stations.length - 1; s++) {
      const A = ring(stations[s]), B = ring(stations[s + 1]);
      for (let k = 0; k < 8; k++) {
        const port = k < 4;
        // The yard side is still open frames: only the lowest strakes are on, further up toward the stern.
        if (!port && !(k === 4 || (k === 5 && s >= 9) || (k === 6 && s >= 13))) continue;
        const n = k === 0 || k === 7 ? 3 : 2;
        for (let j = 0; j < n; j++) {
          const t0 = j / n, t1 = (j + 1) / n;
          const yMid = (A[k][1] + A[k + 1][1]) / 2;
          let col = strakeCols[(k * 3 + j + (hash(s, k * 5 + j) > 0.7 ? 1 : 0)) % strakeCols.length];
          // Red-lead bottom paint has gone on from the stern forward on the finished side.
          if (port && yMid < -0.15 && s >= 6) col = C(RED_LEAD).multiplyScalar(0.92 + 0.16 * hash(s, j + k));
          if (port && k === 0 && j === 2) col = C(WOOD_DARK);
          quad(lerp(A[k], A[k + 1], t0), lerp(B[k], B[k + 1], t0), lerp(B[k], B[k + 1], t1), lerp(A[k], A[k + 1], t1), col);
        }
      }
    }
    // Transom, planked.
    const S = ring(HALF_LEN);
    const mid = P(0, 0.9, HALF_LEN);
    for (let k = 0; k < 8; k++) {
      const a = P(S[k][0], S[k][1], S[k][2]), b = P(S[k + 1][0], S[k + 1][1], S[k + 1][2]);
      pos.push(mid.x, mid.y, mid.z, b.x, b.y, b.z, a.x, a.y, a.z);
      cols.push(strakeCols[(k + 1) % 4]);
    }
    {
      const a = P(S[0][0], S[0][1], S[0][2]), b = P(S[8][0], S[8][1], S[8][2]);
      pos.push(mid.x, mid.y, mid.z, a.x, a.y, a.z, b.x, b.y, b.z);
      cols.push(strakeCols[2]);
    }
    // Quarterdeck planked; the main deck only laid on the finished side so far.
    for (let z = QUARTER_Z + 0.4; z < HALF_LEN - 0.01; z += 1) {
      const z1 = Math.min(HALF_LEN, z + 1);
      const w0 = halfWidth(z) * 0.97, w1 = halfWidth(z1) * 0.97;
      for (let j = 0; j < 4; j++) {
        const u0 = -1 + j * 0.5, u1 = u0 + 0.5;
        quad(P(u0 * w0, QUARTER_Y, z), P(u0 * w1, QUARTER_Y, z1), P(u1 * w1, QUARTER_Y, z1), P(u1 * w0, QUARTER_Y, z), C(j % 2 ? '#a8865a' : '#9a7a50').multiplyScalar(0.95 + 0.1 * hash(z, j)));
      }
    }
    for (let z = -6; z < QUARTER_Z - 0.7; z += 1) {
      const w0 = halfWidth(z) * 0.97, w1 = halfWidth(z + 1) * 0.97;
      for (let j = 0; j < 2; j++) {
        if (j === 1 && hash(z, 9) > 0.55) continue;
        const u0 = -1 + j * 0.5, u1 = u0 + 0.5;
        quad(P(u0 * w0, DECK_Y, z), P(u0 * w1, DECK_Y, z + 1), P(u1 * w1, DECK_Y, z + 1), P(u1 * w0, DECK_Y, z), C(j % 2 ? '#a8865a' : '#9a7a50').multiplyScalar(0.95 + 0.1 * hash(z, j + 3)));
      }
    }
    ds.tris(pos, cols);

    // Frames (ribs): both sides, standing proud of the sheer on the open side.
    for (let s = 1; s <= 16; s++) {
      const z = stations[s];
      const R = ring(z, 0.965);
      for (let k = 0; k < 8; k++) {
        if (k < 4 && s % 2 === 1) continue; // hidden behind planking: every other one is plenty
        st.beam(P(R[k][0], R[k][1], z), P(R[k + 1][0], R[k + 1][1], z), 0.13, 0.17, WOOD);
      }
      st.beam(P(R[8][0], R[8][1], z), P(R[8][0] * 1.01, R[8][1] + 0.4, z), 0.12, 0.15, WOOD);
      // Deck beams.
      const wd = halfWidth(z) * 0.95, yd = deckHeight(z) - 0.1;
      if (wd > 0.5) st.beam(P(-wd, yd, z), P(wd, yd, z), 0.13, 0.15, WOOD_DARK);
    }
    // Ribbands holding the bare frames fair, and the gunwale on the planked side.
    for (let s = 1; s < 16; s++) {
      const A = ring(stations[s], 1.0), B = ring(stations[s + 1], 1.0);
      st.beam(P(A[7][0], A[7][1], A[7][2]), P(B[7][0], B[7][1], B[7][2]), 0.07, 0.12, WOOD_NEW);
      st.beam(P(A[8][0], A[8][1], A[8][2]), P(B[8][0], B[8][1], B[8][2]), 0.07, 0.12, WOOD_NEW);
      st.beam(P(A[0][0], A[0][1] + 0.05, A[0][2]), P(B[0][0], B[0][1] + 0.05, B[0][2]), 0.2, 0.1, WOOD_DARK);
    }
    // Backbone: keel, stem, sternpost.
    st.beam(P(0, -1.58, -7.1), P(0, -1.58, 8.05), 0.3, 0.34, WOOD_OLD, 6);
    st.beam(P(0, -1.6, -7.2), P(0, 0.4, -8.05), 0.26, 0.34, WOOD_OLD);
    st.beam(P(0, 0.3, -8.02), P(0, topOf(-8) + 0.8, -8.3), 0.26, 0.32, WOOD_OLD);
    st.beam(P(0, -1.6, 8.02), P(0, topOf(8) + 0.25, 8.06), 0.26, 0.22, WOOD_OLD);
    // Quarterdeck bulkhead frame.
    const wq = halfWidth(QUARTER_Z) * 0.95;
    st.beam(P(-wq, QUARTER_Y - 0.1, QUARTER_Z + 0.4), P(wq, QUARTER_Y - 0.1, QUARTER_Z + 0.4), 0.16, 0.18, WOOD_DARK);
    for (const u of [-0.9, -0.3, 0.3, 0.9]) st.beam(P(u * wq, DECK_Y, QUARTER_Z + 0.4), P(u * wq, QUARTER_Y, QUARTER_Z + 0.4), 0.12, 0.12, WOOD);

    // Stocks: keel blocks, bilge cradles, and shores leaning in on both sides.
    const keelY = HY - 1.75 * HS;
    for (let z = -6; z <= 8; z += 2) {
      const p = P(0, 0, z);
      st.box(0.9, keelY * 0.55, 0.45, WOOD_OLD, p.x, keelY * 0.275, p.z);
      st.box(0.45, keelY * 0.45, 0.8, WOOD_DARK, p.x, keelY * 0.775, p.z);
    }
    for (const z of [-4, 0, 4, 7]) {
      const R = ring(z);
      const pz = P(0, 0, z).z;
      st.box(halfWidth(z) * 2 * HS + 1.6, 0.26, 0.3, WOOD_OLD, HX, 0.13, pz);
      for (const side of [-1, 1]) {
        const k = side < 0 ? 3 : 5;
        const h = P(R[k][0], R[k][1], z);
        st.beam(V(h.x + side * 0.05, 0.2, pz), V(h.x + side * 0.05, h.y - 0.05, pz), 0.24, 0.24, WOOD_DARK);
        st.box(0.5, 0.16, 0.36, WOOD_NEW, h.x + side * 0.02, h.y - 0.02, pz, 0, 0, side * 0.5);
      }
    }
    for (const z of [-5.5, -2, 2, 5.5]) {
      const R = ring(z);
      for (const side of [-1, 1]) {
        const h = P(R[side < 0 ? 1 : 7][0], R[1][1] + 0.3, z);
        st.beam(V(h.x + side * 0.62, 0.05, h.z), V(h.x + side * 0.03, h.y, h.z), 0.15, 0.15, WOOD_NEW);
        st.box(0.4, 0.1, 0.4, WOOD_OLD, h.x + side * 0.64, 0.06, h.z);
      }
    }
    // A ladder up the planked side, and an adze-box and mallet by the frames where the apprentice works.
    {
      const lx = HX - halfWidth(1) * HS;
      for (const dz of [-0.25, 0.25]) st.beam(V(lx - 1.0, 0, 0.6 + dz), V(lx - 0.08, 4.0, 0.6 + dz), 0.08, 0.08, WOOD_NEW);
      for (let i = 1; i < 8; i++) st.box(0.06, 0.06, 0.5, WOOD_DARK, lx - 1.0 + 0.92 * (i / 8.2), i * 0.49, 0.6);
    }
    st.box(0.8, 0.32, 0.4, WOOD_DARK, -0.75, 0.16, -2.6, 0.2);
    st.box(0.5, 0.06, 0.1, IRON, -0.75, 0.36, -2.6, 0.9);
    st.box(0.34, 0.16, 0.16, WOOD_NEW, -0.9, 0.4, -2.5, 0.2);
    st.box(0.06, 0.06, 0.4, WOOD_OLD, -0.9, 0.4, -2.3, 0.2);

    const sw = HS * 2.55 * 2 + 1.2;
    const zs0 = HZ - 3.5 * HS, zs1 = HZ + 8.1 * HS;
    solids.push({ x: HX, z: (zs0 + zs1) / 2, w: sw, d: zs1 - zs0, rot: 0, y0: 0, y1: 5 });
    solids.push({ x: HX, z: (zs0 + HZ - 6 * HS) / 2, w: 4.6, d: 2.5 * HS, rot: 0, y0: 0, y1: 5 });
    solids.push({ x: HX, z: HZ - 7.2 * HS, w: 2.4, d: 2.6 * HS, rot: 0, y0: 0, y1: 5 });
  }

  // ───────────────────────── the building shed ─────────────────────────
  {
    const ridgeX = (SHED_X0 + SHED_X1) / 2;
    const zA = SHED_ZS[0], zB = SHED_ZS[SHED_ZS.length - 1];
    for (const z of SHED_ZS) {
      for (const x of [SHED_X0, SHED_X1]) {
        const inward = x < ridgeX ? 1 : -1;
        st.box(0.7, 0.3, 0.7, STONE, x, 0.15, z);
        st.box(0.36, EAVE_Y - 0.3, 0.36, WOOD_DARK, x, 0.3 + (EAVE_Y - 0.3) / 2, z);
        st.beam(V(x + inward * 0.1, EAVE_Y - 1.5, z), V(x + inward * 1.5, EAVE_Y - 0.1, z), 0.2, 0.2, WOOD);
        circles.push({ x, z, r: 0.3, y0: 0, y1: EAVE_Y });
      }
      // Truss: tie beam, rafters, king post and struts.
      st.beam(V(SHED_X0 - 0.3, EAVE_Y, z), V(SHED_X1 + 0.3, EAVE_Y, z), 0.3, 0.34, WOOD_DARK);
      st.beam(V(SHED_X0 - 0.2, EAVE_Y + 0.1, z), V(ridgeX, RIDGE_Y, z), 0.24, 0.26, WOOD);
      st.beam(V(SHED_X1 + 0.2, EAVE_Y + 0.1, z), V(ridgeX, RIDGE_Y, z), 0.24, 0.26, WOOD);
      st.box(0.24, RIDGE_Y - EAVE_Y, 0.24, WOOD_DARK, ridgeX, (RIDGE_Y + EAVE_Y) / 2, z);
      for (const s of [-1, 1]) st.beam(V(ridgeX, EAVE_Y + 0.2, z), V(ridgeX + s * 2.3, EAVE_Y + 1.1, z), 0.16, 0.16, WOOD);
    }
    // Wall plates and ridge, with knee braces along the sides.
    for (const x of [SHED_X0, SHED_X1]) {
      st.beam(V(x, EAVE_Y + 0.28, zA - 0.6), V(x, EAVE_Y + 0.28, zB + 0.6), 0.3, 0.24, WOOD_DARK, 4);
      for (let i = 0; i < SHED_ZS.length - 1; i++) {
        st.beam(V(x, EAVE_Y - 1.3, SHED_ZS[i] + 0.1), V(x, EAVE_Y + 0.1, SHED_ZS[i] + 1.3), 0.16, 0.16, WOOD);
        st.beam(V(x, EAVE_Y - 1.3, SHED_ZS[i + 1] - 0.1), V(x, EAVE_Y + 0.1, SHED_ZS[i + 1] - 1.3), 0.16, 0.16, WOOD);
      }
    }
    st.beam(V(ridgeX, RIDGE_Y + 0.05, zA - 0.7), V(ridgeX, RIDGE_Y + 0.05, zB + 0.7), 0.26, 0.3, WOOD_DARK, 4);
    // Roof: two shingled slopes with a few fresh boards patched in, and a tarred ridge cap.
    const half = ridgeX - SHED_X0 + 0.9, rise = half * ((RIDGE_Y - EAVE_Y) / (ridgeX - SHED_X0));
    const slopeLen = Math.hypot(half, rise), ang = Math.atan2(rise, half);
    const roofLen = zB - zA + 1.7, roofZ = (zA + zB) / 2;
    for (const s of [-1, 1]) {
      const shingle = (x: number, _y: number, z: number) => {
        const row = Math.floor((x + slopeLen / 2) / (slopeLen / 7)), colm = Math.floor((z + roofLen / 2) / (roofLen / 10));
        const h = hash(row + (s > 0 ? 50 : 0), colm);
        if (h > 0.93) return C('#a88a62');
        return C(row % 2 ? '#6c5a4a' : '#7a6652').multiplyScalar(0.9 + 0.2 * h);
      };
      const cx = ridgeX + s * half / 2, cy = RIDGE_Y + 0.42 - rise / 2;
      st.box(slopeLen, 0.14, roofLen, shingle, cx, cy, roofZ, 0, 0, -s * ang, [7, 1, 10]);
    }
    st.box(0.7, 0.16, roofLen + 0.2, TAR, ridgeX, RIDGE_Y + 0.5, roofZ);

    // Yard signs in both gables: a teal board, brass border, a hull-and-mallet device and "lettering".
    for (const [z, face] of [[zA - 0.2, -1], [zB + 0.2, 1]] as const) {
      const y = EAVE_Y + 0.95;
      st.box(3.3, 1.0, 0.12, '#2c5f66', ridgeX, y, z);
      st.box(3.5, 0.1, 0.16, BRASS, ridgeX, y + 0.52, z);
      st.box(3.5, 0.1, 0.16, BRASS, ridgeX, y - 0.52, z);
      const zf = z + face * 0.08;
      // device: a little hull on stocks
      st.box(0.7, 0.14, 0.04, BRASS, ridgeX - face * 1.1, y - 0.12, zf);
      st.box(0.3, 0.14, 0.04, BRASS, ridgeX - face * 1.1 - 0.42, y - 0.02, zf, 0, 0, -0.6);
      st.box(0.3, 0.14, 0.04, BRASS, ridgeX - face * 1.1 + 0.42, y - 0.02, zf, 0, 0, 0.6);
      st.box(0.08, 0.5, 0.04, BRASS, ridgeX - face * 1.1, y + 0.14, zf);
      // lettering blocks
      let lx = -0.55;
      for (const wl of [0.34, 0.2, 0.42, 0.26, 0.38]) { st.box(wl, 0.2, 0.04, CANVAS, ridgeX + face * (lx + wl / 2), y + 0.14, zf); lx += wl + 0.1; }
      lx = -0.4;
      for (const wl of [0.5, 0.16, 0.62]) { st.box(wl, 0.13, 0.04, BRASS, ridgeX + face * (lx + wl / 2), y - 0.2, zf); lx += wl + 0.1; }
      for (const dx of [-1.4, 1.4]) st.box(0.08, 0.5, 0.08, IRON, ridgeX + dx, y + 0.7, z);
    }
  }

  // ───────────────────────── the slipway ─────────────────────────
  {
    const slope = (z: number) => -Math.max(0, z - SLIP_Z0) * (SLIP_DROP / (SLIP_Z1 - SLIP_Z0));
    const wet = (base: string) => (_x: number, _y: number, z: number) => {
      // local z runs along the ramp: the lower end is dark and weedy
      const t = z / 9.5 + 0.5;
      return C(base).lerp(C('#3f5a4a'), Math.max(0, t - 0.45) * 0.9).multiplyScalar(0.94 + 0.1 * hash(Math.floor(z * 1.3), Math.floor(_x)));
    };
    const a = V(HX, -0.36, SLIP_Z0 - 0.1), b = V(HX, slope(SLIP_Z1) - 0.36, SLIP_Z1);
    st.beam(a, b, SLIP_W, 0.7, wet(STONE), 8);
    st.box(SLIP_W, 0.5, 0.9, STONE, HX, -0.26, SLIP_Z0 - 0.4);
    for (const s of [-1, 1]) {
      const x = HX + s * (SLIP_W / 2 - 0.25);
      st.beam(V(x, 0.02, SLIP_Z0 - 0.2), V(x, slope(SLIP_Z1) + 0.02, SLIP_Z1), 0.5, 0.5, wet('#7d786f'), 6);
      // launching ways: flat under the hull, then down the ramp
      const rx = HX + s * 1.45;
      st.beam(V(rx, 0.12, -8.0), V(rx, 0.12, SLIP_Z0), 0.3, 0.22, WOOD_OLD, 5);
      st.beam(V(rx, 0.12, SLIP_Z0), V(rx, slope(SLIP_Z1) + 0.14, SLIP_Z1), 0.3, 0.24, wet(WOOD_OLD), 6);
      // mooring post at the head of the slip
      st.cyl(0.2, 0.24, 1.0, 6, WOOD_OLD, HX + s * (SLIP_W / 2 + 0.45), 0.5, SLIP_Z0 + 2.3);
      st.cyl(0.26, 0.26, 0.12, 6, TAR, HX + s * (SLIP_W / 2 + 0.45), 0.95, SLIP_Z0 + 2.3);
      circles.push({ x: HX + s * (SLIP_W / 2 + 0.45), z: SLIP_Z0 + 2.3, r: 0.3, y0: 0, y1: 1.0 });
    }
    for (let z = SLIP_Z0 + 0.6; z < SLIP_Z1; z += 1.2) st.box(SLIP_W - 1.1, 0.14, 0.3, wet(WOOD_DARK), HX, slope(z) + 0.02, z, 0, Math.atan(1 / 3), 0);
    // Walkable as six half-metre steps.
    const n = 6, len = (SLIP_Z1 - SLIP_Z0) / n;
    for (let i = 0; i < n; i++) platforms.push({ x: HX, z: SLIP_Z0 + (i + 0.5) * len, w: SLIP_W, d: len, rot: 0, top: -(i + 0.5) * (SLIP_DROP / n) });
  }

  // ───────────────────────── the yard office and counter ─────────────────────────
  {
    const { x0, x1, z0, z1, floor } = BOOTH;
    const cx = (x0 + x1) / 2, w = x1 - x0, d = z1 - z0;
    const boards = (seed: number) => (x: number, _y: number, z: number) => C(WOOD).multiplyScalar(0.9 + 0.2 * hash(Math.floor((x + z) / 0.42) + seed, seed));
    const hBack = 2.5, hFront = 3.0;
    st.box(w, floor, d, WOOD_DARK, cx, floor / 2, (z0 + z1) / 2);
    st.box(w, hBack, 0.16, boards(1), cx, hBack / 2, z0 + 0.08, 0, 0, 0, [13, 1, 1]);
    for (const x of [x0 + 0.08, x1 - 0.08]) {
      st.box(0.16, hBack, d, boards(x > cx ? 2 : 3), x, hBack / 2, (z0 + z1) / 2, 0, 0, 0, [1, 1, 9]);
      // wedge filling up to the mono-pitch roof
      st.beam(V(x, hBack + 0.02, z0), V(x, hFront - 0.1, z1), 0.16, 0.5, WOOD);
    }
    for (const x of [x0 + 0.12, x1 - 0.12]) st.box(0.26, hFront, 0.26, WOOD_DARK, x, hFront / 2, z1 - 0.1);
    st.box(w, 0.26, 0.24, WOOD_DARK, cx, hFront - 0.1, z1 - 0.1);
    // Counter: panelled front, thick oiled top.
    st.box(w - 0.3, 1.0, 0.2, boards(5), cx, 0.5, z1 - 0.1, 0, 0, 0, [9, 1, 1]);
    st.box(w - 0.1, 0.1, 0.75, '#a07a4c', cx, 1.06, z1 + 0.05);
    st.box(w - 0.3, 0.12, 0.08, WOOD_DARK, cx, 0.1, z1 + 0.03);
    // On the counter: ledger, brass bell, a half-model of a hull, rolled plans.
    st.box(0.5, 0.08, 0.36, '#6a2a2a', cx + 1.5, 1.15, z1 + 0.05, 0.25);
    st.box(0.42, 0.02, 0.3, CANVAS, cx + 1.5, 1.2, z1 + 0.05, 0.25);
    st.cyl(0.03, 0.12, 0.14, 6, BRASS, cx + 0.5, 1.18, z1 + 0.15);
    st.box(0.9, 0.06, 0.3, WOOD_DARK, cx - 1.5, 1.14, z1 + 0.02);
    st.box(0.7, 0.14, 0.12, '#b89462', cx - 1.5, 1.24, z1 - 0.02);
    st.box(0.5, 0.1, 0.1, RED_LEAD, cx - 1.5, 1.17, z1 + 0.06);
    for (let i = 0; i < 3; i++) st.cyl(0.05, 0.05, 0.7, 5, CANVAS, cx - 0.4 + i * 0.03, 1.16 + (i === 2 ? 0.09 : 0), z1 - 0.05 + (i % 2) * 0.11, 0, 0.1 * i, Math.PI / 2);
    // Inside: shelves with tins and blocks, a draught pinned to the back wall, a stool.
    for (const y of [1.3, 1.9]) st.box(w - 0.6, 0.06, 0.34, WOOD_DARK, cx, y, z0 + 0.34);
    for (let i = 0; i < 9; i++) {
      const hh = 0.18 + 0.2 * hash(i, 3);
      st.box(0.2 + 0.14 * hash(i, 4), hh, 0.2, [TEAL, BRASS, RED_LEAD, TAR, CANVAS, WOOD_NEW][i % 6], x0 + 0.7 + i * 0.52, (i % 2 ? 1.33 : 1.93) + hh / 2, z0 + 0.34);
    }
    st.box(1.5, 0.9, 0.03, '#d8dccc', cx + 0.6, 1.2 + 0.2, z0 + 0.2, 0, 0, 0);
    st.box(1.1, 0.05, 0.03, '#3a5a8a', cx + 0.6, 1.3, z0 + 0.22);
    st.box(0.5, 0.05, 0.03, '#3a5a8a', cx + 0.3, 1.55, z0 + 0.22, 0, 0, 0.35);
    st.box(0.5, 0.05, 0.03, '#3a5a8a', cx + 0.9, 1.55, z0 + 0.22, 0, 0, -0.35);
    st.cyl(0.2, 0.16, 0.6, 6, WOOD_DARK, cx + 1.9, floor + 0.3, z0 + 1.4);
    // Mono-pitch roof (high at the counter) and a striped canvas awning over the customers.
    const roofCol = (x: number, _y: number, z: number) => C(Math.floor((z + 3) / 0.62) % 2 ? '#6c5a4a' : '#7a6652').multiplyScalar(0.9 + 0.2 * hash(Math.floor(x / 0.8), Math.floor(z / 0.62) + 9));
    st.beam(V(cx, hBack + 0.08, z0 - 0.4), V(cx, hFront + 0.14, z1 + 0.3), w + 0.7, 0.14, roofCol, 8);
    const stripes = (x: number) => (Math.floor((x + w / 2 + 0.2) / 0.62) % 2 ? C(CANVAS) : C(TEAL));
    ds.box(w + 0.4, 0.05, 1.75, stripes, cx, 2.76, z1 + 0.95, 0, 0.33, 0, [10, 1, 1]);
    ds.box(w + 0.4, 0.28, 0.04, stripes, cx, 2.36, z1 + 1.78, 0, 0, 0, [10, 1, 1]);
    for (const x of [x0 + 0.12, x1 - 0.12]) {
      st.beam(V(x, 1.75, z1 + 0.05), V(x, 2.5, z1 + 1.7), 0.1, 0.1, WOOD_DARK);
      st.beam(V(x, 3.0, z1 + 0.05), V(x, 2.5, z1 + 1.7), 0.08, 0.08, WOOD_DARK);
    }
    // Street side: door, lit window with shutters, a hanging sign on a bracket.
    st.box(1.0, 2.0, 0.08, WOOD_DARK, x0 + 1.2, 1.0, z0 - 0.03);
    st.box(0.84, 0.08, 0.1, IRON, x0 + 1.2, 1.5, z0 - 0.05);
    st.box(0.84, 0.08, 0.1, IRON, x0 + 1.2, 0.5, z0 - 0.05);
    st.box(0.1, 0.1, 0.12, BRASS, x0 + 0.85, 1.0, z0 - 0.06);
    st.box(1.2, 0.14, 0.4, STONE, x0 + 1.2, 0.07, z0 - 0.2);
    st.box(1.5, 1.1, 0.1, WOOD_DARK, x0 + 3.6, 1.55, z0 - 0.02);
    glow.box(1.26, 0.86, 0.06, '', x0 + 3.6, 1.55, z0 - 0.06);
    st.box(0.06, 0.86, 0.08, WOOD_DARK, x0 + 3.6, 1.55, z0 - 0.09);
    st.box(1.26, 0.06, 0.08, WOOD_DARK, x0 + 3.6, 1.55, z0 - 0.09);
    for (const s of [-1, 1]) st.box(0.5, 1.1, 0.06, TEAL, x0 + 3.6 + s * 1.02, 1.55, z0 - 0.05);
    st.box(1.7, 0.1, 0.24, WOOD_NEW, x0 + 3.6, 0.96, z0 - 0.1);
    st.beam(V(x1 - 0.3, 2.3, z0), V(x1 - 0.3, 2.3, z0 - 0.4), 0.07, 0.07, IRON);
    // (kept inside the footprint: the bracket is short and the sign hangs flat to the wall)
    st.box(0.9, 0.6, 0.06, '#2c5f66', x1 - 0.75, 1.9, z0 - 0.3);
    st.box(0.5, 0.1, 0.03, BRASS, x1 - 0.75, 1.85, z0 - 0.34);
    st.box(0.2, 0.1, 0.03, BRASS, x1 - 0.93, 1.93, z0 - 0.34, 0, 0, -0.6);
    st.box(0.2, 0.1, 0.03, BRASS, x1 - 0.57, 1.93, z0 - 0.34, 0, 0, 0.6);
    st.box(0.05, 0.28, 0.03, BRASS, x1 - 0.75, 2.02, z0 - 0.34);

    solids.push({ x: cx, z: z0 + 0.1, w, d: 0.3, rot: 0, y0: 0, y1: 3 });
    solids.push({ x: x0 + 0.1, z: (z0 + z1) / 2, w: 0.3, d, rot: 0, y0: 0, y1: 3 });
    solids.push({ x: x1 - 0.1, z: (z0 + z1) / 2, w: 0.3, d, rot: 0, y0: 0, y1: 3 });
    solids.push({ x: cx, z: z1 + 0.02, w, d: 0.8, rot: 0, y0: 0, y1: 1.15 });
    platforms.push({ x: cx, z: (z0 + z1) / 2 - 0.2, w: w - 0.3, d: d - 0.6, rot: 0, top: floor });
  }

  // ───────────────────────── lanterns ─────────────────────────
  const lanternAt = (x: number, y: number, z: number) => {
    st.cyl(0.02, 0.17, 0.14, 4, IRON, x, y + 0.21, z, 0, Math.PI / 4);
    st.box(0.26, 0.05, 0.26, IRON, x, y - 0.16, z);
    glow.box(0.2, 0.27, 0.2, '', x, y, z);
    haloAt.push([x, y, z]);
  };
  const lanternPost = (x: number, z: number, ax: number, az: number) => {
    const h = 3.2;
    st.box(0.34, 0.3, 0.34, STONE, x, 0.15, z);
    st.box(0.16, h, 0.16, WOOD_DARK, x, h / 2, z);
    st.beam(V(x, h - 0.15, z), V(x + ax * 0.6, h - 0.15, z + az * 0.6), 0.09, 0.09, WOOD_DARK);
    st.beam(V(x, h - 0.7, z), V(x + ax * 0.45, h - 0.2, z + az * 0.45), 0.07, 0.07, WOOD);
    st.box(0.03, 0.22, 0.03, IRON, x + ax * 0.5, h - 0.3, z + az * 0.5);
    lanternAt(x + ax * 0.5, h - 0.62, z + az * 0.5);
    circles.push({ x, z, r: 0.2, y0: 0, y1: h });
  };
  lanternPost(-8.4, 8.4, 1, 0);
  lanternPost(0.6, 8.5, -1, 0);
  lanternPost(10.5, 8.5, -0.7, -0.7);
  lanternPost(1.3, -8.5, 0, 1);
  // hung from the awning, and from a tie beam over the hull
  st.box(0.03, 0.3, 0.03, IRON, BOOTH.x0 + 0.5, 2.55, BOOTH.z1 + 0.9);
  lanternAt(BOOTH.x0 + 0.5, 2.2, BOOTH.z1 + 0.9);
  st.box(0.03, 0.5, 0.03, IRON, SHED_X1 - 1.6, EAVE_Y - 0.4, SHED_ZS[2]);
  lanternAt(SHED_X1 - 1.6, EAVE_Y - 0.85, SHED_ZS[2]);

  // ───────────────────────── timber: seasoning stack, logs, the saw-horse ─────────────────────────
  {
    // Stickered plank stack beside the office.
    const sx = 3.5, sz = -6.8, len = 3.3;
    for (const dz of [-1.2, 0, 1.2]) st.box(2.3, 0.16, 0.2, WOOD_OLD, sx, 0.08, sz + dz);
    for (let layer = 0; layer < 5; layer++) {
      const y = 0.23 + layer * 0.24;
      const nPl = layer === 4 ? 3 : 4;
      for (let i = 0; i < nPl; i++) st.box(0.5, 0.13, len + (hash(layer, i) - 0.5) * 0.4, [WOOD_NEW, '#a98556', '#c29e6c'][(layer + i) % 3], sx - 0.84 + i * 0.56, y, sz + (hash(i, layer) - 0.5) * 0.25);
      if (layer < 4) for (const dz of [-1.2, 0, 1.2]) st.box(2.3, 0.08, 0.1, WOOD_DARK, sx, y + 0.11, sz + dz);
    }
    // a few boards leaned on the stack's end
    for (let i = 0; i < 3; i++) st.beam(V(sx - 0.7 + i * 0.6, 0.02, sz + 2.5), V(sx - 0.7 + i * 0.6, 1.7 - i * 0.12, sz + 1.72), 0.44, 0.07, [WOOD_NEW, '#a98556', '#c29e6c'][i]);
    solids.push({ x: sx, z: sz + 0.25, w: 2.5, d: len + 1.2, rot: 0, y0: 0, y1: 1.5 });

    // Round timber pile at the head of the slip.
    const lx = -9.9, lz = 6.3, ll = 3.6;
    const logCol = (_x: number, y: number) => (Math.abs(y) > ll / 2 - 0.02 ? C('#c9a877') : C(WOOD_OLD).multiplyScalar(0.92 + 0.14 * hash(Math.floor(_x * 9), 2)));
    const spots = [[-0.66, 0.34], [0, 0.34], [0.66, 0.34], [-0.33, 0.92], [0.33, 0.92]];
    spots.forEach(([dx, y], i) => st.cyl(0.33, 0.33 - 0.03 * (i % 2), ll + (i % 2) * 0.3, 7, logCol, lx + dx, y, lz + (i % 3) * 0.12, Math.PI / 2, 0, 0));
    for (const dz of [-1.2, 1.2]) for (const s of [-1, 1]) st.box(0.14, 0.8, 0.14, WOOD_DARK, lx + s * 1.06, 0.4, lz + dz);
    solids.push({ x: lx, z: lz, w: 2.3, d: ll + 0.3, rot: 0, y0: 0, y1: 1.3 });

    // Saw-horse with a log half ripped into a plank, the two-handed saw left in the cut.
    const hx = 5.2, hz = 1.9;
    for (const dx of [-1.0, 1.0]) {
      for (const s of [-1, 1]) st.beam(V(hx + dx, 0, hz + s * 0.55), V(hx + dx, 1.05, hz - s * 0.3), 0.12, 0.12, WOOD_DARK);
      st.box(0.12, 0.1, 0.7, WOOD, hx + dx, 0.35, hz);
    }
    st.cyl(0.3, 0.34, 3.3, 7, (_x, y) => (Math.abs(y) > 1.63 ? C('#c9a877') : C(WOOD_OLD).multiplyScalar(0.95 + 0.1 * hash(Math.floor(_x * 9), 5))), hx, 1.02, hz, 0, 0, Math.PI / 2);
    st.box(1.3, 0.08, 0.5, '#c9a877', hx + 1.0, 1.32, hz);
    st.box(0.05, 0.9, 0.2, '#9aa0a8', hx + 0.3, 1.45, hz, 0, 0, 0.25);
    st.box(0.07, 0.07, 0.4, WOOD_DARK, hx + 0.19, 1.9, hz);
    st.cyl(0.02, 0.75, 0.2, 7, '#dcc592', hx + 0.3, 0.1, hz + 0.15);
    st.box(2.2, 0.1, 0.4, WOOD_NEW, hx - 0.2, 0.05, hz - 1.0, 0.12);
    solids.push({ x: hx, z: hz, w: 3.4, d: 1.0, rot: 0, y0: 0, y1: 1.4 });
  }

  // ───────────────────────── spare masts and yards on racks ─────────────────────────
  {
    const rx = -10.15;
    const rackZ = [-6.6, -2.0, 2.6];
    for (const z of rackZ) {
      for (const s of [-1, 1]) st.box(0.18, 2.3, 0.18, WOOD_DARK, rx + s * 0.6, 1.15, z);
      for (const y of [0.7, 1.55]) st.box(1.6, 0.14, 0.16, WOOD_OLD, rx, y, z);
      st.box(1.5, 0.12, 0.3, STONE, rx, 0.06, z);
    }
    const spar = (x: number, y: number, r0: number, r1: number, z0: number, z1: number, tip?: string) => {
      st.rod(V(x, y, z0), V(x, y, z1), r0, r1, 7, (_x, yy) => (tip && yy > (z1 - z0) / 2 - 0.8 ? C(tip) : C(SPAR).multiplyScalar(0.94 + 0.1 * hash(Math.floor(yy * 0.8), Math.floor(x * 7)))));
    };
    spar(rx - 0.25, 0.77 + 0.24, 0.24, 0.15, -8.2, 3.9, CANVAS);
    spar(rx + 0.3, 0.77 + 0.2, 0.2, 0.13, -7.6, 3.4);
    spar(rx - 0.2, 1.62 + 0.17, 0.17, 0.1, -7.9, 2.9, RED_LEAD);
    spar(rx + 0.25, 1.62 + 0.12, 0.12, 0.08, -6.9, 3.6);
    for (const z of [-5, 0.5]) st.cyl(0.26, 0.26, 0.12, 7, IRON, rx - 0.25, 1.01, z, Math.PI / 2);
    solids.push({ x: rx, z: -2.1, w: 1.5, d: 12.4, rot: 0, y0: 0, y1: 2.3 });
  }

  // ───────────────────────── the crane (static parts) ─────────────────────────
  {
    const { x, z, tipX, tipZ, tipY } = CRANE;
    const dir = V(tipX - x, 0, tipZ - z).normalize();
    st.box(1.5, 0.5, 1.5, STONE, x, 0.25, z, Math.atan2(dir.x, dir.z));
    st.box(0.34, 5.6, 0.34, WOOD_DARK, x, 0.5 + 2.8, z, Math.atan2(dir.x, dir.z));
    const tip = V(tipX, tipY, tipZ);
    st.beam(V(x, 2.9, z), tip, 0.26, 0.3, WOOD);
    st.beam(V(x, 6.0, z), tip, 0.08, 0.08, IRON);
    st.beam(V(x, 2.0, z), V(x + dir.x * 1.3, 3.75, z + dir.z * 1.3), 0.16, 0.16, WOOD);
    st.beam(V(x - dir.x * 1.6, 0.4, z - dir.z * 1.6), V(x, 4.6, z), 0.16, 0.16, WOOD);
    st.box(0.5, 0.3, 0.5, STONE, x - dir.x * 1.7, 0.15, z - dir.z * 1.7);
    st.cyl(0.4, 0.4, 0.16, 6, TAR, x, 6.16, z);
    // winch drum and crank on the post, the fall running up to the jib head
    const side = V(-dir.z, 0, dir.x);
    st.rod(V(x, 1.2, z).addScaledVector(side, -0.45), V(x, 1.2, z).addScaledVector(side, 0.45), 0.2, 0.2, 7, ROPE);
    st.rod(V(x, 1.2, z).addScaledVector(side, 0.45), V(x, 1.2, z).addScaledVector(side, 0.62), 0.3, 0.3, 7, IRON);
    st.beam(V(x, 1.2, z).addScaledVector(side, 0.66), V(x, 1.65, z).addScaledVector(side, 0.66), 0.06, 0.06, IRON);
    st.rod(V(x + dir.x * 0.25, 1.3, z + dir.z * 0.25), tip.clone().add(V(0, 0.24, 0)), 0.03, 0.03, 4, ROPE);
    // head block
    st.box(0.3, 0.42, 0.22, WOOD_OLD, tipX, tipY - 0.26, tipZ, Math.atan2(dir.x, dir.z));
    st.rod(V(tipX, tipY - 0.26, tipZ).addScaledVector(side, -0.14), V(tipX, tipY - 0.26, tipZ).addScaledVector(side, 0.14), 0.14, 0.14, 6, BRASS);
    solids.push({ x, z, w: 1.5, d: 1.5, rot: Math.atan2(dir.x, dir.z), y0: 0, y1: 5 });
    // rope coils at its foot
    for (const [cx2, cz2, r] of [[x + 1.3, z + 1.1, 0.42], [x + 1.75, z + 0.35, 0.34]] as const) {
      st.add(new THREE.TorusGeometry(r, 0.11, 4, 8), ROPE, new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(cx2, 0.1, cz2));
      st.add(new THREE.TorusGeometry(r * 0.8, 0.1, 4, 8), ROPE, new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(cx2 + 0.03, 0.27, cz2));
    }
  }

  // ───────────────────────── tar barrels and the pitch fire ─────────────────────────
  const barrel = (x: number, z: number, open = false, h = 1.05) => {
    const pts = [new THREE.Vector2(0.34, 0), new THREE.Vector2(0.42, h * 0.33), new THREE.Vector2(0.42, h * 0.67), new THREE.Vector2(0.34, h)];
    st.add(new THREE.LatheGeometry(pts, 8), (_x, y) => (Math.abs(y - h * 0.2) < 0.06 || Math.abs(y - h * 0.8) < 0.06 ? C(IRON) : C('#3a2e26').multiplyScalar(0.9 + 0.25 * hash(Math.floor(Math.atan2(_x, 1) * 5), Math.floor(x * 3)))), new THREE.Matrix4().makeTranslation(x, 0, z));
    st.cyl(0.33, 0.33, 0.04, 8, open ? '#14110f' : '#4a3a2e', x, h - (open ? 0.1 : 0.02), z);
    circles.push({ x, z, r: 0.45, y0: 0, y1: h });
  };
  {
    barrel(9.6, 7.9);
    barrel(10.3, 7.0);
    barrel(9.3, 6.75, true);
    st.beam(V(9.3, 0.9, 6.75), V(9.62, 1.55, 6.5), 0.05, 0.05, WOOD_NEW);
    st.box(0.5, 0.1, 0.5, '#14110f', 9.75, 0.03, 6.25, 0.5); // a spill
    // fire ring, logs, tripod, pitch pot
    const { x, z } = FIRE;
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      st.box(0.34, 0.22 + 0.08 * hash(i, 8), 0.26, STONE, x + Math.sin(a) * 0.55, 0.11, z + Math.cos(a) * 0.55, a);
    }
    st.cyl(0.5, 0.5, 0.06, 7, '#2e2a28', x, 0.03, z);
    for (let i = 0; i < 3; i++) st.cyl(0.07, 0.07, 0.7, 5, '#3a2a20', x, 0.14, z, Math.PI / 2, i * 1.05, 0);
    const apex = V(x, 2.0, z);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.4;
      st.rod(V(x + Math.sin(a) * 0.85, 0, z + Math.cos(a) * 0.85), apex, 0.04, 0.035, 4, IRON);
    }
    st.box(0.03, 0.75, 0.03, IRON, x, 1.63, z);
    st.cyl(0.3, 0.24, 0.42, 7, '#1c1a1a', x, 1.05, z);
    st.cyl(0.33, 0.33, 0.05, 7, '#34302e', x, 1.27, z);
    st.cyl(0.26, 0.26, 0.02, 7, '#0c0a0a', x, 1.3, z);
    st.add(new THREE.TorusGeometry(0.26, 0.02, 3, 6, Math.PI), IRON, new THREE.Matrix4().makeTranslation(x, 1.27, z));
    // a bucket and ladle
    st.cyl(0.2, 0.15, 0.3, 7, WOOD_OLD, x - 1.0, 0.15, z + 0.7);
    st.beam(V(x - 1.0, 0.25, z + 0.7), V(x - 0.6, 0.5, z + 0.95), 0.04, 0.04, WOOD_NEW);
    circles.push({ x, z, r: 0.75, y0: 0, y1: 1.4 });
  }

  // ───────────────────────── the figurehead awaiting its ship: a heron ─────────────────────────
  {
    const fx = 9.7, fz = -0.9;
    st.box(1.1, 0.14, 1.9, WOOD_OLD, fx, 0.07, fz, -Math.PI / 4);
    // prop it leans back against
    st.xf = new THREE.Matrix4().makeRotationY(-Math.PI / 4).setPosition(fx, 0, fz);
    for (const s of [-1, 1]) st.beam(V(s * 0.35, 0.1, -0.75), V(s * 0.2, 1.25, -0.2), 0.1, 0.1, WOOD_DARK);
    st.box(0.7, 0.1, 0.14, WOOD_DARK, 0, 1.2, -0.22);
    st.xf = new THREE.Matrix4().makeRotationY(-Math.PI / 4).multiply(new THREE.Matrix4().makeRotationX(0.3)).setPosition(fx + 0.3, 0.14, fz - 0.3);
    const WHITE = '#e8e4d8', GOLD = '#e0b040';
    st.box(0.56, 0.3, 0.5, '#2c5f66', 0, 0.15, 0);       // scrolled base
    st.box(0.62, 0.08, 0.56, GOLD, 0, 0.32, 0);
    st.cyl(0.2, 0.3, 0.95, 6, WHITE, 0, 0.82, 0);        // body
    st.box(0.42, 0.44, 0.4, WHITE, 0, 1.2, 0.1, 0, -0.5); // breast
    st.rod(V(0, 1.3, 0.12), V(0, 1.78, 0.02), 0.13, 0.09, 5, WHITE);  // neck: an S
    st.rod(V(0, 1.74, 0.02), V(0, 2.12, 0.3), 0.09, 0.08, 5, WHITE);
    st.box(0.2, 0.2, 0.32, WHITE, 0, 2.14, 0.38, 0, 0.3);  // head
    st.box(0.06, 0.06, 0.34, '#2c3440', 0, 2.24, 0.2, 0, -0.35); // crest plume
    st.rod(V(0, 2.1, 0.5), V(0, 1.92, 1.05), 0.06, 0.01, 4, GOLD);  // beak
    for (const s of [-1, 1]) {
      // folded wings swept back, teal with gilded tips
      st.box(0.08, 0.95, 0.5, TEAL, s * 0.3, 0.95, -0.14, 0, 0.25, s * -0.12);
      st.box(0.07, 0.5, 0.3, '#2c5f66', s * 0.33, 0.5, -0.36, 0, 0.5, s * -0.12);
      st.box(0.09, 0.22, 0.2, GOLD, s * 0.34, 0.24, -0.52, 0, 0.5, s * -0.12);
      st.box(0.05, 0.05, 0.05, '#14110f', s * 0.1, 2.18, 0.44);
    }
    st.xf = null;
    circles.push({ x: fx + 0.1, z: fz - 0.1, r: 0.85, y0: 0, y1: 2.2 });
  }

  // ───────────────────────── sail canvas draped over a rail ─────────────────────────
  {
    const rx = 10.35, z0 = 1.2, z1 = 5.2, ry = 1.55;
    for (const z of [z0, z1]) {
      st.box(0.16, ry + 0.1, 0.16, WOOD_DARK, rx, (ry + 0.1) / 2, z);
      st.beam(V(rx - 0.5, 0, z), V(rx, 0.8, z), 0.1, 0.1, WOOD);
      st.beam(V(rx + 0.5, 0, z), V(rx, 0.8, z), 0.1, 0.1, WOOD);
    }
    st.rod(V(rx, ry, z0 - 0.3), V(rx, ry, z1 + 0.3), 0.07, 0.07, 6, SPAR);
    const pos: number[] = [];
    const cols: THREE.Color[] = [];
    const nz = 9, us = [-1.25, -0.7, -0.12, 0.12, 0.6, 0.95];
    const pt = (i: number, j: number) => {
      const z = z0 + 0.25 + (i / nz) * (z1 - z0 - 0.5), u = us[j];
      const fold = Math.sin(i * 2.1) * 0.08 * Math.min(1, Math.abs(u) * 1.5);
      const hem = j === 0 || j === us.length - 1 ? Math.sin(i * 1.7 + j) * 0.1 : 0;
      return V(rx + Math.sign(u) * (0.09 + Math.abs(u) * 0.2) + (u < 0 ? -fold : fold), ry + 0.1 - Math.max(0, Math.abs(u) - 0.12) * 1.05 + hem, z);
    };
    for (let i = 0; i < nz; i++) for (let j = 0; j < us.length - 1; j++) {
      const a = pt(i, j), b = pt(i + 1, j), c = pt(i + 1, j + 1), d = pt(i, j + 1);
      pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z);
      const base = C(CANVAS).multiplyScalar(0.86 + 0.14 * hash(i, j) + (i % 2) * 0.04);
      cols.push(base, base.clone().multiplyScalar(0.96));
    }
    ds.tris(pos, cols);
    // a bolt of canvas and a coil beneath
    st.cyl(0.22, 0.22, 1.3, 6, CANVAS, rx - 0.75, 0.22, 2.2, Math.PI / 2, 0.15, 0);
    st.add(new THREE.TorusGeometry(0.36, 0.1, 4, 8), ROPE, new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(rx - 0.8, 0.1, 4.3));
    solids.push({ x: rx, z: (z0 + z1) / 2, w: 0.9, d: z1 - z0 + 0.6, rot: 0, y0: 0, y1: 1.7 });
  }

  // An anchor leaned against the plank stack, and rope coils by the counter.
  {
    st.xf = new THREE.Matrix4().makeRotationY(0.5).multiply(new THREE.Matrix4().makeRotationX(-0.3)).setPosition(4.55, 0, -3.9);
    st.box(0.12, 1.7, 0.12, IRON, 0, 0.95, 0);
    st.box(1.1, 0.12, 0.12, WOOD_OLD, 0, 1.6, 0);
    st.box(0.6, 0.12, 0.12, IRON, -0.24, 0.22, 0, 0, 0, -0.6);
    st.box(0.6, 0.12, 0.12, IRON, 0.24, 0.22, 0, 0, 0, 0.6);
    st.add(new THREE.TorusGeometry(0.13, 0.035, 3, 6), IRON, new THREE.Matrix4().makeTranslation(0, 1.9, 0));
    st.xf = null;
    st.add(new THREE.TorusGeometry(0.36, 0.11, 4, 8), ROPE, new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(10.2, 0.1, -3.9));
    st.add(new THREE.TorusGeometry(0.3, 0.1, 4, 8), ROPE, new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(10.2, 0.28, -3.9));
  }

  // Pennant staff on the harbour end of the ridge.
  const ridgeX = (SHED_X0 + SHED_X1) / 2, pennZ = SHED_ZS[3] + 0.6;
  st.cyl(0.04, 0.06, 1.8, 5, WOOD_DARK, ridgeX, RIDGE_Y + 1.3, pennZ);
  st.cyl(0.08, 0.08, 0.08, 5, BRASS, ridgeX, RIDGE_Y + 2.22, pennZ);

  // ───────────────────────── materials and static meshes ─────────────────────────
  const matStatic = toonMaterial({ vertexColors: true });
  const matShell = toonMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const matGlow = new THREE.MeshBasicMaterial({ color: GLOW });
  const matHalo = glowMaterial('#ffb766');
  const matFlame = new THREE.MeshBasicMaterial({ color: '#ff9a3a' });
  const matFlameCore = new THREE.MeshBasicMaterial({ color: '#ffe08a' });
  const matSmoke = new THREE.MeshBasicMaterial({ color: '#4a4642', transparent: true, opacity: 0.5, depthWrite: false });
  group.add(st.mesh(matStatic), ds.mesh(matShell), glow.mesh(matGlow));
  const haloMesh = new THREE.Group();
  for (const [x, y, z] of haloAt) { const s = glowSprite(matHalo, 2.2); s.position.set(x, y, z); haloMesh.add(s); }
  haloMesh.visible = false;
  group.add(haloMesh);

  // ───────────────────────── moving parts ─────────────────────────
  // The crane's load: a roped crate that swings a little from the head block.
  const load = new THREE.Group();
  load.position.set(CRANE.tipX, CRANE.tipY - 0.45, CRANE.tipZ);
  {
    const b = new Bag();
    const drop = 2.0;
    b.rod(V(0, 0, 0), V(0, -drop, 0), 0.035, 0.035, 4, ROPE);
    b.box(0.2, 0.3, 0.14, WOOD_OLD, 0, -drop + 0.6, 0);
    b.cyl(0.02, 0.09, 0.18, 4, IRON, 0, -drop + 0.36, 0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.rod(V(0, -drop + 0.3, 0), V(sx * 0.48, -drop - 0.3, sz * 0.48), 0.025, 0.025, 3, ROPE);
    b.box(0.96, 0.86, 0.96, (x, y, z) => C(WOOD).multiplyScalar(0.9 + 0.2 * hash(Math.floor(y * 4.5) + (Math.abs(x) > Math.abs(z) ? 7 : 0), 3)), 0, -drop - 0.75, 0, 0.3, 0, 0, [1, 4, 1]);
    for (const y of [-0.34, 0.34]) b.box(1.04, 0.12, 1.04, WOOD_DARK, 0, -drop - 0.75 + y, 0, 0.3);
    b.box(0.5, 0.3, 0.02, TEAL, 0.14, -drop - 0.75, 0.47, 0.3);
    load.add(b.mesh(matStatic));
  }
  group.add(load);

  // Flames under the pitch pot.
  const flames: THREE.Mesh[] = [];
  {
    const outer = new THREE.ConeGeometry(0.26, 0.75, 5);
    outer.translate(0, 0.375, 0);
    const inner = new THREE.ConeGeometry(0.13, 0.5, 4);
    inner.translate(0, 0.25, 0);
    const defs: [THREE.BufferGeometry, THREE.Material, number, number][] = [[outer, matFlame, -0.1, 0.05], [outer, matFlame, 0.14, -0.08], [inner, matFlameCore, 0.02, 0.0]];
    for (const [g, m, dx, dz] of defs) {
      const f = new THREE.Mesh(g, m);
      f.position.set(FIRE.x + dx, 0.12, FIRE.z + dz);
      flames.push(f);
      group.add(f);
    }
  }
  // Tar smoke: a few dark puffs that rise, swell and thin away.
  const puffs: THREE.Mesh[] = [];
  {
    const g = new THREE.IcosahedronGeometry(0.4, 0);
    for (let i = 0; i < 5; i++) {
      const p = new THREE.Mesh(g, matSmoke);
      puffs.push(p);
      group.add(p);
    }
  }
  const fireLight = new THREE.PointLight('#ff9a4a', 0, 11, 1.6);
  fireLight.position.set(FIRE.x, 1.0, FIRE.z);
  group.add(fireLight);

  // The yard pennant.
  const pennant = new THREE.Group();
  pennant.position.set(ridgeX, RIDGE_Y + 1.9, pennZ);
  {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.28, 0, 0, -0.28, 0, 0.8, 0.12, 0, 0, -0.28, 0, 0.8, -0.12, 0, 0.8, 0.12, 0, 0.8, 0.12, 0, 0.8, -0.12, 0, 1.6, 0, 0], 3));
    const teal = C(TEAL), cream = C(CANVAS);
    const cols: number[] = [];
    for (const c of [teal, teal, teal, teal, teal, teal, cream, cream, cream]) cols.push(c.r, c.g, c.b);
    g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    g.computeVertexNormals();
    pennant.add(new THREE.Mesh(g, matShell));
  }
  group.add(pennant);

  // ───────────────────────── spots ─────────────────────────
  const boothCx = (BOOTH.x0 + BOOTH.x1) / 2;
  const spots: HubPiece['spots'] = [
    { id: 'npc:shipwright', x: boothCx, y: BOOTH.floor, z: BOOTH.z1 - 0.95, facing: Math.PI },
    { id: 'use:repair', x: boothCx, y: 0, z: BOOTH.z1 + 1.35, facing: 0 },
    { id: 'npc:apprentice', x: -0.75, y: 0, z: -1.4, facing: Math.PI / 2 },
    { id: 'dock:ship', x: HX, y: -SLIP_DROP, z: SLIP_Z1 + 7, facing: 0 },
  ];

  const glowDay = new THREE.Color(GLOW).multiplyScalar(0.72), glowNight = new THREE.Color('#fff0b0');
  return {
    lanterns: haloAt.map(([x, y, z]) => ({ x, y, z })),
    group, solids, circles, platforms, spots,
    footprint: { w: W, d: D },
    update(_dt, time, night) {
      const flick = 0.85 + 0.1 * Math.sin(time * 9.1) + 0.05 * Math.sin(time * 23.7);
      matGlow.color.copy(glowDay).lerp(glowNight, night).multiplyScalar(0.94 + 0.06 * Math.sin(time * 6.3));
      matHalo.opacity = 0.7 * night * flick;
      haloMesh.visible = night > 0.02;
      fireLight.intensity = (0.4 + 2.2 * night) * flick * 6;
      for (let i = 0; i < flames.length; i++) {
        const f = flames[i];
        f.scale.y = 0.8 + 0.3 * Math.sin(time * (7 + i * 2.3) + i * 1.7) + 0.12 * Math.sin(time * 17.3 + i);
        f.scale.x = f.scale.z = 0.9 + 0.14 * Math.sin(time * (5.1 + i) + i * 2.2);
        f.rotation.y = time * (1.3 + i * 0.4);
      }
      for (let i = 0; i < puffs.length; i++) {
        const t = (time * 0.16 + i / puffs.length) % 1;
        const p = puffs[i];
        p.position.set(FIRE.x + t * 1.6 + 0.18 * Math.sin(time * 0.9 + i * 2.1), 1.5 + t * 4.2, FIRE.z - t * 0.7 + 0.15 * Math.cos(time * 0.7 + i));
        p.scale.setScalar(Math.sin(Math.PI * Math.min(1, t * 1.15)) * (0.5 + t * 0.9) + 0.001);
        p.rotation.y = time * 0.4 + i;
      }
      load.rotation.z = 0.055 * Math.sin(time * 0.9);
      load.rotation.x = 0.04 * Math.sin(time * 0.73 + 1.3);
      load.rotation.y = 0.12 * Math.sin(time * 0.31);
      pennant.rotation.y = -0.5 + 0.3 * Math.sin(time * 1.7) + 0.12 * Math.sin(time * 4.3);
      pennant.rotation.z = 0.06 * Math.sin(time * 3.1);
    },
  };
}

const kit: HubKit = { name: 'shipwright', pieces: { shipwright: build } };
export default kit;
