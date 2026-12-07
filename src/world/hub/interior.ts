import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { surfaceMaterial } from '../../render/surfaces';
import { lightPool } from './glow';
import type { HubPiece } from './types';

/**
 * The inside of a building: the ground-floor room behind its front door. Inner walls with
 * a doorway, a plank floor, a beamed ceiling, a door on hinges that swings in as someone
 * comes near (the town turns it), furniture to suit the building, a hanging lamp, and the
 * colliders, floor and room the player and camera need.
 *
 * Everything is in the piece's local space, front (+Z) toward the street. The building
 * itself must leave a hole in its outer wall where the door is (see `doorHole`).
 */

export interface RoomSpec {
  /** Inside faces of the walls. The front wall's inside face is z1. */
  x0: number; x1: number; z0: number; z1: number;
  /** The outer face of the front wall (the doorway runs from z1 out to here). */
  zFace: number;
  floor: number; ceil: number;
  door: { x: number; w: number; h: number; col: string; double?: boolean };
  kind: 'home' | 'store' | 'chapel';
  wall: string;
  floorCol?: string;
  seed: number;
  /** A hearth on the back wall (homes). */
  hearth?: boolean;
}

const MAT = surfaceMaterial();
const GLOW = new THREE.MeshBasicMaterial({ vertexColors: true });

const WOOD = '#8a6a44', WOOD_D = '#5e4430', WOOD_L = '#a98458', PLANK = '#94744a', STONE = '#9a958c', STONE_D = '#77736c';
const IRON = '#3a3a40', BRASS = '#d9b25a', CLOTH = ['#a83a34', '#2f6f78', '#6a7a3a', '#7a4a8a', '#c88a3a'], LINEN = '#e8e0cc';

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

/** Flat-coloured boxes and cylinders merged into one mesh. */
class Kit {
  parts: THREE.BufferGeometry[] = [];
  private col = new THREE.Color();
  add(geo: THREE.BufferGeometry, hex: string, x: number, y: number, z: number, ry = 0): this {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.deleteAttribute('uv');
    this.col.set(hex);
    const n = g.getAttribute('position').count;
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { c[i * 3] = this.col.r; c[i * 3 + 1] = this.col.g; c[i * 3 + 2] = this.col.b; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    g.rotateY(ry);
    g.translate(x, y, z);
    this.parts.push(g);
    return this;
  }
  /** A box by its extents (x0..x1, y0..y1, z0..z1). */
  bb(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, hex: string): this {
    return this.add(new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0)), hex, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  }
  box(w: number, h: number, d: number, x: number, y: number, z: number, hex: string, ry = 0): this {
    return this.add(new THREE.BoxGeometry(w, h, d), hex, x, y, z, ry);
  }
  cyl(r0: number, r1: number, h: number, x: number, y: number, z: number, hex: string, seg = 8): this {
    return this.add(new THREE.CylinderGeometry(r0, r1, h, seg), hex, x, y, z);
  }
  mesh(mat: THREE.Material): THREE.Mesh | null {
    if (!this.parts.length) return null;
    const m = new THREE.Mesh(mergeGeometries(this.parts, false), mat);
    for (const p of this.parts) p.dispose();
    this.parts = [];
    return m;
  }
}

const shade = (hex: string, f: number) => '#' + new THREE.Color(hex).multiplyScalar(f).getHexString();

