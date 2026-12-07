import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toonMaterial } from '../../../render/materials';
import { surfaceMaterial } from '../../../render/surfaces';
import { paint } from '../../../entities/creatures';
import { glowMaterial, glowSprite, lightPool } from '../glow';
import type { HubKit, HubPiece } from '../types';

/**
 * The Gilded Gull: Tidehaven's two-storey harbour tavern. A timber-framed hall on a stone
 * plinth with a steep tiled roof and a fieldstone chimney on the east gable. Inside: a long
 * bar under a gallery on the west side, a stair along the back wall, a hearth on the east
 * wall, a corner stage, round tables and the rumour board.
 *
 * Local space: front door faces +Z, the hall is 16 m (X) by 12 m (Z), ground at y = 0.
 */

// ───────────────────────── dimensions ─────────────────────────
const HX = 8, HZ = 6;          // outer half-extents of the walls
const WT = 0.3;                // wall thickness
const FLOOR = 0.2;             // ground-floor plank height
const GAL = 4.0;               // gallery floor height
const GAL_X = -3.8;            // gallery's open edge
const EAVE = 6.4;              // top of the walls
const RIDGE = EAVE + HZ;       // 45° roof
const STAIR_N = 13, STAIR_RUN = 0.42, STAIR_RISE = (GAL - FLOOR) / STAIR_N;
const STAIR_X0 = GAL_X + STAIR_N * STAIR_RUN; // foot of the stair
const STAIR_Z0 = -HZ + WT, STAIR_Z1 = -4.5;

// ───────────────────────── palette ─────────────────────────
const C = {
  plaster: '#efe2c4', plasterIn: '#dcc9a2',
  timber: '#6a4a30', timberDark: '#4e3724', wood: '#8a6a44', woodLight: '#a5814f', plank: '#94744a',
  stone: '#8f9094', stoneDark: '#6f7178', soot: '#2a2420',
  roof: '#b5563a', roofDark: '#8e3f2c',
  brass: '#d9b25a', gold: '#f0c443', iron: '#3a3a40',
  teal: '#2f6f78', tealDark: '#1f4f5a', red: '#a83a34', redDark: '#7f2a2a',
  leaf: '#5f9a48', soil: '#4a3626', cork: '#b98c5a', paper: '#f1e6c8',
  lamp: '#ffd27a', ember: '#ff7a2a', glass: '#ffffff',
};

// ───────────────────────── tiny geometry kit ─────────────────────────
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ID = new THREE.Matrix4();
const mat4 = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(1, 1, 1));

type Col = string | THREE.Color;
const col = (c: Col) => (typeof c === 'string' ? new THREE.Color(c) : c);

/** Collects painted geometry destined for one mesh. */
class Bin {
  geos: THREE.BufferGeometry[] = [];
  private rand: () => number;
  constructor(seed: number) { this.rand = rng(seed); }
  /** The colour, nudged lighter or darker so neighbouring planks and stones differ. */
  jit(c: Col, amt = 0.07): THREE.Color {
    return col(c).clone().offsetHSL((this.rand() - 0.5) * 0.012, 0, (this.rand() - 0.5) * amt);
  }
  r(a = 0, b = 1) { return a + (b - a) * this.rand(); }
  add(g: THREE.BufferGeometry, c: Col | ((x: number, y: number, z: number) => THREE.Color), m: THREE.Matrix4 = ID) {
    const p = paint(g, typeof c === 'function' ? c : col(c));
    p.applyMatrix4(m);
    this.geos.push(p);
  }
  /** A box given by its bounds, in the space of m. */
  bb(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, c: Col | ((x: number, y: number, z: number) => THREE.Color), m: THREE.Matrix4 = ID) {
    const g = new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    this.add(g, c, m);
  }
  /** A box by centre and size with a rotation. */
  box(w: number, h: number, d: number, x: number, y: number, z: number, c: Col, rx = 0, ry = 0, rz = 0, m: THREE.Matrix4 = ID) {
    this.add(new THREE.BoxGeometry(w, h, d), c, new THREE.Matrix4().multiplyMatrices(m, mat4(x, y, z, rx, ry, rz)));
  }
  /** An upright cylinder standing on y. */
  cyl(rTop: number, rBot: number, h: number, seg: number, x: number, y: number, z: number, c: Col | ((x: number, y: number, z: number) => THREE.Color), m: THREE.Matrix4 = ID) {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, seg);
    g.translate(0, h / 2, 0);
    this.add(g, c, new THREE.Matrix4().multiplyMatrices(m, mat4(x, y, z)));
  }
  /** A convex polygon as a fan; winding is fixed up so it faces along n. */
  poly(pts: THREE.Vector3[], n: THREE.Vector3, c: Col, m: THREE.Matrix4 = ID) {
    const arr: number[] = [];
    const ab = new THREE.Vector3(), ac = new THREE.Vector3();
    for (let k = 1; k < pts.length - 1; k++) {
      let a = pts[0], b = pts[k], d = pts[k + 1];
      ab.subVectors(b, a); ac.subVectors(d, a);
      if (ab.cross(ac).dot(n) < 0) { const t = b; b = d; d = t; }
      arr.push(a.x, a.y, a.z, b.x, b.y, b.z, d.x, d.y, d.z);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(arr), 3));
    this.add(g, c, m);
  }
  mesh(material: THREE.Material, name: string): THREE.Mesh {
    const g = mergeGeometries(this.geos, false)!;
    for (const x of this.geos) x.dispose();
    const mesh = new THREE.Mesh(g, material);
    mesh.name = name;
    return mesh;
  }
}

/** Yaw that looks from (x, z) toward (tx, tz) in the player's convention. */
const look = (x: number, z: number, tx: number, tz: number) => Math.atan2(-(tx - x), -(tz - z));

// Wall faces: local x runs along the wall (a), y is up, +z points outdoors, z = 0 is the outer face.
const FACE = {
  front: mat4(0, 0, HZ),                                             // a = x
  back: new THREE.Matrix4().multiplyMatrices(mat4(0, 0, 0, 0, Math.PI), mat4(0, 0, HZ)),       // a = -x
  right: new THREE.Matrix4().multiplyMatrices(mat4(0, 0, 0, 0, Math.PI / 2), mat4(0, 0, HX)),  // a = -z
  left: new THREE.Matrix4().multiplyMatrices(mat4(0, 0, 0, 0, -Math.PI / 2), mat4(0, 0, HX)),  // a = z
};
interface Hole { a0: number; a1: number; y0: number; y1: number }