export function buildRoom(p: HubPiece, s: RoomSpec): void {
  const k = new Kit(), glow = new Kit();
  const rnd = rng(s.seed * 7919 + 13);
  const { x0, x1, z0, z1, floor: F, ceil: CEIL, door } = s;
  const T = 0.14; // inner wall lining thickness
  const dx0 = door.x - door.w / 2, dx1 = door.x + door.w / 2, dTop = F + door.h;
  const wallLo = shade(s.wall, 0.78);

  // ── walls: a lining just inside the shell, with a wainscot band low down.
  const lining = (ax0: number, ax1: number, az0: number, az1: number, y0 = F, y1 = CEIL) => {
    k.bb(ax0, ax1, y0, y1, az0, az1, s.wall);
    if (y0 < F + 0.9) k.bb(ax0, ax1, y0, Math.min(y1, F + 0.9), az0, az1, wallLo);
  };
  lining(x0 - T, x1 + T, z0 - T, z0);                 // back
  k.bb(x0 - T, x1 + T, F, F + 0.9, z0, z0 + 0.03, wallLo);
  lining(x0 - T, x0, z0, z1 + T);                      // left
  k.bb(x0, x0 + 0.03, F, F + 0.9, z0, z1, wallLo);
  lining(x1, x1 + T, z0, z1 + T);                      // right
  k.bb(x1 - 0.03, x1, F, F + 0.9, z0, z1, wallLo);
  // front, around the doorway
  k.bb(x0, dx0, F, CEIL, z1, z1 + T, s.wall).bb(x0, dx0, F, F + 0.9, z1 - 0.03, z1, wallLo);
  k.bb(dx1, x1, F, CEIL, z1, z1 + T, s.wall).bb(dx1, x1, F, F + 0.9, z1 - 0.03, z1, wallLo);
  k.bb(dx0, dx1, dTop, CEIL, z1, z1 + T, s.wall);
  // the doorway through the thickness of the wall: jambs, lintel and threshold
  const jambZ1 = s.zFace;
  k.bb(dx0 - 0.12, dx0, F, dTop + 0.12, z1 - 0.04, jambZ1, WOOD_D).bb(dx1, dx1 + 0.12, F, dTop + 0.12, z1 - 0.04, jambZ1, WOOD_D);
  k.bb(dx0 - 0.12, dx1 + 0.12, dTop, dTop + 0.14, z1 - 0.04, jambZ1, WOOD_D);
  k.bb(dx0, dx1, F - 0.12, F + 0.02, z1, jambZ1 + 0.02, WOOD_D);
  // fill the thickness of the shell beside and above the doorway, so it reads as a wall
  k.bb(dx0 - 0.5, dx0 - 0.12, F, dTop + 0.6, z1 + T, jambZ1 - 0.02, shade(s.wall, 0.9));
  k.bb(dx1 + 0.12, dx1 + 0.5, F, dTop + 0.6, z1 + T, jambZ1 - 0.02, shade(s.wall, 0.9));
  k.bb(dx0 - 0.12, dx1 + 0.12, dTop + 0.14, dTop + 0.6, z1 + T, jambZ1 - 0.02, shade(s.wall, 0.9));

  // ── floor: planks running front to back; ceiling: boards with beams across.
  const fc = s.floorCol ?? PLANK;
  const nb = Math.max(4, Math.round((x1 - x0) / 0.32));
  for (let i = 0; i < nb; i++) {
    const a = x0 + ((x1 - x0) * i) / nb, b = x0 + ((x1 - x0) * (i + 1)) / nb;
    k.bb(a, b - 0.01, F - 0.1, F, z0, z1 + 0.02, shade(fc, 0.9 + rnd() * 0.2));
  }
  k.bb(x0, x1, CEIL, CEIL + 0.1, z0, z1, shade(WOOD_L, 0.9));
  const nBeam = Math.max(2, Math.round((z1 - z0) / 1.6));
  for (let i = 0; i < nBeam; i++) {
    const z = z0 + ((z1 - z0) * (i + 0.5)) / nBeam;
    k.bb(x0, x1, CEIL - 0.22, CEIL, z - 0.12, z + 0.12, WOOD_D);
  }

  // ── the door: planks, braces, straps and a ring, on a pivot at its hinge (or a pair).
  const leaves = door.double ? 2 : 1;
  const lw = (door.w - 0.04) / leaves, lh = door.h - 0.04;
  for (let n = 0; n < leaves; n++) {
    const leafK = new Kit();
    const nPl = Math.max(3, Math.round(lw / 0.22));
    for (let i = 0; i < nPl; i++) leafK.bb((lw * i) / nPl, (lw * (i + 1)) / nPl - 0.008, 0, lh, -0.035, 0.035, shade(door.col, 0.9 + ((i * 37) % 10) / 50));
    for (const y of [0.2, 0.8]) leafK.bb(0.04, lw - 0.04, lh * y - 0.07, lh * y + 0.07, -0.06, 0.06, shade(door.col, 0.72));
    for (const y of [0.22, 0.78]) leafK.bb(-0.02, lw * 0.7, lh * y - 0.035, lh * y + 0.035, -0.07, 0.07, IRON);
    leafK.box(0.1, 0.1, 0.18, lw - 0.16, lh * 0.5, 0, BRASS);
    const leaf = new THREE.Group();
    const m = leafK.mesh(MAT)!;
    leaf.add(m);
    // The second leaf hangs from the right jamb: mirror it so it opens the other way.
    if (n === 1) { m.scale.x = -1; leaf.position.set(dx1 - 0.02, F + 0.01, z1 + 0.05); }
    else leaf.position.set(dx0 + 0.02, F + 0.01, z1 + 0.05);
    p.group.add(leaf);
    (p.doors ??= []).push({ leaf, x: door.x, z: (z1 + s.zFace) / 2, swing: n === 1 ? -1.55 : 1.55 });
  }

  // ── furniture. Keep a clear path in from the door.
  const solid = (cx: number, cz: number, w: number, d: number, h: number) => p.solids.push({ x: cx, z: cz, w, d, rot: 0, y0: F, y1: F + h });
  const W = x1 - x0, D = z1 - z0;
  const clearX0 = door.x - door.w / 2 - 0.5, clearX1 = door.x + door.w / 2 + 0.5;
  // Which side of the room is away from the door: the bigger stretch of wall.
  const roomy = door.x - x0 < x1 - door.x ? 1 : -1; // +1: more room to the right
  const farX = roomy > 0 ? x1 : x0, nearX = roomy > 0 ? x0 : x1;

  if (s.kind === 'home') {
    // A bed in the far back corner, head to the back wall.
    const bw = 1.05, bl = Math.min(2.0, D - 1.2);
    const bx = farX - roomy * (bw / 2 + 0.08), bz = z0 + bl / 2 + 0.06;
    const quilt = CLOTH[Math.floor(rnd() * CLOTH.length)];
    k.box(bw, 0.36, bl, bx, F + 0.18, bz, WOOD_D).box(bw - 0.1, 0.16, bl - 0.1, bx, F + 0.44, bz, LINEN);
    k.box(bw - 0.06, 0.08, bl * 0.62, bx, F + 0.55, bz + bl * 0.18, quilt).box(bw * 0.7, 0.14, 0.36, bx, F + 0.58, z0 + 0.32, LINEN);
    k.box(bw + 0.08, 0.95, 0.1, bx, F + 0.48, z0 + 0.06, WOOD_D);
    solid(bx, bz, bw, bl, 0.6);
    // A chest at its foot.
    const cz = bz + bl / 2 + 0.32;
    if (cz + 0.3 < z1 - 0.6) {
      k.box(0.85, 0.48, 0.5, bx, F + 0.24, cz, WOOD).box(0.88, 0.06, 0.53, bx, F + 0.5, cz, WOOD_D).box(0.12, 0.14, 0.04, bx, F + 0.36, cz + 0.26, BRASS);
      solid(bx, cz, 0.85, 0.5, 0.5);
    }
    // The hearth on the back wall, or a dresser of plates.
    const hx = (x0 + x1) / 2 - roomy * Math.min(0.6, W * 0.1);
    if (s.hearth !== false && W > 3.4) {
      k.box(1.7, 1.35, 0.5, hx, F + 0.675, z0 + 0.25, STONE).box(1.9, 0.14, 0.62, hx, F + 1.42, z0 + 0.3, WOOD_D);
      k.box(1.0, 0.8, 0.3, hx, F + 0.42, z0 + 0.36, '#2a2420');
      k.box(0.5, 1.6, 0.45, hx, CEIL - 0.8, z0 + 0.22, STONE_D);
      glow.box(0.6, 0.3, 0.18, hx, F + 0.2, z0 + 0.4, '#ff8a3a').box(0.34, 0.24, 0.12, hx, F + 0.36, z0 + 0.42, '#ffd27a');
      k.cyl(0.12, 0.14, 0.26, hx + 0.6, F + 1.62, z0 + 0.3, '#b5563a', 6).cyl(0.06, 0.06, 0.4, hx - 0.6, F + 1.69, z0 + 0.3, BRASS, 6);
      solid(hx, z0 + 0.3, 1.8, 0.6, 1.5);
    } else {
      k.box(1.3, 1.9, 0.42, hx, F + 0.95, z0 + 0.21, WOOD);
      for (const y of [0.9, 1.35, 1.75]) k.box(1.24, 0.05, 0.36, hx, F + y, z0 + 0.24, WOOD_D);
      for (let i = 0; i < 4; i++) k.cyl(0.13, 0.13, 0.03, hx - 0.45 + i * 0.3, F + 1.53, z0 + 0.12, ['#e8e0d0', '#3a6a8a', '#e8e0d0', '#b5563a'][i], 8);
      solid(hx, z0 + 0.21, 1.3, 0.45, 1.9);
    }
    // A table with two stools, in the middle away from the door path.
    const tx = Math.max(x0 + 1.0, Math.min(x1 - 1.0, (x0 + x1) / 2 + (door.x > (x0 + x1) / 2 ? -0.5 : 0.5) * Math.min(1, W / 6)));
    const tz = Math.min(z1 - 1.7, z0 + D * 0.58);
    const avoid = tx + 0.8 > clearX0 && tx - 0.8 < clearX1 && tz > z1 - 2.2;
    if (!avoid || W > 5) {
      const rug = CLOTH[Math.floor(rnd() * CLOTH.length)];
      k.box(2.0, 0.02, 1.5, tx, F + 0.011, tz, shade(rug, 0.85)).box(1.7, 0.025, 1.2, tx, F + 0.013, tz, rug);
      k.box(1.3, 0.07, 0.75, tx, F + 0.76, tz, WOOD_L);
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.box(0.07, 0.73, 0.07, tx + sx * 0.56, F + 0.365, tz + sz * 0.28, WOOD_D);
      for (const sx of [-1, 1]) { k.cyl(0.2, 0.18, 0.06, tx + sx * 0.95, F + 0.46, tz, WOOD); k.cyl(0.04, 0.04, 0.44, tx + sx * 0.95, F + 0.22, tz, WOOD_D, 5); }
      k.cyl(0.07, 0.06, 0.16, tx - 0.25, F + 0.87, tz, '#c9a96a', 6).cyl(0.14, 0.14, 0.02, tx + 0.2, F + 0.8, tz + 0.05, '#e8e0d0', 10);
      glow.box(0.05, 0.12, 0.05, tx + 0.35, F + 0.88, tz - 0.15, '#ffe2a0');
      solid(tx, tz, 1.3, 0.75, 0.8);
      p.spots.push({ id: 'seat:in', x: tx + 0.95, y: F + 0.49, z: tz, facing: Math.PI / 2 });
    }
    // A barrel and a shelf of jars on the near side wall, clear of the door.
    const sz = z0 + Math.min(D * 0.35, 1.6);
    k.box(0.35, 0.05, 1.3, nearX + roomy * 0.2, F + 1.5, sz, WOOD_D);
    for (let i = 0; i < 4; i++) k.cyl(0.08, 0.09, 0.22, nearX + roomy * 0.2, F + 1.64, sz - 0.45 + i * 0.3, ['#4a8a78', '#b5563a', '#c9a96a', '#5a6a8a'][i], 6);
    if (D > 3.6) {
      const bz2 = Math.min(z1 - 1.0, sz + 1.1);
      k.cyl(0.32, 0.32, 0.85, nearX + roomy * 0.42, F + 0.425, bz2, WOOD).cyl(0.33, 0.33, 0.06, nearX + roomy * 0.42, F + 0.2, bz2, IRON).cyl(0.33, 0.33, 0.06, nearX + roomy * 0.42, F + 0.65, bz2, IRON);
      if (Math.abs(nearX + roomy * 0.42 - door.x) > door.w / 2 + 0.5 || bz2 < z1 - 1.5) p.circles.push({ x: nearX + roomy * 0.42, z: bz2, r: 0.34, y0: F, y1: F + 0.9 });
    }
  } else if (s.kind === 'store') {
    // A warehouse floor: stacks of crates and barrels along the walls, sacks, a tally desk.
    const crate = (cx: number, cz: number, sz: number, y = F, ry = 0) => {
      k.box(sz, sz, sz, cx, y + sz / 2, cz, WOOD, ry).box(sz + 0.03, 0.06, sz + 0.03, cx, y + sz - 0.03, cz, WOOD_D, ry).box(sz + 0.03, 0.06, sz + 0.03, cx, y + 0.03, cz, WOOD_D, ry);
    };
    for (let x = x0 + 0.6; x < x1 - 0.5; x += 1.15) {
      crate(x, z0 + 0.6, 1.0, F, (rnd() - 0.5) * 0.2);
      if (rnd() < 0.6) crate(x + (rnd() - 0.5) * 0.15, z0 + 0.6, 0.8, F + 1.0, (rnd() - 0.5) * 0.4);
    }
    solid((x0 + x1) / 2, z0 + 0.6, W, 1.2, 1.9);
    for (let z = z0 + 1.8; z < z1 - 1.6; z += 0.85) {
      const bx = farX - roomy * 0.45;
      k.cyl(0.36, 0.36, 0.95, bx, F + 0.475, z, WOOD_L).cyl(0.37, 0.37, 0.06, bx, F + 0.22, z, IRON).cyl(0.37, 0.37, 0.06, bx, F + 0.73, z, IRON);
      p.circles.push({ x: bx, z, r: 0.38, y0: F, y1: F + 1 });
    }
    for (let i = 0; i < 4; i++) k.add(new THREE.SphereGeometry(0.34, 6, 4).scale(1.05, 0.7, 0.9), '#d8c090', nearX + roomy * (0.45 + (i % 2) * 0.55), F + 0.26 + Math.floor(i / 2) * 0.4, z0 + 1.8 + (i % 2) * 0.1);
    solid(nearX + roomy * 0.7, z0 + 1.85, 1.3, 0.8, 1.0);
    const dz = Math.min(z1 - 1.6, z0 + D * 0.62);
    const dxx = (x0 + x1) / 2 + roomy * 0.6;
    if (dxx - 0.8 > clearX1 || dxx + 0.8 < clearX0 || dz < z1 - 2) {
      k.box(1.5, 0.08, 0.7, dxx, F + 0.95, dz, WOOD_L).box(1.4, 0.9, 0.6, dxx, F + 0.45, dz, WOOD_D).box(0.4, 0.04, 0.3, dxx - 0.3, F + 1.0, dz, '#efe2c4');
      glow.box(0.08, 0.16, 0.08, dxx + 0.5, F + 1.07, dz, '#ffe2a0');
      solid(dxx, dz, 1.5, 0.7, 1.0);
    }
  } else {
    // The chapel: pews in two rows either side of an aisle to an altar under a round window.
    const ax = door.x;
    k.box(2.0, 1.0, 0.8, ax, F + 0.5, z0 + 0.6, WOOD_L).box(2.2, 0.08, 0.95, ax, F + 1.04, z0 + 0.6, WOOD_D).box(1.6, 0.03, 0.5, ax, F + 1.09, z0 + 0.6, '#e8e0cc');
    k.box(0.1, 0.9, 0.1, ax, F + 1.55, z0 + 0.6, BRASS).box(0.5, 0.1, 0.1, ax, F + 1.75, z0 + 0.6, BRASS);
    for (const sx of [-0.7, 0.7]) { k.cyl(0.05, 0.06, 0.3, ax + sx, F + 1.23, z0 + 0.6, '#efe2c4', 6); glow.box(0.05, 0.1, 0.05, ax + sx, F + 1.43, z0 + 0.6, '#ffd27a'); }
    k.box(2.8, 0.02, 1.3, ax, F + 0.011, z0 + 1.0, '#7f2a2a');
    solid(ax, z0 + 0.6, 2.2, 0.95, 1.1);
    for (let z = z0 + 2.0; z < z1 - 0.9; z += 1.05) {
      for (const side of [-1, 1]) {
        const a = side < 0 ? x0 + 0.15 : ax + 0.6, b = side < 0 ? ax - 0.6 : x1 - 0.15;
        if (b - a < 0.8) continue;
        const cx = (a + b) / 2, w = b - a;
        k.box(w, 0.08, 0.42, cx, F + 0.46, z, WOOD).box(w, 0.6, 0.07, cx, F + 0.75, z + 0.2, WOOD_D);
        for (const ex of [a + 0.05, b - 0.05]) k.box(0.07, 0.48, 0.42, ex, F + 0.24, z, WOOD_D);
        solid(cx, z, w, 0.5, 0.9);
      }
    }
    // A ship model hung from the ceiling, as seafarers' chapels have.
    const my = CEIL - 1.0, mz = (z0 + z1) / 2;
    k.box(0.05, 0.75, 0.05, ax, CEIL - 0.4, mz, '#c9a96a').box(0.32, 0.22, 1.0, ax, my, mz, WOOD_D).box(0.04, 0.8, 0.04, ax, my + 0.45, mz, WOOD_D).box(0.03, 0.5, 0.42, ax, my + 0.5, mz, '#efe2c4');
  }

  // ── a lamp hung from the ceiling, and its pool of light on the floor.
  const lx = (x0 + x1) / 2, lz = (z0 + z1) / 2 + (s.kind === 'chapel' ? 1.0 : 0);
  k.box(0.03, 0.5, 0.03, lx, CEIL - 0.25, lz, IRON).box(0.32, 0.05, 0.32, lx, CEIL - 0.52, lz, IRON).box(0.3, 0.05, 0.3, lx, CEIL - 0.88, lz, IRON);
  glow.box(0.24, 0.3, 0.24, lx, CEIL - 0.7, lz, '#ffd27a');
  const pool = lightPool('#ffcf8a', Math.min(W, D) * 1.1);
  pool.mesh.position.set(lx, F + 0.02, lz);
  p.group.add(pool.mesh);

  const m = k.mesh(MAT), gm = glow.mesh(GLOW);
  if (m) p.group.add(m);
  if (gm) p.group.add(gm);

  // ── colliders: the walls (doorway open), the floor, and the room for the camera.
  const wt = 0.3;
  p.solids.push({ x: (x0 + x1) / 2, z: z0 - wt / 2, w: x1 - x0 + 2 * wt, d: wt, rot: 0, y0: 0, y1: CEIL + 0.5 });
  p.solids.push({ x: x0 - wt / 2, z: (z0 + s.zFace) / 2, w: wt, d: s.zFace - z0, rot: 0, y0: 0, y1: CEIL + 0.5 });
  p.solids.push({ x: x1 + wt / 2, z: (z0 + s.zFace) / 2, w: wt, d: s.zFace - z0, rot: 0, y0: 0, y1: CEIL + 0.5 });
  const fd = s.zFace - z1 + 0.05;
  if (dx0 - x0 > 0.05) p.solids.push({ x: (x0 + dx0) / 2, z: z1 + fd / 2, w: dx0 - x0, d: fd, rot: 0, y0: 0, y1: CEIL + 0.5 });
  if (x1 - dx1 > 0.05) p.solids.push({ x: (dx1 + x1) / 2, z: z1 + fd / 2, w: x1 - dx1, d: fd, rot: 0, y0: 0, y1: CEIL + 0.5 });
  p.solids.push({ x: door.x, z: z1 + fd / 2, w: door.w, d: fd, rot: 0, y0: dTop, y1: CEIL + 0.5 });
  p.platforms.push({ x: (x0 + x1) / 2, z: (z0 + s.zFace) / 2, w: x1 - x0, d: s.zFace - z0 + 0.05, rot: 0, top: F });
  (p.rooms ??= []).push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0, rot: 0, y0: F, y1: CEIL - 0.25 });
  // The pool's light follows the night through the piece's own update.
  const prev = p.update;
  p.update = (dt, time, night) => {
    prev?.(dt, time, night);
    pool.mat.opacity = 0.18 + 0.3 * night;
  };
}

// ───────────────────────── carving doorways and rooms out of a building ─────────────────────────

/** An axis-aligned box (piece-local) to cut out of a building's solid geometry. */
export interface Hole { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }

const V = new THREE.Vector3(), BB = new THREE.Box3();

/** Cut box a around hole h: up to six boxes covering a minus h. */
function subtract(a: Hole, h: Hole): Hole[] {
  if (a.x1 <= h.x0 || a.x0 >= h.x1 || a.y1 <= h.y0 || a.y0 >= h.y1 || a.z1 <= h.z0 || a.z0 >= h.z1) return [a];
  const out: Hole[] = [];
  const keep = (b: Hole) => { if (b.x1 - b.x0 > 0.002 && b.y1 - b.y0 > 0.002 && b.z1 - b.z0 > 0.002) out.push(b); };
  keep({ ...a, x1: h.x0 });
  keep({ ...a, x0: h.x1 });
  const xa = Math.max(a.x0, h.x0), xb = Math.min(a.x1, h.x1);
  keep({ ...a, x0: xa, x1: xb, y1: h.y0 });
  keep({ ...a, x0: xa, x1: xb, y0: h.y1 });
  const ya = Math.max(a.y0, h.y0), yb = Math.min(a.y1, h.y1);
  keep({ x0: xa, x1: xb, y0: ya, y1: yb, z0: a.z0, z1: h.z0 });
  keep({ x0: xa, x1: xb, y0: ya, y1: yb, z0: h.z1, z1: a.z1 });
  return out;
}