function buildTavern(): HubPiece {
  const main = new Bin(11);    // everything static and lit
  const roof = new Bin(23);    // roof, kept apart so the game can hide it if it wants to
  const glass = new Bin(37);   // window panes (glow at night)
  const glow = new Bin(41);    // lantern and candle flames, embers
  const R = rng(97);

  const solids: HubPiece['solids'] = [];
  const circles: HubPiece['circles'] = [];
  const platforms: HubPiece['platforms'] = [];
  const spots: HubPiece['spots'] = [];
  const solid = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number) =>
    solids.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: Math.abs(x1 - x0), d: Math.abs(z1 - z0), rot: 0, y0, y1 });
  const plat = (x0: number, x1: number, z0: number, z1: number, top: number) =>
    platforms.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: Math.abs(x1 - x0), d: Math.abs(z1 - z0), rot: 0, top });

  // ───────────────────────── walls ─────────────────────────
  const plasterFn = (_x: number, _y: number, z: number) => (z < -WT / 2 ? cPlasterIn : cPlaster);
  const cPlaster = new THREE.Color(C.plaster), cPlasterIn = new THREE.Color(C.plasterIn);

  /** A wall slab on a face, with rectangular holes left open. */
  function wall(m: THREE.Matrix4, len: number, holes: Hole[]) {
    const cuts = [-len / 2, len / 2];
    for (const h of holes) cuts.push(h.a0, h.a1);
    cuts.sort((p, q) => p - q);
    for (let k = 0; k < cuts.length - 1; k++) {
      const a0 = cuts[k], a1 = cuts[k + 1];
      if (a1 - a0 < 1e-4) continue;
      const here = holes.filter((h) => h.a0 <= a0 + 1e-4 && h.a1 >= a1 - 1e-4).sort((p, q) => p.y0 - q.y0);
      let y = 0;
      for (const h of here) {
        if (h.y0 > y + 1e-4) main.bb(a0, a1, y, h.y0, -WT, 0, plasterFn, m);
        y = h.y1;
      }
      if (y < EAVE) main.bb(a0, a1, y, EAVE, -WT, 0, plasterFn, m);
    }
  }
  /** A timber on the outside of a face. */
  const beam = (m: THREE.Matrix4, a0: number, a1: number, y0: number, y1: number, c: Col = C.timber, out = 0.09) =>
    main.bb(a0, a1, y0, y1, -0.02, out, main.jit(c, 0.05), m);
  /** A timber on the inside of a face. */
  const beamIn = (m: THREE.Matrix4, a0: number, a1: number, y0: number, y1: number, c: Col = C.timber, out = 0.1) =>
    main.bb(a0, a1, y0, y1, -WT - out, -WT + 0.02, main.jit(c, 0.05), m);
  /** A diagonal brace on the outside of a face. */
  const brace = (m: THREE.Matrix4, a0: number, y0: number, a1: number, y1: number, w = 0.22, z = 0.04, c: Col = C.timber) =>
    main.box(Math.hypot(a1 - a0, y1 - y0), w, 0.1, (a0 + a1) / 2, (y0 + y1) / 2, z, main.jit(c, 0.05), 0, 0, Math.atan2(y1 - y0, a1 - a0), m);

  interface WinOpt { box?: boolean; shutters?: boolean }
  const FLOWERS = ['#e2574c', '#f2c14e', '#e88bb0', '#f4f1e6', '#d9482f'];
  function windowAt(m: THREE.Matrix4, h: Hole, o: WinOpt = {}) {
    const w = h.a1 - h.a0;
    // Pane, set in the middle of the wall so it shows from both sides.
    glass.bb(h.a0, h.a1, h.y0, h.y1, -WT / 2 - 0.02, -WT / 2 + 0.02, glass.jit(C.glass, 0.1), m);
    // Frame outside and in.
    beam(m, h.a0 - 0.14, h.a1 + 0.14, h.y1, h.y1 + 0.16, C.timberDark, 0.12);
    beam(m, h.a0 - 0.2, h.a1 + 0.2, h.y0 - 0.14, h.y0, C.timberDark, 0.16);
    beam(m, h.a0 - 0.14, h.a0, h.y0, h.y1, C.timberDark, 0.12);
    beam(m, h.a1, h.a1 + 0.14, h.y0, h.y1, C.timberDark, 0.12);
    beamIn(m, h.a0 - 0.1, h.a1 + 0.1, h.y0 - 0.1, h.y0, C.timberDark, 0.12);
    // Mullions: a cross through the wall thickness.
    const my = (h.y0 + h.y1) / 2;
    main.bb(h.a0, h.a1, my - 0.04, my + 0.04, -WT + 0.04, -0.04, C.timberDark, m);
    for (let k = 1; k < (w > 2 ? 3 : 2); k++) {
      const a = h.a0 + (w * k) / (w > 2 ? 3 : 2);
      main.bb(a - 0.04, a + 0.04, h.y0, h.y1, -WT + 0.04, -0.04, C.timberDark, m);
    }
    if (o.shutters) {
      for (const s of [-1, 1]) {
        const a = s < 0 ? h.a0 - 0.14 - 0.5 : h.a1 + 0.14;
        main.bb(a, a + 0.5, h.y0 - 0.02, h.y1 + 0.04, 0.02, 0.1, main.jit(C.teal, 0.05), m);
        main.bb(a + 0.04, a + 0.46, my - 0.05, my + 0.05, 0.1, 0.13, C.tealDark, m);
      }
    }
    if (o.box) {
      const y = h.y0 - 0.14;
      main.bb(h.a0 - 0.1, h.a1 + 0.1, y - 0.3, y, 0.1, 0.46, main.jit(C.wood, 0.05), m);
      main.bb(h.a0 - 0.04, h.a1 + 0.04, y - 0.02, y + 0.1, 0.14, 0.42, main.jit(C.leaf, 0.08), m);
      const n = Math.max(3, Math.round(w / 0.45));
      for (let k = 0; k < n; k++) {
        const a = h.a0 + ((k + 0.5) / n) * w + main.r(-0.05, 0.05);
        const s = main.r(0.15, 0.22);
        main.box(s, s, s, a, y + 0.1 + main.r(0.04, 0.16), main.r(0.2, 0.38), FLOWERS[Math.floor(main.r() * FLOWERS.length)], main.r(0, 1), main.r(0, 1), 0, m);
      }
    }
  }

  const DOOR: Hole = { a0: -1.2, a1: 1.2, y0: 0, y1: 3.0 };
  const up = (a: number, w = 1.8): Hole => ({ a0: a - w / 2, a1: a + w / 2, y0: 4.8, y1: 6.0 });
  const low = (a: number, w = 2.2): Hole => ({ a0: a - w / 2, a1: a + w / 2, y0: 1.3, y1: 2.9 });

  const frontLow = [low(-4.5), low(4.5)], frontUp = [up(-4.5), up(4.5)], frontMid = up(0);
  const backUp = [up(5.6), up(0), up(-5.6)];
  const leftLow = [low(4.65, 1.4)], leftUp = [up(-3), up(3)];
  const rightLow = [low(-3.8, 1.6), low(3.8, 1.6)], rightUp = [up(-3.8, 1.6), up(3.8, 1.6)];

  wall(FACE.front, 2 * HX, [DOOR, ...frontLow, ...frontUp, frontMid]);
  windowAt(FACE.front, frontMid, { shutters: true });
  wall(FACE.back, 2 * HX, backUp);
  wall(FACE.left, 2 * HZ - 2 * WT, [...leftLow, ...leftUp]);
  wall(FACE.right, 2 * HZ - 2 * WT, [...rightLow, ...rightUp]);
  for (const h of frontLow) windowAt(FACE.front, h, { box: true });
  for (const h of frontUp) windowAt(FACE.front, h, { box: true, shutters: true });
  for (const h of backUp) windowAt(FACE.back, h, { shutters: true });
  for (const h of leftLow) windowAt(FACE.left, h, { box: true });
  for (const h of leftUp) windowAt(FACE.left, h, { box: true, shutters: true });
  for (const h of rightLow) windowAt(FACE.right, h, { box: true });
  for (const h of rightUp) windowAt(FACE.right, h, { shutters: true });

  // Gables: one triangle outside, one inside.
  for (const s of [-1, 1]) {
    const tri = (x: number) => [new THREE.Vector3(x, EAVE, -HZ), new THREE.Vector3(x, EAVE, HZ), new THREE.Vector3(x, RIDGE, 0)];
    main.poly(tri(s * HX), new THREE.Vector3(s, 0, 0), C.plaster);
    main.poly(tri(s * (HX - WT)), new THREE.Vector3(-s, 0, 0), C.plasterIn);
  }

  // Timber frame, stone plinth.
  const frame = (m: THREE.Matrix4, len: number, studs: number[], door = false) => {
    const h = len / 2;
    if (door) {
      for (const s of [-1, 1]) {
        main.bb(s * 1.5, s * h, 0, 0.62, -0.02, 0.12, main.jit(C.stone), m);
        beam(m, Math.min(s * 1.5, s * h), Math.max(s * 1.5, s * h), 0.62, 0.8);
      }
    } else {
      for (let k = 0; k < 4; k++) main.bb(-h + (k * len) / 4, -h + ((k + 1) * len) / 4, 0, 0.62, -0.02, 0.12, main.jit(C.stone), m);
      beam(m, -h, h, 0.62, 0.8);
    }
    beam(m, -h, h, 3.84, 4.2, C.timber, 0.12);
    beam(m, -h, h, 6.14, EAVE, C.timberDark, 0.12);
    for (const s of [-1, 1]) {
      beam(m, Math.min(s * h, s * (h - 0.42)), Math.max(s * h, s * (h - 0.42)), 0, EAVE, C.timber, 0.13);
      brace(m, s * (h - 0.42), 5.2, s * (h - 1.5), 6.14);
      brace(m, s * (h - 0.42), 2.9, s * (h - 1.5), 3.84);
    }
    for (const a of studs) { beam(m, a - 0.12, a + 0.12, 0.8, 3.84); beam(m, a - 0.12, a + 0.12, 4.2, 6.14); }
  };
  frame(FACE.front, 2 * HX + 0.2, [-2.6, 2.6, -6.5, 6.5], true);
  frame(FACE.back, 2 * HX + 0.2, [-2.8, 2.8]);
  frame(FACE.left, 2 * HZ + 0.2, [0, -1.2, 1.2]);
  frame(FACE.right, 2 * HZ + 0.2, [-2, 2]);
  // Saltire braces on the blank back wall and under the left windows.
  for (const a of [-5.4, -1.4, 1.4, 5.4]) { brace(FACE.back, a - 1.2, 0.9, a + 1.2, 3.8, 0.2); brace(FACE.back, a + 1.2, 0.9, a - 1.2, 3.8, 0.2, 0.05); }
  for (const a of [-3.6, 3.6]) { brace(FACE.back, a - 0.9, 0.9, a - 0.9, 3.84, 0.2); }
  for (const a of [-3.3, 2.4]) { brace(FACE.left, a - 1.1, 0.9, a + 1.1, 3.8, 0.2); brace(FACE.left, a + 1.1, 0.9, a - 1.1, 3.8, 0.2, 0.05); }
  // Gable timbers.
  for (const f of [FACE.left, FACE.right]) {
    beam(f, -3.3, 3.3, 9.0, 9.26);
    beam(f, -0.14, 0.14, EAVE, RIDGE - 0.3);
    for (const s of [-1, 1]) {
      beam(f, s * 3 - 0.12, s * 3 + 0.12, EAVE, 9.0);
      brace(f, s * 0.14, 8.9, s * 2.9, 6.6, 0.2);
    }
  }
  // Round attic window in the west gable.
  {
    const g = new THREE.CylinderGeometry(0.62, 0.62, 0.36, 8);
    g.rotateZ(Math.PI / 2);
    glass.add(g, C.glass, mat4(-HX + 0.15, 10.3, 0));
    const t = new THREE.TorusGeometry(0.66, 0.1, 4, 8);
    t.rotateY(Math.PI / 2);
    main.add(t, C.timberDark, mat4(-HX - 0.04, 10.3, 0));
    main.bb(-0.66, 0.66, 10.26, 10.34, -0.05, 0.05, C.timberDark, mat4(-HX - 0.02, 0, 0, 0, Math.PI / 2));
  }
  // Door frame and the two leaves, propped open into the hall.
  for (const s of [-1, 1]) beam(FACE.front, Math.min(s * 1.2, s * 1.5), Math.max(s * 1.2, s * 1.5), 0, 3.0, C.timberDark, 0.16);
  beam(FACE.front, -1.62, 1.62, 3.0, 3.34, C.timberDark, 0.18);
  for (const s of [-1, 1]) {
    const leaf = mat4(s * 1.2, 0, HZ - WT, 0, s * -0.22);
    main.bb(-0.05, 0.05, FLOOR, 2.98, -1.16, 0, main.jit(C.teal, 0.04), leaf);
    main.bb(-0.08, 0.08, 0.9, 1.02, -1.14, -0.02, C.iron, leaf);
    main.bb(-0.08, 0.08, 2.2, 2.32, -1.14, -0.02, C.iron, leaf);
    main.bb(-0.1, 0.1, 1.5, 1.62, -1.08, -0.96, C.brass, leaf);
  }

  // Wall colliders: the doorway stays open.
  solid(-HX, -HX + WT, -HZ, HZ, 0, RIDGE);
  solid(HX - WT, HX, -HZ, HZ, 0, RIDGE);
  solid(-HX, HX, -HZ, -HZ + WT, 0, RIDGE);
  solid(-HX, DOOR.a0, HZ - WT, HZ, 0, EAVE);
  solid(DOOR.a1, HX, HZ - WT, HZ, 0, EAVE);

  // ───────────────────────── floors ─────────────────────────
  const IX = HX - WT, IZ = HZ - WT;
  {
    const n = 13, w = (2 * IZ) / n;
    for (let k = 0; k < n; k++) main.bb(-IX, IX, 0, FLOOR, -IZ + k * w, -IZ + (k + 1) * w, main.jit(C.plank, 0.09));
    main.bb(DOOR.a0, DOOR.a1, 0, FLOOR, IZ, HZ + 0.02, C.timberDark); // threshold
    plat(-IX, IX, -IZ, HZ + 0.1, FLOOR);
  }

  // Porch: a stone step, a plank deck, two posts and a tiled canopy.
  const PZ = HZ + 1.75, PX = 2.75;
  main.bb(-PX - 0.25, PX + 0.25, 0, 0.1, HZ, PZ + 0.45, main.jit(C.stone));
  for (let k = 0; k < 5; k++) main.bb(-PX, PX, 0.1, FLOOR, HZ + (k * (PZ - HZ)) / 5, HZ + ((k + 1) * (PZ - HZ)) / 5, main.jit(C.plank, 0.09));
  plat(-PX - 0.25, PX + 0.25, HZ, PZ + 0.45, 0.1);
  plat(-PX, PX, HZ, PZ, FLOOR);
  for (const s of [-1, 1]) {
    main.bb(s * 2.5 - 0.13, s * 2.5 + 0.13, FLOOR, 3.5, PZ - 0.36, PZ - 0.1, main.jit(C.timber, 0.05));
    main.bb(s * 2.5 - 0.2, s * 2.5 + 0.2, FLOOR, 0.5, PZ - 0.43, PZ - 0.03, C.timberDark);
    main.box(0.9, 0.16, 0.16, s * 2.1, 3.2, PZ - 0.23, C.timber, 0, 0, s * -0.8);
    circles.push({ x: s * 2.5, z: PZ - 0.23, r: 0.2, y0: 0, y1: 3.5 });
  }
  main.bb(-PX - 0.1, PX + 0.1, 3.44, 3.68, PZ - 0.38, PZ - 0.08, C.timberDark);
  {
    // Canopy: three tile courses leaning on the wall.
    const run = PZ + 0.3 - HZ, drop = 0.7, len = Math.hypot(run, drop), ang = Math.atan2(drop, run);
    const cm = mat4(0, 4.32, HZ + 0.1, ang);
    main.bb(-PX - 0.3, PX + 0.3, -0.12, 0, 0, len, C.timberDark, cm);
    for (let k = 0; k < 3; k++) {
      const km = new THREE.Matrix4().multiplyMatrices(cm, mat4(0, 0, (k * len) / 3, -0.1));
      for (let j = 0; j < 4; j++) {
        const x0 = -PX - 0.36 + (j * (2 * PX + 0.72)) / 4;
        roof.bb(x0, x0 + (2 * PX + 0.72) / 4, 0, 0.12, -0.05, len / 3 + 0.04, roof.jit(C.roof, 0.1), km);
      }
    }
  }

  // ───────────────────────── roof ─────────────────────────
  {
    const OVX = HX + 0.6, slopeLen = (HZ + 0.75) * Math.SQRT2, K = 8, L = slopeLen / K;
    for (const s of [0, 1]) {
      // Slope space: x along the ridge, z down the slope from the ridge, y out of the roof.
      const S = new THREE.Matrix4().multiplyMatrices(mat4(0, RIDGE, 0, 0, s * Math.PI), mat4(0, 0, 0, Math.PI / 4));
      roof.bb(-OVX, OVX, 0, 0.14, 0, slopeLen, C.timberDark, S);
      for (const e of [-1, 1]) roof.bb(e * OVX - 0.1, e * OVX + 0.1, -0.22, 0.34, 0, slopeLen + 0.05, C.timberDark, S);
      for (let k = 0; k < K; k++) {
        const km = new THREE.Matrix4().multiplyMatrices(S, mat4(0, 0.13, k * L, -0.085));
        const n = 7, w = (2 * OVX - 0.16) / n, half = k % 2 === 1;
        for (let j = 0; j < (half ? n + 1 : n); j++) {
          let x0 = -OVX + 0.08 + (half ? j - 0.5 : j) * w, x1 = x0 + w;
          x0 = Math.max(x0, -OVX + 0.08); x1 = Math.min(x1, OVX - 0.08);
          roof.bb(x0, x1, 0, roof.r(0.11, 0.16), -0.12, L + (k === K - 1 ? 0.12 : 0), roof.jit(roof.r() < 0.12 ? C.roofDark : C.roof, 0.1), km);
        }
      }
    }
    // Ridge tiles.
    for (let j = 0; j < 9; j++) {
      const w = (2 * OVX) / 9;
      roof.box(w - 0.04, 0.5, 0.5, -OVX + (j + 0.5) * w, RIDGE + 0.2, 0, roof.jit(C.roofDark, 0.08), Math.PI / 4);
    }
  }

  // ───────────────────────── chimney and hearth (east wall) ─────────────────────────
  {
    // Outside stack, stepping in as it rises.
    const stage = (x0: number, x1: number, zh: number, y0: number, y1: number, rows: number) => {
      for (let k = 0; k < rows; k++) {
        const ya = y0 + ((y1 - y0) * k) / rows, yb = y0 + ((y1 - y0) * (k + 1)) / rows;
        const cut = (k % 2 ? 0.3 : -0.25) * zh;
        main.bb(x0, x1, ya, yb, -zh, cut, main.jit(C.stone, 0.1));
        main.bb(x0, x1, ya, yb, cut, zh, main.jit(C.stone, 0.1));
      }
    };
    stage(HX - 0.02, HX + 0.8, 1.35, 0, 6.6, 6);
    stage(HX - 0.02, HX + 0.75, 1.1, 6.6, 7.5, 1);
    stage(HX - 0.3, HX + 0.7, 0.8, 7.5, RIDGE + 1.5, 6);
    main.bb(HX - 0.42, HX + 0.82, RIDGE + 1.5, RIDGE + 1.75, -0.92, 0.92, C.stoneDark);
    for (const z of [-0.4, 0.4]) main.cyl(0.19, 0.24, 0.5, 6, HX + 0.2, RIDGE + 1.75, z, C.roofDark);
    solid(HX, HX + 0.8, -1.35, 1.35, 0, RIDGE);

    // Inside: piers, lintel, mantel, breast.
    const xi = IX;
    for (const s of [-1, 1]) {
      for (let k = 0; k < 3; k++) main.bb(xi - 1.0, xi, FLOOR + k * 0.55, FLOOR + (k + 1) * 0.55, s * 1.05, s * 1.75, main.jit(C.stone, 0.1));
    }
    for (let k = 0; k < 3; k++) main.bb(xi - 1.0, xi, 1.85, 2.6, -1.75 + (k * 3.5) / 3, -1.75 + ((k + 1) * 3.5) / 3, main.jit(C.stone, 0.1));
    main.bb(xi - 1.2, xi, 2.6, 2.82, -1.95, 1.95, C.timberDark);          // mantel
    for (let k = 0; k < 5; k++) main.bb(xi - 0.8, xi, 2.82 + k * 1.65, 2.82 + (k + 1) * 1.65, -1.15, 1.15, main.jit(C.stone, 0.08));
    main.bb(xi - 0.12, xi, FLOOR, 1.85, -1.05, 1.05, C.soot);               // fire back
    main.bb(xi - 1.0, xi - 0.1, FLOOR, FLOOR + 0.06, -1.05, 1.05, C.soot);  // ash bed
    main.bb(xi - 1.6, xi, FLOOR, FLOOR + 0.15, -2.0, 2.0, main.jit(C.stoneDark)); // hearth slab
    plat(xi - 1.6, xi, -2.0, 2.0, FLOOR + 0.15);
    solid(xi - 1.0, xi, -1.75, 1.75, 0, RIDGE);
    // Logs and embers.
    main.box(1.1, 0.2, 0.2, xi - 0.55, FLOOR + 0.2, 0.05, C.timberDark, 0, Math.PI / 2 + 0.25, 0);
    main.box(1.0, 0.18, 0.18, xi - 0.5, FLOOR + 0.2, -0.1, C.timber, 0, Math.PI / 2 - 0.3, 0);
    main.box(0.9, 0.18, 0.18, xi - 0.5, FLOOR + 0.36, 0, C.timberDark, 0.2, Math.PI / 2, 0);
    glow.box(0.5, 0.08, 0.9, xi - 0.5, FLOOR + 0.1, 0, C.ember);
    // Glowing coals heaped round the logs.
    for (let k = 0; k < 14; k++) {
      const s2 = 0.07 + R() * 0.07;
      glow.box(s2, s2 * 0.7, s2, xi - 0.75 + R() * 0.5, FLOOR + 0.1 + s2 * 0.3, (R() - 0.5) * 1.0, k % 3 ? C.ember : '#ffb040', R() * 3, R() * 3, 0);
    }
    // Things on the mantel and a ship's wheel above it.
    main.cyl(0.1, 0.13, 0.3, 5, xi - 0.6, 2.82, -1.4, C.brass);
    main.cyl(0.07, 0.12, 0.42, 5, xi - 0.6, 2.82, 1.3, C.teal);
    main.box(0.3, 0.22, 0.5, xi - 0.6, 2.93, 0.5, C.red);
    const wheel = mat4(xi - 0.86, 4.3, 0, 0, Math.PI / 2);
    main.add(new THREE.TorusGeometry(0.62, 0.08, 4, 8), C.woodLight, wheel);
    for (let k = 0; k < 4; k++) main.box(1.7, 0.07, 0.07, 0, 0, 0, C.wood, 0, 0, (k * Math.PI) / 4, wheel);
    main.cyl(0.14, 0.14, 0.12, 6, 0, -0.06, 0, C.brass, new THREE.Matrix4().multiplyMatrices(wheel, mat4(0, 0, 0, Math.PI / 2)));
  }

  // ───────────────────────── rafters ─────────────────────────
  const TIES = [GAL_X, 0.4, 4.4];
  for (const x of TIES) {
    main.bb(x - 0.17, x + 0.17, 6.3, 6.64, -IZ - 0.1, IZ + 0.1, main.jit(C.timber, 0.04));
    main.bb(x - 0.13, x + 0.13, 6.64, RIDGE - 0.2, -0.13, 0.13, C.timber);
    const pm = new THREE.Matrix4().multiplyMatrices(mat4(0, 0, 0, 0, Math.PI / 2), mat4(0, 0, x));
    for (const s of [-1, 1]) main.box(Math.hypot(3.2, 2.9), 0.22, 0.22, s * 1.7, 8.15, 0, C.timber, 0, 0, s * -Math.atan2(2.9, 3.2), pm);
  }
  for (const s of [-1, 1]) main.bb(-IX, IX, 9.3, 9.56, s * 3.0 - 0.13, s * 3.0 + 0.13, C.timberDark); // purlins
  // Inside wall timbers.
  for (const f of [FACE.front, FACE.back]) {
    for (const a of [-7.55, 7.55]) beamIn(f, a - 0.2, a + 0.2, FLOOR, EAVE, C.timber, 0.12);
    beamIn(f, -IX, IX, 3.74, 4.0, C.timber, 0.1);
    beamIn(f, -IX, IX, 6.2, EAVE, C.timberDark, 0.1);
  }
  for (const a of [-2.6, 2.6]) { beamIn(FACE.front, a - 0.14, a + 0.14, FLOOR, EAVE); beamIn(FACE.back, a - 0.14, a + 0.14, 4.0, EAVE); }
  beamIn(FACE.front, -1.5, 1.5, 3.0, 3.26, C.timberDark, 0.12);
  for (const a of [-2.3, 2.3, -5.2, 5.2]) beamIn(FACE.right, a - 0.14, a + 0.14, FLOOR, EAVE);
  beamIn(FACE.right, -5.7, -1.15, 3.74, 4.0); beamIn(FACE.right, 1.15, 5.7, 3.74, 4.0);
  for (const a of [-5.2, 0, 5.2]) beamIn(FACE.left, a - 0.14, a + 0.14, GAL, EAVE);

  // ───────────────────────── lanterns ─────────────────────────
  /** A lantern hanging from (x, top, z) on a chain of the given length. */
  function lantern(x: number, top: number, z: number, chain: number, s = 1) {
    if (chain > 0) main.bb(x - 0.02, x + 0.02, top - chain, top, z - 0.02, z + 0.02, C.iron);
    const y = top - chain;
    main.bb(x - 0.15 * s, x + 0.15 * s, y - 0.07 * s, y, z - 0.15 * s, z + 0.15 * s, C.brass);
    glow.bb(x - 0.11 * s, x + 0.11 * s, y - 0.36 * s, y - 0.07 * s, z - 0.11 * s, z + 0.11 * s, C.lamp);
    main.bb(x - 0.13 * s, x + 0.13 * s, y - 0.42 * s, y - 0.36 * s, z - 0.13 * s, z + 0.13 * s, C.brass);
  }
  /** A lantern on a bracket sticking out from a face at (a, y). inside = on the room side. */
  function wallLantern(m: THREE.Matrix4, a: number, y: number, inside: boolean) {
    const z0 = inside ? -WT - 0.5 : 0, z1 = inside ? -WT : 0.5;
    main.bb(a - 0.03, a + 0.03, y, y + 0.06, z0, z1, C.iron, m);
    const p = new THREE.Vector3(a, y, inside ? -WT - 0.4 : 0.4).applyMatrix4(m);
    lantern(p.x, p.y, p.z, 0.12);
  }

  // ───────────────────────── gallery and stair ─────────────────────────
  {
    // Gallery deck along the west wall, over the bar.
    const n = 6, w = (GAL_X + IX) / n;
    for (let k = 0; k < n; k++) main.bb(-IX + k * w, -IX + (k + 1) * w, GAL - 0.2, GAL, -IZ, IZ, main.jit(C.plank, 0.09));
    main.bb(GAL_X - 0.3, GAL_X + 0.05, GAL - 0.5, GAL - 0.02, -IZ, IZ, C.timber);
    for (const z of [-2.2, 1.0, 4.2]) main.bb(-IX, GAL_X, GAL - 0.42, GAL - 0.2, z - 0.1, z + 0.1, C.timberDark); // joists
    plat(-IX, GAL_X, -IZ, IZ, GAL);
    // Posts under it and braces.
    for (const z of [-3.2, 4.4]) {
      main.bb(GAL_X - 0.28, GAL_X + 0.02, FLOOR, GAL - 0.5, z - 0.15, z + 0.15, main.jit(C.timber, 0.04));
      main.bb(GAL_X - 0.34, GAL_X + 0.08, FLOOR, 0.55, z - 0.21, z + 0.21, C.timberDark);
      const pm = new THREE.Matrix4().multiplyMatrices(mat4(0, 0, 0, 0, Math.PI / 2), mat4(0, 0, GAL_X - 0.13));
      for (const s of [-1, 1]) main.box(1.1, 0.16, 0.16, -z + s * 0.42, GAL - 0.9, 0, C.timber, 0, 0, s * 0.8, pm);
      circles.push({ x: GAL_X - 0.13, z, r: 0.24, y0: 0, y1: GAL });
    }
    // Railing with posts rising to the tie beam.
    const rz0 = STAIR_Z1, rz1 = IZ;
    main.bb(GAL_X - 0.07, GAL_X + 0.07, GAL + 1.0, GAL + 1.1, rz0, rz1, C.woodLight);
    for (let z = rz0 + 0.3; z < rz1 - 0.1; z += 0.85) main.bb(GAL_X - 0.04, GAL_X + 0.04, GAL, GAL + 1.0, z - 0.04, z + 0.04, C.wood);
    for (const z of [rz0, -1.1, 2.3, rz1 - 0.12]) main.bb(GAL_X - 0.1, GAL_X + 0.1, GAL, 6.3, z - 0.1, z + 0.1, main.jit(C.timber, 0.04));
    solid(GAL_X - 0.08, GAL_X + 0.08, rz0, rz1, GAL - 0.1, GAL + 1.2);

    // Stair: solid blocks climbing west along the back wall.
    for (let k = 1; k <= STAIR_N; k++) {
      const x1 = STAIR_X0 - (k - 1) * STAIR_RUN, x0 = x1 - STAIR_RUN, top = FLOOR + k * STAIR_RISE;
      main.bb(x0, x1, FLOOR, top - 0.08, STAIR_Z0, STAIR_Z1 - 0.06, main.jit(C.timber, 0.05));
      main.bb(x0 - 0.02, x1 + 0.03, top - 0.08, top, STAIR_Z0, STAIR_Z1, main.jit(C.woodLight, 0.07));
      if (k < STAIR_N) plat(x0, x1, STAIR_Z0, STAIR_Z1, top);
    }
    plat(GAL_X, GAL_X + STAIR_RUN, STAIR_Z0, STAIR_Z1, GAL);
    // Banister on the open side.
    const slope = Math.atan2(GAL - FLOOR, STAIR_N * STAIR_RUN), len = Math.hypot(GAL - FLOOR, STAIR_N * STAIR_RUN);
    main.box(len + 0.3, 0.1, 0.12, (STAIR_X0 + GAL_X) / 2 + 0.2, (FLOOR + GAL) / 2 + 1.15, STAIR_Z1 - 0.03, C.woodLight, 0, 0, -slope);
    for (let k = 0; k <= STAIR_N; k += 2) {
      const x = STAIR_X0 - k * STAIR_RUN + (k === 0 ? 0.08 : -0.2), y = FLOOR + k * STAIR_RISE;
      main.bb(x - 0.06, x + 0.06, y, y + (k === 0 ? 1.3 : 1.22), STAIR_Z1 - 0.09, STAIR_Z1 + 0.03, k === 0 ? C.timberDark : C.wood);
    }
    solid(GAL_X, STAIR_X0, STAIR_Z1 - 0.08, STAIR_Z1 + 0.06, 0, GAL + 1.3);

    // Up on the gallery: a small table, a bench, a couple of casks.
    main.bb(-IX + 0.05, -IX + 0.55, GAL + 0.42, GAL + 0.5, -2.0, 0.6, C.wood);
    for (const z of [-1.8, 0.4]) main.bb(-IX + 0.1, -IX + 0.5, GAL, GAL + 0.42, z - 0.06, z + 0.06, C.timberDark);
    wallLantern(FACE.left, 0, 5.9, true);
  }

  // ───────────────────────── barrels, crates, stools, tables ─────────────────────────
  const barrelProfile = [new THREE.Vector2(0.001, 0), new THREE.Vector2(0.34, 0), new THREE.Vector2(0.43, 0.35), new THREE.Vector2(0.43, 0.65), new THREE.Vector2(0.34, 1.0), new THREE.Vector2(0.001, 1.0)];
  const cHoop = new THREE.Color(C.iron), cTop = new THREE.Color(C.woodLight);
  const cPaper = new THREE.Color(C.paper), cRed = new THREE.Color(C.red);
  function barrel(x: number, y: number, z: number, s = 1, lying: THREE.Matrix4 | null = null, collide = true) {
    const g = new THREE.LatheGeometry(barrelProfile, 6);
    const tint = main.jit(C.wood, 0.08);
    const m = lying ?? mat4(x, y, z, 0, main.r(0, 1));
    const sm = new THREE.Matrix4().multiplyMatrices(m, new THREE.Matrix4().makeScale(s, s, s));
    main.add(g, (px, py, pz) => (Math.hypot(px, pz) < 0.2 && (py < 0.01 || py > 0.99) ? cTop : tint), sm);
    for (const hy of [0.2, 0.8]) {
      const h = new THREE.CylinderGeometry(0.41, 0.41, 0.07, 6, 1, true);
      h.translate(0, hy, 0);
      main.add(h, cHoop, sm);
    }
    if (collide && !lying) circles.push({ x, z, r: 0.45 * s, y0: y, y1: y + s });
  }
  function crate(x: number, y: number, z: number, s: number, ry: number, collide = true) {
    const m = mat4(x, y, z, 0, ry);
    main.bb(-s / 2, s / 2, 0, s, -s / 2, s / 2, main.jit(C.woodLight, 0.08), m);
    for (const e of [-1, 1]) {
      main.bb(-s / 2 - 0.02, s / 2 + 0.02, e > 0 ? s - 0.12 : 0, e > 0 ? s + 0.01 : 0.12, -s / 2 - 0.02, s / 2 + 0.02, C.timber, m);
    }
    if (collide) circles.push({ x, z, r: s * 0.6, y0: y, y1: y + s });
  }

  let seatN = 0;
  function stool(x: number, y: number, z: number, tx: number, tz: number, seat = true) {
    main.cyl(0.24, 0.24, 0.07, 6, x, y + 0.45, z, main.jit(C.woodLight, 0.06));
    main.cyl(0.1, 0.17, 0.45, 5, x, y, z, C.timber);
    if (seat) spots.push({ id: `seat:${++seatN}`, x, y: y + 0.52, z, facing: look(x, z, tx, tz) });
  }
  function table(x: number, y: number, z: number, r: number, stools: number, a0: number) {
    main.cyl(r, r, 0.1, 8, x, y + 0.78, z, main.jit(C.wood, 0.06));
    main.cyl(0.12, 0.2, 0.78, 6, x, y, z, C.timberDark);
    main.cyl(0.38, 0.44, 0.07, 6, x, y, z, C.timberDark);
    circles.push({ x, z, r: r - 0.05, y0: y, y1: y + 0.9 });
    for (let k = 0; k < stools; k++) {
      const a = a0 + (k / stools) * Math.PI * 2;
      stool(x + Math.sin(a) * (r + 0.45), y, z + Math.cos(a) * (r + 0.45), x, z);
    }
    // A candle and a few tankards.
    main.bb(x - 0.04, x + 0.04, y + 0.88, y + 1.04, z - 0.04, z + 0.04, C.paper);
    glow.box(0.07, 0.1, 0.07, x, y + 1.09, z, C.lamp, 0, 0.6, 0);
    main.cyl(0.1, 0.12, 0.03, 5, x, y + 0.88, z, C.brass);
    for (let k = 0; k < 3; k++) {
      const a = main.r(0, 6.28), d = r * main.r(0.45, 0.75);
      main.cyl(0.07, 0.08, 0.16, 5, x + Math.sin(a) * d, y + 0.88, z + Math.cos(a) * d, k === 0 ? C.brass : C.stone);
    }
  }
  table(-1.3, FLOOR, 1.3, 0.8, 4, 0.5);
  table(3.5, FLOOR, 3.3, 0.8, 4, 0.2);
  table(3.1, FLOOR, -0.9, 0.8, 4, 0.9);
  table(-0.5, FLOOR, -2.4, 0.75, 3, 0.3);
  table(-5.9, GAL, 3.2, 0.6, 2, 0);
  barrel(-7.0, GAL, -4.6, 0.9);
  barrel(-6.1, GAL, -5.0, 0.9);

  // ───────────────────────── the bar (west side, under the gallery) ─────────────────────────
  {
    const cx0 = -5.4, cx1 = -4.7, cz0 = -2.5, cz1 = 3.85, top = FLOOR + 1.1;
    // Front and the return to the wall.
    for (let k = 0; k < 6; k++) main.bb(cx0, cx1, FLOOR, top - 0.08, cz0 + (k * (cz1 - cz0)) / 6, cz0 + ((k + 1) * (cz1 - cz0)) / 6, main.jit(C.timber, 0.06));
    main.bb(-IX, cx0, FLOOR, top - 0.08, 3.3, cz1, C.timber);
    main.bb(cx0 - 0.1, cx1 + 0.18, top - 0.08, top + 0.04, cz0 - 0.12, cz1 + 0.12, C.woodLight);
    main.bb(-IX, cx0 - 0.1, top - 0.08, top + 0.04, 3.2, cz1 + 0.12, C.woodLight);
    main.bb(cx1, cx1 + 0.06, FLOOR + 0.2, FLOOR + 0.28, cz0, cz1, C.brass); // foot rail
    solid(cx0, cx1 + 0.1, cz0, cz1, 0, top + 0.1);
    solid(-IX, cx0, 3.3, cz1, 0, top + 0.1);
    // On the counter: tankards, a tap keg, a lamp.
    for (const z of [-1.9, -0.3, 0.2, 2.2]) main.cyl(0.07, 0.08, 0.16, 5, -5.0 + main.r(-0.15, 0.15), top + 0.04, z, main.r() < 0.5 ? C.brass : C.stone);
    barrel(0, 0, 0, 0.5, mat4(-5.05, top + 0.26, 2.9, 0, 0, Math.PI / 2));
    main.bb(-5.3, -4.8, top + 0.04, top + 0.12, 2.6, 2.75, C.timberDark);
    main.bb(-5.3, -4.8, top + 0.04, top + 0.12, 3.05, 3.2, C.timberDark);
    for (const z of [-1.8, -0.6, 1.8, 3.0]) stool(-4.05, FLOOR, z, -5, z);
    for (const z of [-1.2, 1.2]) lantern(-4.4, GAL - 0.5, z, 0.25);

    // Back bar: kegs on a rack, bottle shelves above.
    const sx0 = -IX, sx1 = -IX + 0.45, sz0 = -2.2, sz1 = 3.1;
    main.bb(sx0, sx0 + 0.9, FLOOR + 0.5, FLOOR + 0.6, sz0, sz1, C.timberDark);
    for (const z of [sz0 + 0.1, 0.45, sz1 - 0.1]) main.bb(sx0, sx0 + 0.85, FLOOR, FLOOR + 0.5, z - 0.07, z + 0.07, C.timberDark);
    for (let k = 0; k < 4; k++) {
      const z = sz0 + 0.75 + k * 1.28;
      barrel(0, 0, 0, 0.95, mat4(sx0 + 0.98, FLOOR + 1.02, z, 0, 0, Math.PI / 2));
      main.bb(sx0 + 0.98, sx0 + 1.14, FLOOR + 0.8, FLOOR + 0.88, z - 0.04, z + 0.04, C.brass);
    }
    for (const s of [sz0, sz1]) main.bb(sx0, sx1, FLOOR + 1.5, 3.55, s - 0.05, s + 0.05, C.timberDark);
    main.bb(sx0, sx0 + 0.05, FLOOR + 1.5, 3.55, sz0, sz1, C.timberDark);
    const BOTTLES = ['#3f7a4a', '#7a3f2a', '#c9a13a', '#2f5f7a', '#8a2f3a', '#d8d2c0'];
    for (const y of [1.75, 2.4, 3.05]) {
      main.bb(sx0, sx1 + 0.03, y - 0.07, y, sz0, sz1, C.wood);
      for (let z = sz0 + 0.22; z < sz1 - 0.15; z += main.r(0.3, 0.5)) {
        const h = main.r(0.26, 0.42), w = main.r(0.1, 0.15);
        main.bb(sx0 + 0.16, sx0 + 0.16 + w, y, y + h, z - w / 2, z + w / 2, BOTTLES[Math.floor(main.r() * BOTTLES.length)]);
      }
    }
    solid(sx0, sx0 + 1.2, sz0, sz1, 0, 3.6);
    spots.push({ id: 'npc:barkeep', x: -6.0, y: FLOOR, z: 0.6, facing: look(-6.0, 0.6, 0, 0.6) });
    spots.push({ id: 'use:bar', x: -3.9, y: FLOOR, z: 0.6, facing: look(-3.9, 0.6, -6, 0.6) });
    // The nook by the front window: stores.
    barrel(-7.1, FLOOR, 5.1);
    barrel(-6.2, FLOOR, 5.2, 0.85);
    crate(-5.2, FLOOR, 5.15, 0.75, 0.2);
  }

  // ───────────────────────── stage (back-right corner) ─────────────────────────
  {
    const x0 = 4.4, z1 = -3.2, top = FLOOR + 0.3;
    for (let k = 0; k < 5; k++) main.bb(x0 + (k * (IX - x0)) / 5, x0 + ((k + 1) * (IX - x0)) / 5, FLOOR, top, -IZ, z1, main.jit(C.woodLight, 0.08));
    main.bb(x0 - 0.06, IX, FLOOR, top - 0.06, z1, z1 + 0.06, C.timberDark);
    main.bb(x0 - 0.06, x0, FLOOR, top - 0.06, -IZ, z1, C.timberDark);
    plat(x0, IX, -IZ, z1, top);
    // Curtain behind it, in folds.
    for (let k = 0; k < 7; k++) {
      const a = x0 + 0.1 + (k * (IX - x0 - 0.2)) / 7;
      main.bb(a, a + (IX - x0 - 0.2) / 7, top, 3.5, -IZ, -IZ + (k % 2 ? 0.1 : 0.2), k % 2 ? C.redDark : C.red);
    }
    main.bb(x0, IX, 3.45, 3.6, -IZ, -IZ + 0.26, C.brass);
    // A stool, a drum and a rug for the bard.
    stool(6.6, top, -4.9, 5, -3, false);
    main.cyl(0.3, 0.26, 0.5, 8, 5.0, top, -5.0, (_x, y) => (y > 0.49 ? cPaper : cRed));
    main.bb(5.2, 6.9, top, top + 0.03, -4.6, -3.5, C.tealDark);
    main.bb(5.35, 6.75, top + 0.03, top + 0.04, -4.45, -3.65, C.gold);
    main.bb(5.5, 6.6, top + 0.04, top + 0.05, -4.3, -3.8, C.tealDark);
    spots.push({ id: 'npc:bard', x: 6.0, y: top, z: -4.1, facing: look(6.0, -4.1, 0.5, 1) });
    wallLantern(FACE.back, -6.0, 3.9, true);
  }

  // ───────────────────────── notice board (back wall, between stair and stage) ─────────────────────────
  {
    const bx = 3.0, z = -IZ, y0 = 1.25, y1 = 2.85, hw = 1.15;
    main.bb(bx - hw, bx + hw, y0, y1, z, z + 0.08, C.cork);
    main.bb(bx - hw - 0.12, bx + hw + 0.12, y1, y1 + 0.14, z, z + 0.16, C.timberDark);
    main.bb(bx - hw - 0.12, bx + hw + 0.12, y0 - 0.14, y0, z, z + 0.16, C.timberDark);
    for (const s of [-1, 1]) main.bb(bx + s * hw - 0.06 + s * 0.06, bx + s * hw + 0.06 + s * 0.06, y0 - 0.5, y1 + 0.14, z, z + 0.16, C.timberDark);
    main.box(2.8, 0.08, 0.5, bx, y1 + 0.34, z + 0.22, C.roofDark, 0.5); // little pent roof
    const notes: [number, number, number, number, string, number][] = [
      [-0.75, 2.35, 0.5, 0.7, C.paper, 0.06], [-0.1, 2.45, 0.6, 0.5, '#e8d7a8', -0.05], [0.65, 2.3, 0.55, 0.75, C.paper, 0.03],
      [-0.7, 1.65, 0.6, 0.45, '#e8d7a8', -0.08], [0.0, 1.75, 0.5, 0.62, C.paper, 0.1], [0.7, 1.6, 0.5, 0.4, '#f4eedd', -0.04],
    ];
    for (const [dx, y, w, h, c, rz] of notes) {
      main.box(w, h, 0.02, bx + dx, y, z + 0.1, c, 0, 0, rz);
      main.box(0.07, 0.07, 0.03, bx + dx, y + h / 2 - 0.07, z + 0.12, C.red, 0, 0, 0.78);
    }
    // A bounty sketch: a dark sea-beast blot on the middle sheet, a seal on another.
    main.box(0.26, 0.2, 0.02, bx, 1.8, z + 0.115, C.tealDark, 0, 0, 0.3);
    main.box(0.34, 0.05, 0.02, bx - 0.1, 2.42, z + 0.115, C.soot);
    main.box(0.3, 0.05, 0.02, bx + 0.65, 2.4, z + 0.115, C.soot);
    main.box(0.12, 0.12, 0.03, bx + 0.78, 2.02, z + 0.115, C.gold, 0, 0, 0.78);
    wallLantern(FACE.back, -bx, 3.7, true);
    spots.push({ id: 'use:board', x: bx, y: FLOOR, z: -4.2, facing: 0 });
  }

  // ───────────────────────── chandelier and hanging lanterns ─────────────────────────
  {
    const cx = 0.4, cz = 0.4, cy = 4.9;
    main.bb(cx - 0.03, cx + 0.03, cy, 6.3, cz - 0.03, cz + 0.03, C.iron);
    const ring = new THREE.TorusGeometry(1.0, 0.07, 4, 8);
    ring.rotateX(Math.PI / 2);
    main.add(ring, C.iron, mat4(cx, cy, cz));
    for (let k = 0; k < 2; k++) main.box(2.0, 0.06, 0.06, cx, cy, cz, C.iron, 0, (k * Math.PI) / 2 + Math.PI / 8, 0);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2, x = cx + Math.cos(a), z = cz + Math.sin(a);
      main.bb(x - 0.05, x + 0.05, cy + 0.05, cy + 0.25, z - 0.05, z + 0.05, C.paper);
      glow.box(0.1, 0.15, 0.1, x, cy + 0.33, z, C.lamp, 0, 0.6, 0);
    }
    lantern(4.4, 6.3, 2.6, 2.3, 1.2);
    lantern(4.4, 6.3, -2.4, 2.3, 1.2);
    lantern(0.4, 6.3, -3.4, 2.3, 1.2);
    lantern(0.4, 6.3, 4.0, 2.3, 1.2);
    // Outside: by the door, under the canopy, at the back corner.
    wallLantern(FACE.front, -1.95, 2.75, false);
    wallLantern(FACE.front, 1.95, 2.75, false);
    wallLantern(FACE.left, -4.6, 3.0, false);
    wallLantern(FACE.right, 4.9, 3.3, false);
  }

  // ───────────────────────── outside clutter ─────────────────────────
  barrel(-3.6, 0, 6.75);
  barrel(-4.55, 0, 6.6, 0.9);
  barrel(-4.0, 1.0, 6.62, 0.7, null, false);
  crate(3.75, 0, 6.75, 0.85, 0.15);
  crate(4.75, 0, 6.65, 0.7, -0.3);
  crate(3.9, 0.85, 6.72, 0.55, 0.5, false);
  barrel(5.7, 0, 6.6, 0.85);
  // A bench under the left window? No: a mooring-rope coil and a bench beside the door, right of the casks.
  main.bb(-7.3, -5.5, 0.42, 0.5, 6.25, 6.75, C.wood);
  for (const x of [-7.15, -5.65]) main.bb(x - 0.06, x + 0.06, 0, 0.42, 6.3, 6.7, C.timberDark);
  solid(-7.3, -5.5, 6.25, 6.75, 0, 0.5);

  // ───────────────────────── sign: a gilded gull on a teal board ─────────────────────────
  /** A gull in flight in the XY plane (about 1.2 wide), facing +X, both faces. */
  function gull(bin: Bin, m: THREE.Matrix4, c: Col, cBeak: Col) {
    const P = (pts: number[][], cc: Col) => {
      for (const s of [-1, 1]) bin.poly(pts.map(([x, y]) => new THREE.Vector3(x, y, s * 0.012)), new THREE.Vector3(0, 0, s), cc, m);
    };
    P([[-0.36, -0.06], [0.0, -0.2], [0.3, -0.04], [0.02, 0.08]], c);               // body
    P([[0.2, -0.04], [0.4, -0.02], [0.42, 0.1], [0.26, 0.13]], c);                 // head
    P([[0.4, 0.0], [0.6, 0.02], [0.42, 0.08]], cBeak);                              // beak
    P([[-0.2, 0.02], [0.14, 0.04], [-0.34, 0.5]], c);                               // near wing, raised
    P([[-0.02, 0.03], [0.2, 0.02], [0.12, 0.4]], cBeak);                            // far wing
    P([[-0.34, -0.08], [-0.62, 0.04], [-0.3, 0.02]], c);                            // tail
  }
  const SIGN_X = 3.05, SIGN_Y = 4.52, SIGN_Z = HZ + 1.3;
  main.bb(SIGN_X - 0.07, SIGN_X + 0.07, SIGN_Y, SIGN_Y + 0.14, HZ, HZ + 2.2, C.timberDark);
  main.box(0.08, 0.08, 1.4, SIGN_X, SIGN_Y + 0.6, HZ + 0.52, C.iron, 0.72);
  const signBin = new Bin(53);
  {
    signBin.bb(-0.05, 0.05, -1.28, -0.2, -0.8, 0.8, C.tealDark);
    signBin.bb(-0.07, 0.07, -0.26, -0.18, -0.86, 0.86, C.brass);
    signBin.bb(-0.07, 0.07, -1.32, -1.24, -0.86, 0.86, C.brass);
    for (const s of [-1, 1]) {
      signBin.bb(-0.07, 0.07, -1.32, -0.18, s * 0.86 - 0.04, s * 0.86 + 0.04, C.brass);
      signBin.bb(-0.02, 0.02, -0.2, 0, s * 0.55 - 0.02, s * 0.55 + 0.02, C.iron);
    }
    gull(signBin, mat4(0.065, -0.82, 0, 0, -Math.PI / 2), C.gold, C.brass);
    gull(signBin, mat4(-0.065, -0.82, 0, 0, Math.PI / 2), C.gold, C.brass);
  }
  // Weathervane gull on the west end of the ridge.
  const VANE_X = -HX - 0.2, VANE_Y = RIDGE + 0.4;
  main.bb(VANE_X - 0.03, VANE_X + 0.03, VANE_Y, VANE_Y + 1.25, -0.03, 0.03, C.iron);
  const vaneBin = new Bin(59);
  vaneBin.bb(-0.7, 0.7, 0.72, 0.77, -0.02, 0.02, C.iron);
  vaneBin.box(0.2, 0.2, 0.04, 0.72, 0.745, 0, C.brass, 0, 0, Math.PI / 4);
  gull(vaneBin, mat4(0, 1.08, 0), C.gold, C.brass);

  // ───────────────────────── assemble ─────────────────────────
  const group = new THREE.Group();
  group.name = 'tavern';
  const matMain = surfaceMaterial();
  const matGlass = new THREE.MeshBasicMaterial({ vertexColors: true });
  const matGlow = new THREE.MeshBasicMaterial({ vertexColors: true });
  const matFire = new THREE.MeshBasicMaterial({ vertexColors: true });
  const matSmoke = toonMaterial({ color: '#e9e4da' });

  group.add(main.mesh(matMain, 'tavern-body'));
  group.add(roof.mesh(matMain, 'tavern-roof'));
  group.add(glass.mesh(matGlass, 'tavern-windows'));
  group.add(glow.mesh(matGlow, 'tavern-glow'));

  const sign = signBin.mesh(matMain, 'tavern-sign');
  sign.position.set(SIGN_X, SIGN_Y, SIGN_Z);
  group.add(sign);
  const vane = vaneBin.mesh(matMain, 'tavern-vane');
  vane.position.set(VANE_X, VANE_Y, 0);
  group.add(vane);

  // Fire: tongues of flame that lick up, sway and die back, each relit somewhere new on the
  // logs; a hot white-yellow core inside the bigger ones; sparks drifting up the flue; and
  // a soft glow filling the hearth.
  const FIRE_X = IX - 0.55, FIRE_Y = FLOOR + 0.24;
  const tongueGeo = (h: number, r: number, cols: string[]) => {
    const g = new THREE.ConeGeometry(r, h, 5, 3);
    g.translate(0, h / 2, 0);
    // Bulge low, pinch high: a flame, not a spike.
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const t = pos.getY(i) / h, k = 1 + 0.35 * Math.sin(Math.min(1, t * 1.6) * Math.PI);
      pos.setX(i, pos.getX(i) * k); pos.setZ(i, pos.getZ(i) * k);
    }
    g.computeVertexNormals();
    const c = cols.map((q) => new THREE.Color(q));
    return paint(g, (_x, y) => c[Math.min(c.length - 1, Math.floor((y / h) * c.length))]);
  };
  const OUTER = tongueGeo(1, 0.2, ['#c8300c', '#ff5a14', '#ff8a1e', '#ffb43a']);
  const INNER = tongueGeo(1, 0.11, ['#ffb020', '#ffd860', '#fff2b0']);
  interface Tongue { m: THREE.Mesh; core: THREE.Mesh | null; size: number; rate: number; off: number }
  const tongues: Tongue[] = [];
  for (let k = 0; k < 11; k++) {
    const size = k < 3 ? 1.0 - k * 0.12 : 0.35 + R() * 0.4;
    const m = new THREE.Mesh(OUTER, matFire);
    let core: THREE.Mesh | null = null;
    if (size > 0.6) { core = new THREE.Mesh(INNER, matFire); core.scale.set(1, 0.7, 1); m.add(core); }
    tongues.push({ m, core, size, rate: 0.9 + R() * 0.9, off: R() });
    group.add(m);
  }
  const sparkGeo = new THREE.BoxGeometry(0.035, 0.035, 0.035);
  const matSpark = new THREE.MeshBasicMaterial({ color: '#ffd070', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const sparks: { m: THREE.Mesh; rate: number; off: number; dx: number; dz: number }[] = [];
  for (let k = 0; k < 14; k++) {
    const m = new THREE.Mesh(sparkGeo, matSpark);
    sparks.push({ m, rate: 0.35 + R() * 0.4, off: R(), dx: (R() - 0.5) * 0.5, dz: (R() - 0.5) * 0.8 });
    group.add(m);
  }
  const matHearthGlow = glowMaterial('#ff8a2a');
  const hearthGlow = glowSprite(matHearthGlow, 2.6);
  hearthGlow.position.set(FIRE_X + 0.1, FIRE_Y + 0.55, 0);
  const emberPool = lightPool('#ff6a1a', 3.2);
  emberPool.mesh.position.set(FIRE_X - 0.3, FLOOR + 0.16, 0);
  group.add(hearthGlow, emberPool.mesh);
  /** A tongue's place for its n-th life: anywhere along the log pile. */
  const spotOf = (k: number, n: number) => {
    const h = Math.sin(k * 127.1 + n * 311.7) * 43758.5453, u = h - Math.floor(h);
    const h2 = Math.sin(k * 269.5 + n * 183.3) * 43758.5453, v = h2 - Math.floor(h2);
    return { x: (u - 0.5) * 0.38, z: (v - 0.5) * (k < 3 ? 0.5 : 0.85) };
  };
  // Smoke puffs from the chimney pots.
  const puffs: THREE.Mesh[] = [];
  const puffGeo = paint(new THREE.IcosahedronGeometry(0.5, 0), new THREE.Color('#ffffff'));
  puffGeo.deleteAttribute('color');
  for (let k = 0; k < 5; k++) {
    const m = new THREE.Mesh(puffGeo, matSmoke);
    m.rotation.set(R() * 6, R() * 6, R() * 6);
    puffs.push(m);
    group.add(m);
  }
  const SMOKE = new THREE.Vector3(HX + 0.2, RIDGE + 2.2, 0);

  // Warm light: the hearth and the chandelier indoors, one lamp over the porch at night.
  const fireLight = new THREE.PointLight('#ff9a4a', 30, 7.5, 1.6);
  fireLight.position.set(IX - 2.6, 1.5, 0);
  const roomLight = new THREE.PointLight('#ffd27a', 30, 10, 1.5);
  roomLight.position.set(0.4, 4.3, 0.4);
  const porchLight = new THREE.PointLight('#ffd27a', 0, 7, 1.6);
  porchLight.position.set(0, 2.4, HZ + 1.6);
  group.add(fireLight, roomLight, porchLight);

  const glassDay = new THREE.Color('#5f8496'), glassNight = new THREE.Color('#ffcf70');
  const glowDay = new THREE.Color('#f0d9a0'), glowNight = new THREE.Color('#ffffff');

  return {
    group,
    solids,
    circles,
    platforms,
    spots,
    footprint: { w: 2 * HX + 1.8, d: 2 * (PZ + 0.5) },
    update(_dt, time, night) {
      const n = Math.min(1, Math.max(0, night));
      const flick = 0.5 + 0.5 * Math.sin(time * 9.1) * Math.sin(time * 13.7 + 1.3);
      // Windows warm up as it gets dark; lanterns breathe.
      matGlass.color.copy(glassDay).lerp(glassNight, n).multiplyScalar(1 - 0.05 * flick * n);
      matGlow.color.copy(glowDay).lerp(glowNight, n).multiplyScalar(0.94 + 0.06 * flick);
      // Fire: each tongue grows, sways and shrinks away, then starts again elsewhere.
      for (let k = 0; k < tongues.length; k++) {
        const t = tongues[k];
        const life = time * t.rate + t.off, n = Math.floor(life), ph = life - n;
        const at = spotOf(k, n);
        const grow = Math.sin(Math.PI * Math.min(1, ph * 1.15)) ** 0.7;
        const h = t.size * (0.25 + 0.75 * grow) * (1 + 0.15 * Math.sin(time * 19 + k));
        const w = t.size * (0.7 + 0.5 * grow);
        t.m.position.set(FIRE_X + at.x, FIRE_Y, at.z);
        t.m.scale.set(Math.max(0.01, w), Math.max(0.01, h), Math.max(0.01, w));
        t.m.rotation.set(Math.sin(time * 3.3 + k * 1.7) * 0.18 * ph, time * (0.8 + k * 0.13), Math.sin(time * 4.1 + k) * 0.22 * ph - 0.12);
      }
      for (let k = 0; k < sparks.length; k++) {
        const sp = sparks[k];
        const life = time * sp.rate + sp.off, ph = life - Math.floor(life);
        const lap = Math.floor(life);
        const side = Math.sin(lap * 91.3 + k * 7.7);
        sp.m.position.set(FIRE_X + sp.dx * ph + Math.sin(time * 5 + k * 3) * 0.06 * ph + side * 0.12, FIRE_Y + 0.2 + ph * 2.3, sp.dz * (0.3 + ph) + Math.cos(time * 4 + k) * 0.08 * ph);
        sp.m.scale.setScalar(Math.max(0.01, (1 - ph) * (ph < 0.08 ? ph / 0.08 : 1) * (0.6 + 0.6 * ((k * 7) % 3) / 2)));
        sp.m.rotation.set(time * 3 + k, time * 2, 0);
      }
      matHearthGlow.opacity = (0.5 + 0.25 * n) * (0.8 + 0.3 * flick);
      emberPool.mat.opacity = (0.35 + 0.2 * n) * (0.85 + 0.25 * flick);
      fireLight.intensity = (14 + 20 * n) * (0.82 + 0.3 * flick);
      roomLight.intensity = 14 + 30 * n;
      porchLight.intensity = 26 * n;
      // Smoke: puffs rise, swell, drift and thin out.
      for (let k = 0; k < puffs.length; k++) {
        const p = puffs[k];
        const ph = (time * 0.16 + k / puffs.length) % 1;
        const s = (0.5 + ph * 1.3) * Math.min(1, ph / 0.12) * (ph > 0.7 ? (1 - ph) / 0.3 : 1);
        p.position.set(SMOKE.x + ph * ph * 2.2 + Math.sin(time * 0.7 + k * 1.9) * 0.18 * ph, SMOKE.y + ph * 5.0, SMOKE.z + Math.sin(k * 2.4) * 0.4 * ph + (k % 2 ? 0.4 : -0.4) * (1 - ph) * 0.6);
        p.scale.setScalar(Math.max(0.001, s));
        p.rotation.y += 0.004;
      }
      // The sign creaks on its hooks; the vane hunts the wind.
      sign.rotation.z = Math.sin(time * 1.3) * 0.07 + Math.sin(time * 2.9) * 0.02;
      vane.rotation.y = 0.6 + Math.sin(time * 0.31) * 0.5 + Math.sin(time * 1.7) * 0.06;
    },
  };
}

const kit: HubKit = { name: 'tavern', pieces: { tavern: buildTavern } };
export default kit;