/**
 * Place `src` with matrix `full`, cutting it around the holes. Returns null when it doesn't
 * touch any hole (place it as usual), otherwise the pieces to place instead, each with its
 * own matrix (none at all when it vanishes into a hole). Boxes that sit square to the
 * building are cut exactly into boxes; anything else returns 'clip', to be placed whole
 * and then cut with carveTris.
 */
export function carve(src: THREE.BufferGeometry, full: THREE.Matrix4, holes: Hole[]): [THREE.BufferGeometry, THREE.Matrix4][] | 'clip' | null {
  if (!src.boundingBox) src.computeBoundingBox();
  BB.copy(src.boundingBox!).applyMatrix4(full);
  const a: Hole = { x0: BB.min.x, x1: BB.max.x, y0: BB.min.y, y1: BB.max.y, z0: BB.min.z, z1: BB.max.z };
  if (!holes.some((h) => subtract(a, h)[0] !== a)) return null;
  if (src instanceof THREE.BoxGeometry) {
    const p = src.parameters, s = new THREE.Vector3();
    full.decompose(V, new THREE.Quaternion(), s);
    const vol = p.width * p.height * p.depth * Math.abs(s.x * s.y * s.z);
    const aabb = (a.x1 - a.x0) * (a.y1 - a.y0) * (a.z1 - a.z0);
    if (Math.abs(aabb - vol) < vol * 0.002 + 1e-6) {
      let parts = [a];
      for (const h of holes) parts = parts.flatMap((b) => subtract(b, h));
      return parts.map((b) => [new THREE.BoxGeometry(b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0), new THREE.Matrix4().makeTranslation((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2)]);
    }
  }
  // Anything else that reaches into a hole is placed whole, then cut triangle by triangle.
  return 'clip';
}

type Vert = number[]; // x, y, z, r, g, b

/** The part of a polygon on one side of an axis plane (`sign` +1: above `at`; -1: below). */
function clipPoly(poly: Vert[], axis: number, at: number, sign: number): Vert[] {
  const out: Vert[] = [];
  for (let k = 0; k < poly.length; k++) {
    const p = poly[k], q = poly[(k + 1) % poly.length];
    const dp = (p[axis] - at) * sign, dq = (q[axis] - at) * sign;
    if (dp >= 0) out.push(p);
    if ((dp > 0 && dq < 0) || (dp < 0 && dq > 0)) {
      const f = dp / (dp - dq);
      const v = p.map((n, j) => n + (q[j] - n) * f);
      v[axis] = at;
      out.push(v);
    }
  }
  return out.length >= 3 ? out : [];
}

/** Cut the holes out of an already-placed geometry, triangle by triangle, exactly. */
export function carveTris(geo: THREE.BufferGeometry, holes: Hole[]): void {
  const pos = geo.getAttribute('position'), col = geo.getAttribute('color');
  const keepP: number[] = [], keepC: number[] = [];
  let changed = false;
  for (let k = 0; k < pos.count; k += 3) {
    const tri: Vert[] = [0, 1, 2].map((j) => [pos.getX(k + j), pos.getY(k + j), pos.getZ(k + j), col ? col.getX(k + j) : 0, col ? col.getY(k + j) : 0, col ? col.getZ(k + j) : 0]);
    let polys: Vert[][] = [tri];
    for (const h of holes) {
      const lo = [h.x0, h.y0, h.z0], hi = [h.x1, h.y1, h.z1];
      const next: Vert[][] = [];
      for (const poly of polys) {
        // Wholly to one side of the hole: untouched.
        if ([0, 1, 2].some((ax) => poly.every((v) => v[ax] <= lo[ax]) || poly.every((v) => v[ax] >= hi[ax]))) { next.push(poly); continue; }
        changed = true;
        let rest = poly;
        for (let ax = 0; ax < 3 && rest.length; ax++) {
          const below = clipPoly(rest, ax, lo[ax], -1);
          if (below.length) next.push(below);
          rest = clipPoly(rest, ax, lo[ax], 1);
          if (!rest.length) break;
          const above = clipPoly(rest, ax, hi[ax], 1);
          if (above.length) next.push(above);
          rest = clipPoly(rest, ax, hi[ax], -1);
        }
      }
      polys = next;
    }
    for (const poly of polys) {
      for (let j = 1; j < poly.length - 1; j++) {
        const A = poly[0], B = poly[j], Cc = poly[j + 1];
        // Skip slivers left by the cuts.
        const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = Cc[0] - A[0], vy = Cc[1] - A[1], vz = Cc[2] - A[2];
        if (Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) < 1e-7) continue;
        for (const v of [A, B, Cc]) { keepP.push(v[0], v[1], v[2]); keepC.push(v[3], v[4], v[5]); }
      }
    }
  }
  if (!changed) return;
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(keepP), 3));
  if (col) geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(keepC), 3));
  geo.deleteAttribute('normal');
}

/**
 * The two holes a building needs to be entered: the room (its inside, floor to ceiling)
 * and the doorway through the front wall.
 */
export function roomHoles(s: RoomSpec): Hole[] {
  const { x0, x1, z0, z1, floor, ceil, door } = s;
  return [
    // A little wider than the room, so the shell's cut faces sit behind the lining, not on it.
    { x0: x0 - 0.05, x1: x1 + 0.05, y0: floor - 0.02, y1: ceil, z0: z0 - 0.05, z1: z1 + 0.05 },
    { x0: door.x - door.w / 2, x1: door.x + door.w / 2, y0: floor - 0.02, y1: floor + door.h, z0: z1 - 0.2, z1: s.zFace + 0.3 },
  ];
}
