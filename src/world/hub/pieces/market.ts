/**
 * Tidehaven's market square kit: the star-fish fountain, five stalls, a lamp post, the
 * notice board, two townhouses and a clutter of crates. Every piece is built in local
 * space (origin at the footprint centre, front toward +Z) from flat-coloured low-poly
 * solids merged into one mesh per shared material.
 */
import * as THREE from 'three';
import { glowMaterial, glowSprite, lightPool } from '../glow';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toonMaterial } from '../../../render/materials';
import { surfaceMaterial } from '../../../render/surfaces';
import type { HubKit, HubPiece } from '../types';
import { buildRoom, carve, carveTris, roomHoles, type Hole, type RoomSpec } from '../interior';

// ───────────────────────── shared materials ─────────────────────────

/** Everything lit: one vertex-coloured toon material for the whole kit. */
const MAT = surfaceMaterial();
/** Lit, tinted per instance: water drops, ripples, smoke and steam puffs. */
const MAT_INST = toonMaterial({ emissive: '#30383c' });
/** Glowing bits (lantern glass, coals, gold stars, sky-glass): dimmer by day. */
const GLOW = new THREE.MeshBasicMaterial({ vertexColors: true });
/** Window panes: dusky glass by day, lamplit at night. */
const WIN = new THREE.MeshBasicMaterial({ color: '#40566a' });
/** Soft additive halo around lamps, only visible at night. */
const HALO = glowMaterial('#ffd27a');
/** Warm light on the ground under shop lanterns. */
const SHOP_POOL = lightPool('#ffc070', 5.5);

const WIN_DAY = new THREE.Color('#40566a'), WIN_NIGHT = new THREE.Color('#ffcf7a');

function setNight(night: number, time: number): void {
  const n = Math.min(1, Math.max(0, night));
  GLOW.color.setScalar(0.8 + 0.2 * n + n * 0.04 * Math.sin(time * 7.3));
  WIN.color.copy(WIN_DAY).lerp(WIN_NIGHT, n);
  HALO.opacity = n * (0.5 + 0.06 * Math.sin(time * 5.1));
  SHOP_POOL.mat.opacity = n * (0.28 + 0.03 * Math.sin(time * 6.3));
}

// ───────────────────────── palette ─────────────────────────

const WOOD = '#8a6a44', WOOD_D = '#6a4a30', WOOD_L = '#a98458', TIMBER = '#5a3e28';
const PLASTER = '#efe2c4', STONE = '#b8ad98', STONE_D = '#8f8678', TERRA = '#b5563a', TERRA_D = '#9a4530';
const CREAM = '#f4ead2', BRASS = '#d9b25a', GOLD = '#f0c648', IRON = '#3a3a44', COPPER = '#c8763a';
const LAMP = '#ffd27a', LEAF = '#4f8f4a', LEAF_D = '#3a7040', ROPE = '#c9a96a', CANVAS = '#d8c090';
const A_RED = '#c84a3a', A_BLUE = '#2f6fa8', A_YEL = '#e0b040', A_GRN = '#4a8a5a', A_PUR = '#8a4aa0';
const WATER = '#4fb8d8', FOAM = '#e8fbff';

// ───────────────────────── geometry builder ─────────────────────────

type Col = string | ((x: number, y: number, z: number) => string);
const colors = new Map<string, THREE.Color>();
function C(hex: string): THREE.Color {
  let c = colors.get(hex);
  if (!c) { c = new THREE.Color(hex); colors.set(hex, c); }
  return c;
}
const UP = new THREE.Vector3(0, 1, 0);

/** Collects flat-coloured solids (per-face colour) and merges them into one mesh. */
class Geo {
  private parts: THREE.BufferGeometry[] = [];
  private stack: THREE.Matrix4[] = [new THREE.Matrix4()];
  tris = 0;

  /** Enter a sub-frame: translate, then yaw / pitch / roll, then uniform scale. */
  push(x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, s = 1): this {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(s, s, s));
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
  /** Tiny faceted blob: flowers, fruit, pearls. */
  gem(col: Col, r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, rz = 0): this {
    return this.add(new THREE.OctahedronGeometry(r, 0), col, x, y, z, 0, 0, rz, sx, sy, sz);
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

/** Triangular prism: base w wide on the ground plane, h high, ridge along Z, d deep. */
function prismGeo(w: number, h: number, d: number): THREE.BufferGeometry {
  const a = w / 2, e = d / 2;
  const A0 = [-a, 0, e], B0 = [a, 0, e], C0 = [0, h, e], A1 = [-a, 0, -e], B1 = [a, 0, -e], C1 = [0, h, -e];
  const tris = [A0, B0, C0, B1, A1, C1, A1, A0, C0, A1, C0, C1, B0, B1, C1, B0, C1, C0, A0, A1, B1, A0, B1, B0];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tris.flat()), 3));
  g.computeVertexNormals();
  return g;
}

/** Reverse the winding (for the underside of an open cone). */
function flipped(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const geo = src.index ? src.toNonIndexed() : src;
  const p = geo.getAttribute('position');
  for (let k = 0; k < p.count; k += 3) {
    const x = p.getX(k + 1), y = p.getY(k + 1), z = p.getZ(k + 1);
    p.setXYZ(k + 1, p.getX(k + 2), p.getY(k + 2), p.getZ(k + 2));
    p.setXYZ(k + 2, x, y, z);
  }
  return geo;
}

function makePiece(w: number, d: number, meshes: (THREE.Object3D | null)[]): HubPiece {
  const group = new THREE.Group();
  for (const m of meshes) if (m) group.add(m);
  return { group, solids: [], circles: [], platforms: [], spots: [], footprint: { w, d }, lanterns: [] };
}

// ───────────────────────── animated instances ─────────────────────────

const M4 = new THREE.Matrix4();
const TC = new THREE.Color();
const PUFF_GEO = new THREE.IcosahedronGeometry(1, 0);
const DROP_GEO = new THREE.OctahedronGeometry(1, 0);
const RING_GEO = new THREE.RingGeometry(0.78, 1, 8).rotateX(-Math.PI / 2);

function instances(geo: THREE.BufferGeometry, n: number, color: string): THREE.InstancedMesh {
  const m = new THREE.InstancedMesh(geo, MAT_INST, n);
  const c = C(color);
  M4.makeScale(0, 0, 0);
  for (let i = 0; i < n; i++) { m.setMatrixAt(i, M4); m.setColorAt(i, c); }
  return m;
}
function place(m: THREE.InstancedMesh, i: number, x: number, y: number, z: number, sx: number, sy = sx, sz = sx): void {
  M4.makeScale(sx, sy, sz).setPosition(x, y, z);
  m.setMatrixAt(i, M4);
}
/** A column of puffs rising from (x, y, z): they swell, drift and shrink away. */
function puffColumn(m: THREE.InstancedMesh, first: number, n: number, time: number, x: number, y: number, z: number, rise: number, size: number, dx: number, dz: number, speed: number): void {
  for (let i = 0; i < n; i++) {
    const t = (time * speed + i / n) % 1;
    const s = size * Math.sin(Math.PI * Math.min(1, t * 1.15)) * (0.6 + 0.4 * t) + 0.0001;
    const wob = Math.sin(time * 1.3 + i * 2.4) * 0.12 * t;
    place(m, first + i, x + dx * t + wob, y + rise * t, z + dz * t + wob * 0.6, s);
  }
}

// ───────────────────────── small shared props ─────────────────────────

function crate(g: Geo, x: number, y: number, z: number, s: number, ry = 0, col = WOOD): void {
  g.push(x, y, z, ry);
  g.box(col, s, s, s, 0, s / 2, 0);
  const e = s * 0.09, o = s / 2;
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
/** A little fish lying along X (nose at +X), flat in the XY plane. */
function fish(g: Geo, x: number, y: number, z: number, len: number, col: string, ry = 0, rx = 0, rz = 0, thick = 0.1): void {
  g.push(x, y, z, ry, rx, rz);
  g.gem(col, 1, 0, 0, 0, len * 0.5, len * 0.19, len * thick);
  g.add(new THREE.ConeGeometry(1, 1, 4), col, -len * 0.56, 0, 0, 0, 0, -Math.PI / 2, len * 0.2, len * 0.28, len * thick * 0.6);
  g.pop();
}
/** Eight-pointed star, flat in the XY plane. */
function star(g: Geo, col: string, x: number, y: number, z: number, r: number, thick = 0.3): void {
  g.gem(col, r, x, y, z, 1, 0.3, thick).gem(col, r, x, y, z, 0.3, 1, thick);
  g.gem(col, r * 0.62, x, y, z, 1, 0.34, thick, Math.PI / 4).gem(col, r * 0.62, x, y, z, 0.34, 1, thick, Math.PI / 4);
}
function flowers(g: Geo, x: number, y: number, z: number, w: number, hues: string[]): void {
  const n = Math.max(2, Math.round(w / 0.32));
  for (let i = 0; i < n; i++) {
    const fx = x - w / 2 + (i + 0.5) * (w / n);
    g.gem(i % 2 ? LEAF : LEAF_D, 0.17, fx, y + 0.04, z, 1.1, 0.9, 0.9);
    g.gem(hues[i % hues.length], 0.085, fx + (i % 2 ? 0.05 : -0.04), y + 0.2, z + 0.05);
  }
}
/** A boxed lantern: iron cap and base on `g`, glowing glass on `glow`. Centre of the glass at (x, y, z). */
function lantern(g: Geo, glow: Geo, x: number, y: number, z: number, s = 0.2): void {
  glow.cyl(LAMP, s * 0.8, s * 0.6, s * 1.5, 4, x, y, z, 0, Math.PI / 4);
  g.cyl(IRON, 0.02, s, s * 0.6, 4, x, y + s * 1.05, z, 0, Math.PI / 4).box(IRON, s * 1.1, s * 0.2, s * 1.1, x, y - s * 0.82, z);
}
/** A hanging signboard centred on (x, y, z), facing ±Z, with an icon drawn in its local frame. */
function sign(g: Geo, x: number, y: number, z: number, border: string, icon: (g: Geo) => void): void {
  g.push(x, y, z);
  g.box(IRON, 0.035, 0.24, 0.035, -0.3, 0.44, 0).box(IRON, 0.035, 0.24, 0.035, 0.3, 0.44, 0);
  g.box(border, 0.96, 0.72, 0.06, 0, 0, 0).box(CREAM, 0.82, 0.58, 0.075, 0, 0, 0);
  icon(g);
  g.pop();
}


// ───────────────────────── fountain water ─────────────────────────

const WATER_GLSL = /* glsl */ `
uniform float uTime;
varying vec3 vWaterP;
float wHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float wNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wHash(i), wHash(i + vec2(1.0, 0.0)), f.x), mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
`;

/**
 * A pool's surface: deeper blue toward the middle, drifting caustic lines, ripples
 * spreading from where each stream lands, and foam along the rim.
 * `rim` is the pool's radius; `hits` are the landing points (x, z), up to four.
 */
function poolMaterial(rim: number, hits: [number, number][], inner = 0): THREE.MeshToonMaterial {
  const m = toonMaterial({ color: '#ffffff', emissive: '#0c2a34' });
  const uTime = { value: 0 };
  m.userData.uTime = uTime;
  const hitSrc = [0, 1, 2, 3].map((k) => {
    const h = hits[k];
    return h ? `vec2(${h[0].toFixed(3)}, ${h[1].toFixed(3)})` : 'vec2(999.0)';
  }).join(', ');
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWaterP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWaterP = transformed;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + WATER_GLSL)
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec2 q = vWaterP.xz;
        float r = length(q);
        vec3 deep = vec3(0.16, 0.52, 0.66), shallow = vec3(0.36, 0.76, 0.86);
        vec3 col = mix(shallow, deep, smoothstep(${rim.toFixed(2)}, ${(inner + 0.3).toFixed(2)}, r));
        // Caustics: two drifting, warped line fields; bright where they cross.
        vec2 w = q * 2.2 + vec2(wNoise(q * 1.3 + uTime * 0.25), wNoise(q * 1.3 - uTime * 0.2)) * 1.6;
        float c1 = abs(sin(w.x * 3.1 + uTime * 0.9)), c2 = abs(sin(w.y * 2.7 - uTime * 0.7));
        float caus = pow(1.0 - min(c1, c2), 6.0);
        col += vec3(0.55, 0.85, 0.9) * caus * 0.45;
        // Ripples from each stream.
        vec2 hits[4] = vec2[4](${hitSrc});
        float rip = 0.0;
        for (int k = 0; k < 4; k++) {
          float d = length(q - hits[k]);
          float ring = sin(d * 22.0 - uTime * 9.0 - float(k) * 1.7);
          rip += smoothstep(0.55, 1.0, ring) * exp(-d * 2.2);
          rip += smoothstep(0.16, 0.0, d) * 0.8; // the white churn right where it lands
        }
        col = mix(col, vec3(0.92, 0.99, 1.0), clamp(rip, 0.0, 1.0) * 0.75);
        // Foam along the rim and around the pedestal, gently breathing.
        float edge = smoothstep(${(rim - 0.18).toFixed(2)}, ${rim.toFixed(2)}, r * (1.0 + 0.03 * sin(atan(q.y, q.x) * 9.0 + uTime * 2.0)));
        ${inner > 0 ? `edge = max(edge, smoothstep(${(inner + 0.16).toFixed(2)}, ${inner.toFixed(2)}, r));` : ''}
        col = mix(col, vec3(0.9, 0.97, 1.0), edge * (0.55 + 0.2 * wNoise(q * 6.0 + uTime)));
        // A glint of sky.
        col += vec3(0.25) * smoothstep(0.78, 0.95, wNoise(q * 3.0 + vec2(uTime * 0.4, 0.0)));
        diffuseColor.rgb = col;
      }`);
  };
  m.customProgramCacheKey = () => `pool-${rim}-${inner}-${hitSrc}`;
  return m;
}

/** A falling stream: a tube with bright bands racing down it. */
const STREAM_MAT = (() => {
  const m = toonMaterial({ color: '#ffffff', emissive: '#1a4a58', transparent: true, opacity: 0.85, depthWrite: false });
  const uTime = { value: 0 };
  m.userData.uTime = uTime;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vStreamUv;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvStreamUv = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec2 vStreamUv;')
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        float along = vStreamUv.x, round = vStreamUv.y;
        float band = smoothstep(0.55, 1.0, sin(along * 40.0 - uTime * 16.0 + sin(round * 6.283) * 1.5));
        float sheen = smoothstep(0.6, 1.0, sin(round * 6.283 + 1.0));
        diffuseColor.rgb = mix(vec3(0.42, 0.8, 0.9), vec3(0.95, 1.0, 1.0), clamp(band * 0.7 + sheen * 0.5, 0.0, 1.0));
        diffuseColor.a *= 0.75 + 0.25 * band;
      }`);
  };
  m.customProgramCacheKey = () => 'fountain-stream';
  return m;
})();

// ───────────────────────── fountain ─────────────────────────

function fountain(): HubPiece {
  const g = new Geo(), glow = new Geo();
  const N = 8, RO = 3.5, apo = RO * Math.cos(Math.PI / N), segLen = 2 * apo * Math.tan(Math.PI / N);
  const wallT = 0.55, wallH = 0.5, mid = apo - wallT / 2;
  const p = makePiece(7.2, 7.2, []);

  // Octagonal basin: wall, lighter capstones, a gold star inlaid on every face.
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2, sx = Math.sin(a), cz = Math.cos(a);
    g.push(sx * mid, 0, cz * mid, a);
    g.box(i % 2 ? STONE : '#aea38e', segLen, wallH, wallT, 0, wallH / 2, 0);
    g.box('#cfc5b0', segLen + 0.06, 0.09, wallT + 0.12, 0, wallH + 0.01, 0);
    g.box(STONE_D, segLen + 0.04, 0.12, wallT + 0.1, 0, 0.06, 0);
    g.pop();
    glow.push(sx * (apo + 0.03), 0.27, cz * (apo + 0.03), a);
    star(glow, GOLD, 0, 0, 0, 0.15, 0.25);
    glow.pop();
    p.solids.push({ x: sx * mid, z: cz * mid, w: segLen, d: wallT + 0.1, rot: a, y0: 0, y1: wallH + 0.05 });
    p.platforms.push({ x: sx * mid, z: cz * mid, w: segLen, d: wallT + 0.12, rot: a, top: wallH + 0.055 });
  }
  g.cyl(STONE_D, apo - 0.3, apo - 0.3, 0.1, 8, 0, 0.05, 0, 0, Math.PI / 8);
  g.cyl((_x, y) => (y > 0 ? WATER : '#3c9cc0'), RO - wallT - 0.02, RO - wallT - 0.02, 0.04, 8, 0, 0.36, 0, 0, Math.PI / 8);

  const BR_D0 = '#3a7a70';
  // Pedestal and the upper bowl.
  g.cyl(STONE_D, 1.0, 1.15, 0.6, 8, 0, 0.3, 0).cyl(STONE, 0.8, 0.95, 0.25, 8, 0, 0.72, 0);
  g.cyl('#aea38e', 0.42, 0.55, 0.75, 8, 0, 1.22, 0).cyl(STONE, 0.6, 0.42, 0.14, 8, 0, 1.66, 0);
  g.cyl('#cfc5b0', 1.45, 0.55, 0.42, 8, 0, 1.92, 0, 0, Math.PI / 8);
  g.cyl(STONE, 1.52, 1.45, 0.1, 8, 0, 2.17, 0, 0, Math.PI / 8);
  g.cyl(WATER, 1.3, 1.3, 0.03, 8, 0, 2.225, 0, 0, Math.PI / 8);
  for (let i = 0; i < 4; i++) { // spout lips
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    g.push(Math.sin(a) * 1.5, 2.13, Math.cos(a) * 1.5, a);
    g.box(STONE_D, 0.34, 0.12, 0.3, 0, 0, 0).box(WATER, 0.2, 0.05, 0.3, 0, 0.065, 0.02);
    g.pop();
  }
  g.cyl(STONE_D, 0.5, 0.62, 0.3, 6, 0, 2.3, 0).cyl(BR_D0, 0.2, 0.42, 0.4, 6, 0.1, 2.62, 0);
  g.cyl(FOAM, 0.66, 0.74, 0.05, 6, 0, 2.25, 0);

  // The statue: a bronze fish leaping for a golden star (the fallen light of Aurelon).
  const BR = '#4f9a8c', BR_D = '#3a7a70', BR_L = '#74b8a4';
  const cx = 1.4, cy = 3.85, R = 1.6, a0 = (218 * Math.PI) / 180, a1 = (138 * Math.PI) / 180;
  const radii = [0.07, 0.17, 0.27, 0.33, 0.31, 0.22, 0.09];
  const px: number[] = [], py: number[] = [];
  for (let i = 0; i < radii.length; i++) {
    const a = a0 + ((a1 - a0) * i) / (radii.length - 1);
    px.push(cx + R * Math.cos(a)); py.push(cy + R * Math.sin(a));
  }
  for (let i = 0; i < radii.length - 1; i++) g.limb(i % 2 ? BR : BR_L, px[i], py[i], 0, px[i + 1], py[i + 1], 0, radii[i], radii[i + 1], 6);
  const cone4 = (): THREE.BufferGeometry => new THREE.ConeGeometry(1, 1, 4);
  // tail flukes, dorsal and side fins
  g.add(cone4(), BR_D, px[0] - 0.24, py[0] - 0.26, 0, 0, 0, -0.75, 0.32, 0.75, 0.08);
  g.add(cone4(), BR_D, px[0] + 0.3, py[0] - 0.2, 0, 0, 0, 0.95, 0.32, 0.75, 0.08);
  g.add(cone4(), BR_D, px[3] - 0.34, py[3] + 0.05, 0, 0, 0, 1.25, 0.34, 0.5, 0.06);
  g.add(cone4(), BR_D, px[4] + 0.12, py[4] - 0.1, 0.32, 0.9, 0, -1.9, 0.2, 0.5, 0.05);
  g.add(cone4(), BR_D, px[4] + 0.12, py[4] - 0.1, -0.32, -0.9, 0, -1.9, 0.2, 0.5, 0.05);
  glow.gem(GOLD, 0.08, px[5] - 0.02, py[5] - 0.04, 0.2).gem(GOLD, 0.08, px[5] - 0.02, py[5] - 0.04, -0.2);
  // the star above its nose, on a thin spray of water
  const sxp = px[6] + 0.34, syp = py[6] + 0.62;
  star(glow, GOLD, sxp, syp, 0, 0.5, 0.3);
  glow.gem('#fff2b0', 0.2, sxp, syp, 0, 1, 1, 0.9);

  // The water: a moving surface in the basin and the bowl, four arcing streams, and splashes.
  const SPOUT_R = 1.62, LAND_R = 2.37, SPOUT_Y = 2.14, POOL_Y = 0.385;
  const arc = (t: number) => ({ r: SPOUT_R + 0.75 * t, y: SPOUT_Y + 0.25 * t - 2.0 * t * t + (t > 0.98 ? -0.05 : 0) });
  const hits: [number, number][] = [];
  const streams: THREE.Mesh[] = [];
  for (let s = 0; s < 4; s++) {
    const a = Math.PI / 4 + (s * Math.PI) / 2, sx = Math.sin(a), cz = Math.cos(a);
    hits.push([sx * LAND_R, cz * LAND_R]);
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 16; k++) { const { r, y } = arc(k / 16); pts.push(new THREE.Vector3(sx * r, y, cz * r)); }
    const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.055, 6, false);
    // Thicker at the lip, thinning as it falls.
    const pos = tube.getAttribute('position'), uv = tube.getAttribute('uv');
    const centre = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      const t = uv.getX(i);
      const { r, y } = arc(t);
      centre.set(sx * r, y, cz * r);
      const v = new THREE.Vector3().fromBufferAttribute(pos, i).sub(centre).multiplyScalar(1.5 - 0.7 * t);
      pos.setXYZ(i, centre.x + v.x, centre.y + v.y, centre.z + v.z);
    }
    tube.computeVertexNormals();
    const mesh = new THREE.Mesh(tube, STREAM_MAT);
    mesh.renderOrder = 2;
    streams.push(mesh);
  }
  const basinR = RO - wallT - 0.04;
  const basinMat = poolMaterial(basinR, hits, 1.0);
  const basin = new THREE.Mesh(new THREE.CircleGeometry(basinR, 8, Math.PI / 8).rotateX(-Math.PI / 2), basinMat);
  basin.position.y = POOL_Y;
  const bowlMat = poolMaterial(1.3, [[0, 0]], 0.66);
  const bowl = new THREE.Mesh(new THREE.CircleGeometry(1.3, 8, Math.PI / 8).rotateX(-Math.PI / 2), bowlMat);
  bowl.position.y = 2.235;
  const drops = instances(DROP_GEO, 4 * 6 + 4, '#dff6ff');
  const rings = instances(RING_GEO, 10, FOAM);
  const halo = glowSprite(HALO, 2.6);
  halo.position.set(sxp, syp, 0);
  for (const m of [g.mesh(MAT), glow.mesh(GLOW), drops, rings, halo, basin, bowl, ...streams]) if (m) p.group.add(m);

  p.circles.push({ x: 0, z: 0, r: 1.15, y0: 0, y1: 5.7 });
  p.spots.push({ id: 'use:fountain', x: 0, y: 0, z: 4.4, facing: 0 });

  const foam = C(FOAM), water = C(WATER);
  const animate = (time: number): void => {
    for (let s = 0; s < 4; s++) {
      const a = Math.PI / 4 + (s * Math.PI) / 2, sx = Math.sin(a), cz = Math.cos(a);
      // Splashes: droplets kicked up where the stream lands, each on its own little arc.
      for (let k = 0; k < 6; k++) {
        const t = (time * 1.6 + k / 6 + s * 0.17) % 1;
        const ang = a + (k - 2.5) * 0.9 + Math.sin(k * 7.1 + s) * 0.3;
        const out = 0.05 + 0.32 * t;
        const y = 0.39 + (0.42 + 0.12 * Math.sin(k * 3.3)) * 4 * t * (1 - t);
        const sz = 0.045 * (1 - t * 0.6);
        place(drops, s * 6 + k, sx * 2.37 + Math.sin(ang) * out, y, cz * 2.37 + Math.cos(ang) * out, sz, sz * 1.6, sz);
      }
      for (let k = 0; k < 2; k++) {
        const t = (time * 0.7 + k / 2 + s * 0.21) % 1;
        const sc = 0.2 + 0.75 * t;
        place(rings, s * 2 + k, sx * 2.37, 0.392 + k * 0.002, cz * 2.37, sc, 1, sc);
        rings.setColorAt(s * 2 + k, TC.copy(foam).lerp(water, t * t));
      }
      // the little spray that carries the star
      const t = (time * 1.3 + s / 4) % 1;
      place(drops, 24 + s, px[6] + 0.3 * t + 0.02, py[6] + 0.1 + 0.42 * t, (s % 2 ? 0.05 : -0.05) * t, 0.05, 0.1, 0.05);
    }
    for (let k = 0; k < 2; k++) {
      const t = (time * 0.35 + k / 2) % 1;
      const sc = 1.25 + 1.5 * t;
      place(rings, 8 + k, 0, 0.39, 0, sc, 1, sc);
      rings.setColorAt(8 + k, TC.copy(foam).lerp(water, 0.3 + 0.7 * t));
    }
    drops.instanceMatrix.needsUpdate = true;
    rings.instanceMatrix.needsUpdate = true;
    if (rings.instanceColor) rings.instanceColor.needsUpdate = true;
  };
  animate(0);
  drops.computeBoundingSphere(); rings.computeBoundingSphere();
  p.update = (_dt, time, night) => {
    setNight(night, time);
    animate(time);
    basinMat.userData.uTime.value = bowlMat.userData.uTime.value = STREAM_MAT.userData.uTime.value = time;
  };
  return p;
}

// ───────────────────────── market stalls ─────────────────────────

const CT = 0.93; // counter top

interface Stall { g: Geo; glow: Geo; p: HubPiece }

/** The shared stall: four posts, a striped ridge awning, a front counter, a back wall and a sign mast. */
function stallBase(awn: string, awnDark: string, icon: (g: Geo) => void): Stall {
  const g = new Geo(), glow = new Geo();
  const p = makePiece(5.4, 4.4, []);
  // posts, ridge and rafters
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) g.box(WOOD_D, 0.14, 2.45, 0.14, sx * 2.3, 1.225, sz * 1.8);
    g.limb(WOOD_D, sx * 2.3, 2.42, 1.8, sx * 2.3, 3.14, 0, 0.055).limb(WOOD_D, sx * 2.3, 2.42, -1.8, sx * 2.3, 3.14, 0, 0.055);
  }
  g.box(WOOD_D, 4.9, 0.1, 0.1, 0, 3.12, 0).box(WOOD_D, 4.7, 0.1, 0.1, 0, 2.38, 1.8).box(WOOD_D, 4.7, 0.1, 0.1, 0, 2.38, -1.8);
  // striped awning: two slopes of eight strips
  const run = 2.15, drop = 0.75, len = Math.hypot(run, drop), tilt = Math.atan2(drop, run), sw = 5.2 / 8;
  for (let i = 0; i < 8; i++) {
    const x = -2.6 + (i + 0.5) * sw, col = i % 2 ? CREAM : awn;
    g.box(col, sw, 0.06, len, x, 3.2 - drop / 2, run / 2, tilt).box(col, sw, 0.06, len, x, 3.2 - drop / 2, -run / 2, -tilt);
  }
  // valance with pennant points along the front, a plain band along the back
  g.box(awnDark, 5.2, 0.2, 0.05, 0, 2.36, run).box(awnDark, 5.2, 0.2, 0.05, 0, 2.36, -run);
  for (let i = 0; i < 8; i++) g.box(i % 2 ? awn : CREAM, 0.42, 0.42, 0.04, -2.6 + (i + 0.5) * sw, 2.27, run - 0.03, 0, 0, Math.PI / 4);
  // counter
  g.box(WOOD, 4.6, 0.85, 0.75, 0, 0.425, 1.3).box(WOOD_L, 4.8, 0.08, 0.92, 0, CT - 0.04, 1.3);
  for (let i = 0; i < 5; i++) g.box(WOOD_D, 0.07, 0.8, 0.04, -2.1 + i * 1.05, 0.42, 1.685);
  g.box(WOOD_D, 4.64, 0.1, 0.78, 0, 0.05, 1.3);
  // back wall: planks below, cloth above, one shelf
  g.box(WOOD, 4.6, 1.15, 0.1, 0, 0.575, -1.8).box(WOOD_D, 4.64, 0.08, 0.14, 0, 1.15, -1.8);
  g.box(awnDark, 4.5, 1.2, 0.04, 0, 1.78, -1.8);
  g.box(WOOD_L, 4.4, 0.07, 0.5, 0, 1.2, -1.5);
  // sign mast above the front-left post
  g.box(WOOD_D, 0.12, 1.75, 0.12, -2.3, 3.3, 1.8).box(WOOD_D, 1.35, 0.09, 0.09, -1.7, 4.08, 1.8);
  g.limb(WOOD_D, -2.3, 3.55, 1.8, -1.85, 4.05, 1.8, 0.035);
  sign(g, -1.6, 3.48, 1.8, awn, icon);
  // two lanterns hung from the front beam, to shop by after dark
  for (const sx of [-1.55, 1.55]) {
    g.box(IRON, 0.02, 0.18, 0.02, sx, 2.24, 1.8);
    lantern(g, glow, sx, 2.0, 1.8, 0.14);
    const h = glowSprite(HALO, 2.2); h.position.set(sx, 2.0, 1.8); p.group.add(h);
    p.lanterns!.push({ x: sx, y: 2.0, z: 1.8 });
  }
  const pool = new THREE.Mesh(SHOP_POOL.mesh.geometry, SHOP_POOL.mat);
  pool.scale.set(6.5, 1, 4.5); pool.position.set(0, 0.03, 2.1); pool.renderOrder = 1;
  p.group.add(pool);

  p.solids.push({ x: 0, z: 1.3, w: 4.8, d: 0.92, rot: 0, y0: 0, y1: CT + 0.05 });
  p.solids.push({ x: 0, z: -1.78, w: 4.8, d: 0.3, rot: 0, y0: 0, y1: 2.4 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.circles.push({ x: sx * 2.3, z: sz * 1.8, r: 0.13, y0: 0, y1: sx < 0 && sz > 0 ? 4.1 : 2.5 });
  p.spots.push({ id: 'npc:keeper', x: 0, y: 0, z: 0.25, facing: Math.PI });
  p.spots.push({ id: 'use:shop', x: 0, y: 0, z: 2.75, facing: 0 });
  return { g, glow, p };
}

function finishStall(s: Stall, extra: (THREE.Object3D | null)[] = []): HubPiece {
  for (const m of [s.g.mesh(MAT), s.glow.mesh(GLOW), ...extra]) if (m) s.p.group.add(m);
  if (!s.p.update) s.p.update = (_dt, time, night) => setNight(night, time);
  return s.p;
}

function stallFish(): HubPiece {
  const s = stallBase(A_BLUE, '#24567f', (g) => { g.gem(A_BLUE, 1, 0.07, 0, 0, 0.3, 0.17, 0.065); g.add(new THREE.ConeGeometry(1, 1, 4), A_BLUE, -0.27, 0, 0, 0, 0, -Math.PI / 2, 0.16, 0.2, 0.06); });
  const { g, p } = s;
  const hues = ['#b8c8d8', '#ff8a3a', '#3fb6ff', '#e8d070'];
  // two tilted ice trays of fish
  for (const [tx, n] of [[-1.3, 0], [1.3, 2]] as const) {
    g.push(tx, CT + 0.14, 1.3, 0, 0.2);
    g.box(WOOD_D, 1.7, 0.16, 0.8, 0, 0, 0).box('#dff2f8', 1.58, 0.1, 0.68, 0, 0.1, 0);
    for (let i = 0; i < 4; i++) g.gem('#f4fcff', 0.09, -0.66 + i * 0.44, 0.17, -0.27 + (i % 2) * 0.5);
    for (let i = 0; i < 5; i++) fish(g, -0.6 + i * 0.3, 0.18, i % 2 ? 0.1 : -0.06, 0.52 + (i % 3) * 0.06, hues[(i + n) % 4], Math.PI / 2 + (i % 2 ? 0.25 : -0.2), Math.PI / 2);
    g.pop();
  }
  // a big prize catch laid across the middle
  fish(g, 0, CT + 0.09, 1.42, 0.95, '#ff8a3a', 0.1, Math.PI / 2);
  g.box(LEAF, 0.9, 0.02, 0.4, 0, CT + 0.01, 1.42);
  // hanging brass scale
  g.box(IRON, 0.03, 0.42, 0.03, 0.75, 2.12, 1.8).box(BRASS, 0.7, 0.05, 0.05, 0.75, 1.9, 1.8).cyl(BRASS, 0.05, 0.05, 0.12, 5, 0.75, 1.93, 1.8);
  for (const sx of [-1, 1]) {
    g.box(IRON, 0.02, 0.36, 0.02, 0.75 + sx * 0.32, 1.7, 1.8);
    g.cyl(BRASS, 0.18, 0.06, 0.07, 6, 0.75 + sx * 0.32, 1.5, 1.8);
  }
  fish(g, 1.07, 1.57, 1.8, 0.3, '#3fb6ff', 0, Math.PI / 2);
  // dried fish strung along the back cloth
  g.box(ROPE, 3.6, 0.025, 0.025, 0, 2.2, -1.72);
  for (let i = 0; i < 6; i++) fish(g, -1.5 + i * 0.6, 1.93, -1.72, 0.44, i % 2 ? '#c8a878' : '#d8b890', 0, 0, Math.PI / 2);
  // shelf: buckets and a net float; crates and a brine barrel on the ground
  g.cyl(STONE_D, 0.2, 0.16, 0.3, 6, -1.6, 1.39, -1.5).cyl('#dff2f8', 0.17, 0.17, 0.03, 6, -1.6, 1.53, -1.5);
  g.cyl(STONE_D, 0.2, 0.16, 0.3, 6, -1.05, 1.39, -1.5);
  g.ball('#d8603a', 0.17, 1.5, 1.4, -1.5).ball('#4a9ab0', 0.15, 1.05, 1.38, -1.5);
  crate(g, -1.75, 0, -0.75, 0.75, 0.15);
  crate(g, -1.8, 0.75, -0.8, 0.55, -0.2, WOOD_L);
  fish(g, -1.8, 1.33, -0.8, 0.5, '#b8c8d8', 0.6, Math.PI / 2);
  barrel(g, 1.8, 0, -0.8, 0.4, 0.95);
  fish(g, 1.72, 1.02, -0.8, 0.5, '#3fb6ff', 0, 0, -Math.PI / 2 + 0.3);
  fish(g, 1.9, 1.0, -0.7, 0.46, '#ff8a3a', 1, 0, -Math.PI / 2 - 0.2);
  p.solids.push({ x: -1.77, z: -0.77, w: 0.85, d: 0.85, rot: 0.15, y0: 0, y1: 1.3 });
  p.circles.push({ x: 1.8, z: -0.8, r: 0.42, y0: 0, y1: 1.0 });
  return finishStall(s);
}

function stallCurio(): HubPiece {
  const VEL = '#5a2a70';
  const s = stallBase(A_PUR, '#643478', (g) => {
    g.gem(A_PUR, 0.23, -0.1, -0.02, 0, 1, 1.15, 0.28);
    star(g, GOLD, 0.24, 0.1, 0, 0.19, 0.33);
  });
  const { g, glow, p } = s;
  // velvet cloth with a gold hem
  g.box(VEL, 3.9, 0.05, 0.96, 0, CT + 0.025, 1.3).box(VEL, 3.9, 0.46, 0.04, 0, CT - 0.2, 1.79).box(GOLD, 3.9, 0.06, 0.05, 0, CT - 0.44, 1.79);
  for (let i = 0; i < 5; i++) star(glow, GOLD, -1.5 + i * 0.75, CT - 0.2, 1.82, 0.09, 0.3);
  const y = CT + 0.05;
  // glass jars
  const jar = (x: number, yy: number, z: number, col: string, h = 0.28): void => {
    g.cyl(col, 0.1, 0.11, h, 6, x, yy + h / 2, z).cyl('#a8845a', 0.075, 0.075, 0.06, 6, x, yy + h + 0.03, z);
  };
  jar(-1.75, y, 1.15, '#9adcec'); jar(-1.48, y, 1.3, '#f0c070', 0.22); jar(-1.72, y, 1.5, '#e89ac0', 0.18);
  // a dish of pearls, sky-glass shards, trinkets
  g.cyl(BRASS, 0.2, 0.1, 0.06, 6, -1.0, y + 0.03, 1.4);
  for (let i = 0; i < 5; i++) g.gem('#fbf6ec', 0.05, -1.0 + Math.cos(i * 1.3) * 0.09, y + 0.09, 1.4 + Math.sin(i * 1.3) * 0.09);
  for (let i = 0; i < 4; i++) glow.gem(i % 2 ? '#7fe8ff' : '#b8f6ff', 0.09, -0.5 + i * 0.2, y + 0.1 + (i % 2) * 0.03, 1.25 + (i % 3) * 0.14, 0.6, 1.5 - (i % 2) * 0.5, 0.6, 0.3 * i);
  star(glow, GOLD, 0.35, y + 0.04, 1.5, 0.1, 0.3);
  glow.gem(GOLD, 0.06, 0.55, y + 0.05, 1.3).gem(GOLD, 0.05, 0.2, y + 0.04, 1.22);
  g.gem('#e04a5a', 0.07, 0.42, y + 0.06, 1.2).gem('#4ac08a', 0.06, 0.66, y + 0.05, 1.5);
  // small chest of Aurelon gold, lid ajar
  g.push(1.05, y, 1.25, -0.2);
  g.box(WOOD_D, 0.56, 0.26, 0.36, 0, 0.13, 0);
  g.box(BRASS, 0.07, 0.27, 0.38, -0.2, 0.13, 0).box(BRASS, 0.07, 0.27, 0.38, 0.2, 0.13, 0);
  g.box(WOOD_D, 0.56, 0.08, 0.36, 0, 0.38, -0.2, -1.0).box(BRASS, 0.07, 0.09, 0.38, -0.2, 0.38, -0.2, -1.0).box(BRASS, 0.07, 0.09, 0.38, 0.2, 0.38, -0.2, -1.0);
  glow.push(1.05, y, 1.25, -0.2);
  glow.box(GOLD, 0.46, 0.06, 0.28, 0, 0.26, 0).gem(GOLD, 0.08, -0.1, 0.31, 0.02).gem('#fff2b0', 0.07, 0.1, 0.32, -0.03).gem('#7fe8ff', 0.06, 0.02, 0.33, 0.08);
  glow.pop();
  g.pop();
  // brass telescope on a tripod
  const tx = 1.85, tz = 1.3, ty = y + 0.42;
  for (let i = 0; i < 3; i++) g.limb(WOOD_D, tx, ty, tz, tx + Math.sin(i * 2.1) * 0.2, y, tz + Math.cos(i * 2.1) * 0.2, 0.02);
  g.limb(BRASS, tx - 0.32, ty - 0.08, tz + 0.12, tx + 0.02, ty + 0.03, tz, 0.04, 0.055, 6).limb('#c09a48', tx + 0.02, ty + 0.03, tz, tx + 0.38, ty + 0.16, tz - 0.13, 0.065, 0.085, 6);
  // charms hanging from the front beam
  for (const [cx, drop, kind] of [[-1.7, 0.42, 0], [-1.1, 0.3, 1], [1.35, 0.36, 1], [1.9, 0.26, 0]] as const) {
    g.box(IRON, 0.02, drop, 0.02, cx, 2.33 - drop / 2, 1.8);
    if (kind) star(glow, GOLD, cx, 2.33 - drop - 0.1, 1.8, 0.13, 0.35);
    else glow.gem('#7fe8ff', 0.1, cx, 2.33 - drop - 0.12, 1.8, 0.7, 1.4, 0.7);
  }
  // back: a great gilded star-disc of Aurelon on the cloth, jars and a globe on the shelf
  g.cyl(BRASS, 0.42, 0.42, 0.05, 8, 0, 1.95, -1.74, Math.PI / 2);
  star(glow, GOLD, 0, 1.95, -1.7, 0.36, 0.2);
  jar(-1.8, 1.235, -1.5, '#9adcec', 0.34); jar(-1.5, 1.235, -1.45, '#b8e89a', 0.24); jar(-1.2, 1.235, -1.5, '#f0c070', 0.3);
  g.cyl(WOOD_D, 0.1, 0.14, 0.1, 6, 1.5, 1.285, -1.5).ball('#3a8ab0', 0.2, 1.5, 1.53, -1.5);
  g.box(LEAF, 0.16, 0.12, 0.1, 1.55, 1.6, -1.34);
  g.box('#7a3a2a', 0.34, 0.08, 0.26, 0.9, 1.275, -1.5).box('#2f5a7a', 0.3, 0.07, 0.24, 0.92, 1.35, -1.5, 0, 0.3);
  // a rolled rug and a tall urn on the ground
  g.cyl('#a8443a', 0.16, 0.16, 1.3, 6, -1.85, 0.7, -1.2, 0.12, 0, 0.1).cyl(GOLD, 0.165, 0.165, 0.1, 6, -1.85, 0.7, -1.2, 0.12, 0, 0.1);
  g.cyl('#3a8ab0', 0.22, 0.3, 0.5, 6, 1.85, 0.25, -1.0).cyl('#3a8ab0', 0.14, 0.22, 0.3, 6, 1.85, 0.65, -1.0).cyl(GOLD, 0.17, 0.14, 0.06, 6, 1.85, 0.83, -1.0);
  p.circles.push({ x: 1.85, z: -1.0, r: 0.32, y0: 0, y1: 0.9 });
  return finishStall(s);
}

function stallOutfitter(): HubPiece {
  const s = stallBase(A_GRN, '#386c46', (g) => {
    g.cyl(BRASS, 0.22, 0.22, 0.11, 8, 0, 0.04, 0, Math.PI / 2).cyl('#2a3a48', 0.11, 0.11, 0.13, 6, 0, 0.05, 0, Math.PI / 2);
    g.box(BRASS, 0.56, 0.1, 0.11, 0, -0.2, 0);
  });
  const { g, glow, p } = s;
  const STEEL = '#c8d0d8';
  const helmet = (x: number, y: number, z: number, r: number, ry = 0): void => {
    g.push(x, y, z, ry);
    g.cyl(BRASS, r * 0.95, r * 1.15, r * 0.36, 8, 0, r * 0.18, 0).ball(BRASS, r, 0, r * 1.15, 0);
    g.cyl('#2a3a48', r * 0.4, r * 0.4, r * 0.12, 6, 0, r * 1.2, r * 0.93, Math.PI / 2).cyl('#b89444', r * 0.52, r * 0.52, r * 0.1, 6, 0, r * 1.2, r * 0.88, Math.PI / 2);
    for (const sx of [-1, 1]) g.cyl('#2a3a48', r * 0.28, r * 0.28, r * 0.12, 6, sx * r * 0.9, r * 1.2, r * 0.25, 0, 0, Math.PI / 2);
    g.cyl('#b89444', r * 0.16, r * 0.22, r * 0.2, 5, 0, r * 2.15, 0);
    g.pop();
  };
  // harpoon rack along the back
  g.box(WOOD_D, 2.1, 0.09, 0.14, -1.1, 2.0, -1.66).box(WOOD_D, 2.1, 0.09, 0.2, -1.1, 0.25, -1.6);
  for (let i = 0; i < 5; i++) {
    const hx = -1.95 + i * 0.42, top = 2.55 + (i % 2) * 0.16;
    g.limb(i % 2 ? WOOD_L : WOOD, hx, 0.3, -1.55, hx, top, -1.66, 0.035, 0.03);
    g.limb(STEEL, hx, top, -1.66, hx, top + 0.36, -1.676, 0.055, 0.004, 4);
  }
  // pressure suit on a stand
  g.push(1.45, 0, -1.3);
  g.box(WOOD_D, 0.08, 1.15, 0.08, 0, 0.58, 0).box(WOOD_D, 0.6, 0.08, 0.5, 0, 0.04, 0);
  g.box('#b88a52', 0.62, 0.75, 0.36, 0, 1.4, 0).box('#9a7040', 0.66, 0.1, 0.4, 0, 1.12, 0).box(BRASS, 0.2, 0.2, 0.06, 0, 1.5, 0.2);
  g.limb('#b88a52', -0.34, 1.7, 0, -0.52, 1.05, 0.06, 0.12, 0.1, 5).limb('#b88a52', 0.34, 1.7, 0, 0.52, 1.05, 0.06, 0.12, 0.1, 5);
  g.box('#5a4030', 0.2, 0.16, 0.2, -0.52, 0.98, 0.06).box('#5a4030', 0.2, 0.16, 0.2, 0.52, 0.98, 0.06);
  g.limb('#b88a52', -0.17, 1.05, 0, -0.19, 0.5, 0.02, 0.15, 0.13, 5).limb('#b88a52', 0.17, 1.05, 0, 0.19, 0.5, 0.02, 0.15, 0.13, 5);
  g.pop();
  helmet(1.45, 1.76, -1.3, 0.27);
  // a show helmet on the counter with a lit porthole
  g.cyl(WOOD_D, 0.16, 0.2, 0.12, 6, 1.55, CT + 0.06, 1.3);
  helmet(1.55, CT + 0.12, 1.3, 0.25, 0.25);
  glow.cyl('#9adcec', 0.07, 0.07, 0.02, 6, 1.55 + Math.sin(0.25) * 0.25, CT + 0.42, 1.3 + Math.cos(0.25) * 0.25, Math.PI / 2, 0.25);
  // counter: rope coil, a harpoon laid out, spare heads, a net weight, goggles
  g.add(new THREE.TorusGeometry(0.2, 0.065, 4, 8), ROPE, -1.7, CT + 0.07, 1.3, Math.PI / 2);
  g.limb(WOOD_L, -1.15, CT + 0.05, 1.5, 0.45, CT + 0.05, 1.42, 0.03).limb(STEEL, 0.45, CT + 0.05, 1.42, 0.85, CT + 0.05, 1.4, 0.05, 0.004, 4);
  for (let i = 0; i < 3; i++) g.limb(STEEL, -0.9 + i * 0.22, CT + 0.03, 1.12, -0.9 + i * 0.22, CT + 0.03, 0.95, 0.04, 0.004, 4);
  g.box('#2a3a48', 0.3, 0.1, 0.1, 0.1, CT + 0.06, 1.15).box('#9adcec', 0.11, 0.08, 0.03, 0.03, CT + 0.06, 1.2).box('#9adcec', 0.11, 0.08, 0.03, 0.17, CT + 0.06, 1.2);
  g.cyl('#6a7078', 0.1, 0.13, 0.14, 6, 0.75, CT + 0.07, 1.15);
  // fins and air bladders hanging from the front beam
  const fin = (x: number, col: string, rz: number): void => {
    g.push(x, 2.33, 1.8, 0, 0, rz);
    g.box(IRON, 0.02, 0.16, 0.02, 0, -0.08, 0).box('#3a3a44', 0.16, 0.2, 0.09, 0, -0.26, 0);
    g.add(new THREE.CylinderGeometry(0.2, 0.08, 0.5, 4), col, 0, -0.58, 0, 0, Math.PI / 4, 0, 1, 1, 0.22);
    g.pop();
  };
  fin(-1.85, '#f08a30', 0.06); fin(-1.45, '#f08a30', -0.08); fin(-0.85, A_YEL, 0.05);
  for (const [bx, r] of [[1.1, 0.19], [1.6, 0.23], [2.0, 0.17]] as const) {
    g.box(ROPE, 0.02, 0.18, 0.02, bx, 2.24, 1.8).cyl('#b89868', 0.04, 0.07, 0.1, 5, bx, 2.12, 1.8);
    g.ball('#d8b888', r, bx, 2.08 - r, 1.8, 1, 1.15, 0.95);
  }
  // shelf: boots, a flask, a lantern; an air cask by the suit
  g.box('#5a4030', 0.2, 0.3, 0.3, 0.3, 1.385, -1.5).box('#5a4030', 0.2, 0.3, 0.3, 0.58, 1.385, -1.5);
  g.cyl(COPPER, 0.09, 0.12, 0.3, 6, 0.95, 1.385, -1.5);
  lantern(g, glow, 2.0, 1.42, -1.5, 0.13);
  barrel(g, -1.9, 0, -0.6, 0.34, 0.8, WOOD_L);
  p.circles.push({ x: -1.9, z: -0.6, r: 0.36, y0: 0, y1: 0.95 });
  p.solids.push({ x: 1.45, z: -1.3, w: 0.9, d: 0.6, rot: 0, y0: 0, y1: 2.3 });
  return finishStall(s);
}

function stallFood(): HubPiece {
  const s = stallBase(A_RED, '#9c3628', (g) => {
    g.limb(WOOD_D, -0.3, -0.2, 0, 0.3, 0.2, 0, 0.025, 0.025, 4);
    for (let i = 0; i < 3; i++) g.box(['#e8a070', A_RED, '#e8c060'][i], 0.15, 0.15, 0.11, -0.16 + i * 0.16, -0.107 + i * 0.107, 0, 0, 0, 0.59);
  });
  const { g, glow, p } = s;
  const y = CT;
  // charcoal grill on the right of the counter
  g.box(IRON, 1.5, 0.3, 0.78, 1.35, y + 0.15, 1.3).box('#5a5a64', 1.56, 0.06, 0.84, 1.35, y + 0.3, 1.3);
  glow.box((x) => (Math.abs(Math.sin(x * 9)) > 0.55 ? '#ff9a3a' : '#e0481e'), 1.36, 0.05, 0.64, 1.35, y + 0.325, 1.3);
  for (let i = 0; i < 4; i++) glow.gem('#ffd060', 0.07, 0.85 + i * 0.33, y + 0.36, 1.2 + (i % 2) * 0.22, 1.2, 0.7, 1.2);
  for (let i = 0; i < 4; i++) {
    const sx = 0.82 + i * 0.35;
    g.limb(WOOD_L, sx, y + 0.42, 0.86, sx, y + 0.42, 1.78, 0.014, 0.014, 3);
    for (let k = 0; k < 3; k++) g.box(k === 1 && i % 2 ? '#d86a3a' : (i + k) % 2 ? '#e8a070' : '#f4d0a0', 0.15, 0.09, 0.16, sx, y + 0.42, 1.1 + k * 0.2);
  }
  // soup cauldron on a brazier at the left end
  g.cyl(IRON, 0.25, 0.3, 0.16, 6, -1.75, y + 0.08, 1.3);
  glow.cyl('#ff8a3a', 0.2, 0.2, 0.04, 6, -1.75, y + 0.15, 1.3);
  g.cyl('#2e2e38', 0.36, 0.24, 0.34, 8, -1.75, y + 0.34, 1.3).cyl('#2e2e38', 0.39, 0.36, 0.06, 8, -1.75, y + 0.53, 1.3).cyl('#e0a848', 0.33, 0.33, 0.03, 8, -1.75, y + 0.555, 1.3);
  g.gem('#e86a4a', 0.06, -1.85, y + 0.58, 1.25).gem(LEAF, 0.05, -1.65, y + 0.58, 1.38).limb(WOOD_L, -1.72, y + 0.56, 1.3, -1.4, y + 0.95, 1.1, 0.02);
  // bread basket, bowls, a cheese
  g.cyl('#b08a50', 0.34, 0.26, 0.16, 8, -0.95, y + 0.08, 1.28);
  for (const [bx, bz, r] of [[-1.08, 1.22, 0.3], [-0.84, 1.36, -0.5], [-0.95, 1.18, 1.2]] as const) {
    g.push(bx, y + 0.2 + (r > 1 ? 0.1 : 0), bz, r);
    g.ball('#c8904a', 0.13, 0, 0, 0, 1.7, 0.8, 0.9).box('#e8c890', 0.04, 0.03, 0.16, -0.07, 0.09, 0).box('#e8c890', 0.04, 0.03, 0.16, 0.07, 0.09, 0);
    g.pop();
  }
  for (let i = 0; i < 3; i++) g.cyl('#e8dcc0', 0.13, 0.07, 0.07, 6, -0.3, y + 0.035 + i * 0.045, 1.5);
  g.cyl('#f0c850', 0.16, 0.16, 0.1, 8, 0.25, y + 0.05, 1.5).box('#e86a4a', 0.2, 0.03, 0.2, 0.25, y + 0.11, 1.5, 0, 0.6);
  // chalkboard menu on the counter front
  g.box(WOOD_L, 1.5, 0.74, 0.05, -1.0, 0.44, 1.71).box('#26342e', 1.36, 0.6, 0.06, -1.0, 0.44, 1.715);
  for (const [lx, ly, lw] of [[-1.25, 0.62, 0.7], [-1.3, 0.5, 0.56], [-1.2, 0.38, 0.76], [-1.34, 0.26, 0.5]] as const) g.box('#e8ece0', lw, 0.035, 0.07, lx, ly, 1.716);
  fish(g, -0.55, 0.55, 1.75, 0.3, '#f4d8a0');
  g.gem('#f4d8a0', 0.07, -0.52, 0.3, 1.745, 1, 1, 0.3);
  // sausages, fruit and garlic hanging from the front beam
  for (const [hx, n] of [[-2.0, 3], [-1.6, 4]] as const) {
    for (let k = 0; k < n; k++) g.limb(k % 2 ? '#a83a34' : '#8a2a2a', hx + (k % 2 ? 0.03 : -0.03), 2.3 - k * 0.2, 1.8, hx + (k % 2 ? -0.03 : 0.03), 2.14 - k * 0.2, 1.8, 0.055, 0.055, 5);
  }
  for (const [hx, cols] of [[-0.9, ['#f08a30', '#f0c040', '#e04a3a']], [1.0, ['#e04a3a', '#f0c040', '#f08a30']], [1.9, ['#8ac040', '#f0c040', '#8ac040']]] as const) {
    g.box(ROPE, 0.02, 0.2, 0.02, hx, 2.23, 1.8);
    g.gem(cols[0], 0.11, hx - 0.08, 2.06, 1.8).gem(cols[1], 0.11, hx + 0.09, 2.04, 1.82).gem(cols[2], 0.11, hx, 1.92, 1.78);
    g.gem(LEAF, 0.06, hx, 2.15, 1.8, 1.6, 0.6, 1);
  }
  for (let k = 0; k < 4; k++) g.gem('#f0e8d8', 0.07, 0.2 + (k % 2) * 0.07, 2.25 - k * 0.11, 1.8);
  // back shelf: jars, a cask; flour sacks and firewood below
  g.cyl('#d86a3a', 0.11, 0.12, 0.26, 6, -1.8, 1.365, -1.5).cyl('#8ac040', 0.11, 0.12, 0.22, 6, -1.5, 1.345, -1.5).cyl('#f0c850', 0.11, 0.12, 0.3, 6, -1.2, 1.385, -1.5);
  g.cyl(WOOD, 0.2, 0.2, 0.5, 8, 1.5, 1.44, -1.5, 0, 0, Math.PI / 2);
  g.box(A_RED, 0.5, 0.36, 0.03, 0.3, 1.7, -1.76).box(CREAM, 0.5, 0.36, 0.03, 0.82, 1.7, -1.76).box(A_RED, 0.5, 0.36, 0.03, -0.22, 1.7, -1.76, 0, 0, 0);
  sack(g, -1.85, 0, -0.8, 0.4, '#e8dcc0', 0.3);
  sack(g, -1.8, 0.42, -0.9, 0.34, CANVAS, 1.2);
  for (let i = 0; i < 3; i++) g.cyl(i % 2 ? WOOD : WOOD_D, 0.09, 0.09, 0.7, 5, 1.85, 0.09 + Math.floor(i / 2) * 0.17, -0.95 + (i % 2) * 0.2 + Math.floor(i / 2) * 0.1, 0, 0, Math.PI / 2);
  p.circles.push({ x: -1.85, z: -0.85, r: 0.42, y0: 0, y1: 0.9 });

  const smoke = instances(PUFF_GEO, 9, '#d8d4cc');
  const animate = (time: number): void => {
    puffColumn(smoke, 0, 5, time, 1.35, y + 0.5, 1.35, 1.1, 0.2, 0.15, 0.55, 0.32);
    puffColumn(smoke, 5, 4, time + 3, -1.75, y + 0.62, 1.3, 0.95, 0.15, -0.1, 0.4, 0.27);
    smoke.instanceMatrix.needsUpdate = true;
  };
  animate(0.5);
  smoke.computeBoundingSphere();
  p.update = (_dt, time, night) => { setNight(night, time); animate(time); };
  return finishStall(s, [smoke]);
}

function stallTea(): HubPiece {
  const g = new Geo(), glow = new Geo();
  const p = makePiece(4.6, 4.6, []);
  const KELP = '#2f6f5a', YD = '#b88a28';
  const top = 1.07;
  // cart body, wheels, legs
  g.box(WOOD, 2.7, 0.56, 1.25, 0, 0.73, 0.3).box(WOOD_L, 2.9, 0.07, 1.45, 0, top - 0.035, 0.3).box(WOOD_D, 2.74, 0.08, 1.29, 0, 0.47, 0.3);
  g.box(KELP, 2.3, 0.4, 0.04, 0, 0.74, 0.94).box(A_YEL, 2.4, 0.05, 0.05, 0, 0.96, 0.94).box(A_YEL, 2.4, 0.05, 0.05, 0, 0.52, 0.94);
  for (let i = 0; i < 5; i++) g.box('#8ad0b0', 0.3, 0.07, 0.05, -0.92 + i * 0.46, 0.74 + (i % 2 ? 0.06 : -0.06), 0.95, 0, 0, i % 2 ? 0.35 : -0.35);
  for (const sx of [-1, 1]) {
    g.cyl((_x, yy) => (Math.abs(yy) > 0.049 ? WOOD_L : WOOD_D), 0.58, 0.58, 0.1, 10, sx * 1.52, 0.58, 0.3, 0, 0, Math.PI / 2);
    g.cyl(IRON, 0.13, 0.13, 0.16, 6, sx * 1.52, 0.58, 0.3, 0, 0, Math.PI / 2);
    for (let k = 0; k < 4; k++) g.box(WOOD_D, 0.03, 1.06, 0.07, sx * 1.58, 0.58, 0.3, (k * Math.PI) / 4);
    g.box(WOOD_D, 0.1, 0.5, 0.1, sx * 1.15, 0.25, 0.82).box(WOOD_D, 0.1, 0.5, 0.1, sx * 1.15, 0.25, -0.22);
  }
  g.limb(WOOD_D, -1.2, 0.9, -0.2, -2.05, 1.0, -0.75, 0.04).limb(WOOD_D, 1.2, 0.9, -0.2, 2.05, 1.0, -0.75, 0.04);
  // round striped umbrella
  const stripe = (x: number, _y: number, z: number): string => (Math.floor(((Math.atan2(x, z) + Math.PI) / (Math.PI * 2)) * 10 + 10) % 2 ? A_YEL : CREAM);
  const under = (x: number, _y: number, z: number): string => (Math.floor(((Math.atan2(x, z) + Math.PI) / (Math.PI * 2)) * 10 + 10) % 2 ? YD : '#cdbf9c');
  g.add(new THREE.ConeGeometry(2.15, 0.85, 10, 1, true), stripe, 0, 3.3, 0);
  g.add(flipped(new THREE.ConeGeometry(2.13, 0.85, 10, 1, true)), under, 0, 3.27, 0);
  g.add(new THREE.CylinderGeometry(2.15, 2.15, 0.24, 10, 1, true), (x, yy, z) => (stripe(x, yy, z) === A_YEL ? CREAM : A_YEL), 0, 2.76, 0);
  g.add(flipped(new THREE.CylinderGeometry(2.14, 2.14, 0.24, 10, 1, true)), YD, 0, 2.76, 0);
  g.cyl(WOOD_D, 0.055, 0.065, 3.6, 6, 0, top + 1.8, -0.1);
  for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + 0.31; g.limb(WOOD_D, 0, 3.05, -0.1, Math.sin(a) * 1.9, 2.95, Math.cos(a) * 1.9, 0.025, 0.02, 3); }
  // sign mast rising through the crown
  g.box(WOOD_D, 0.07, 0.07, 0.07, 0, 4.9, -0.1).box(WOOD_D, 1.0, 0.07, 0.07, 0.45, 4.84, -0.1);
  glow.gem(GOLD, 0.11, 0, 5.0, -0.1);
  sign(g, 0.55, 4.24, -0.1, A_YEL, (s) => {
    s.box(COPPER, 0.34, 0.24, 0.11, -0.04, -0.08, 0).box(COPPER, 0.1, 0.05, 0.11, 0.19, -0.02, 0).box(COPPER, 0.05, 0.14, 0.11, 0.24, -0.08, 0).box(COPPER, 0.1, 0.05, 0.11, 0.19, -0.14, 0);
    s.box(KELP, 0.05, 0.12, 0.11, -0.12, 0.14, 0, 0, 0, 0.3).box(KELP, 0.05, 0.12, 0.11, 0.04, 0.16, 0, 0, 0, -0.3);
  });
  // copper urns
  const urn = (x: number, z: number, sc: number): void => {
    g.push(x, top, z, 0, 0, 0, sc);
    g.cyl(IRON, 0.2, 0.24, 0.1, 6, 0, 0.05, 0);
    glow.cyl('#ff8a3a', 0.17, 0.17, 0.03, 6, x, top + 0.11 * sc, z);
    g.cyl(COPPER, 0.24, 0.2, 0.2, 8, 0, 0.23, 0).cyl('#d88a4a', 0.24, 0.24, 0.26, 8, 0, 0.46, 0).cyl(COPPER, 0.1, 0.24, 0.18, 8, 0, 0.68, 0);
    g.cyl(BRASS, 0.13, 0.1, 0.05, 8, 0, 0.795, 0).gem(BRASS, 0.06, 0, 0.87, 0);
    g.limb(BRASS, 0, 0.3, 0.2, 0, 0.26, 0.42, 0.035, 0.03, 4).box(BRASS, 0.04, 0.1, 0.04, 0, 0.36, 0.34);
    g.box(BRASS, 0.05, 0.2, 0.05, -0.3, 0.5, 0).box(BRASS, 0.05, 0.2, 0.05, 0.3, 0.5, 0);
    g.pop();
  };
  urn(-0.92, 0.2, 1.1); urn(0.95, 0.15, 0.85);
  // cups, bowls, kelp jar, a tray of buns
  for (let i = 0; i < 5; i++) g.cyl(i % 2 ? '#e8dcc0' : '#9ad0c0', 0.07, 0.05, 0.1, 6, -0.36 + i * 0.19, top + 0.05, 0.78);
  for (let i = 0; i < 4; i++) g.cyl('#e8dcc0', 0.1, 0.06, 0.05, 6, 0.1, top + 0.025 + i * 0.04, 0.3);
  g.cyl('#5aa888', 0.13, 0.14, 0.34, 6, -0.3, top + 0.17, 0.25).cyl('#a8845a', 0.1, 0.1, 0.05, 6, -0.3, top + 0.365, 0.25);
  g.box(WOOD_D, 0.5, 0.04, 0.34, 0.45, top + 0.02, 0.72);
  for (let i = 0; i < 3; i++) g.gem('#e8c890', 0.09, 0.3 + i * 0.15, top + 0.09, 0.72, 1, 0.8, 1);
  // kelp bundles and a lantern hanging from the ribs
  for (const [a, n] of [[2.2, 3], [3.5, 2], [4.4, 3], [5.6, 2]] as const) {
    const kx = Math.sin(a) * 1.55, kz = Math.cos(a) * 1.55;
    for (let k = 0; k < n; k++) g.box(k % 2 ? '#3a8a5a' : KELP, 0.09, 0.55 - k * 0.1, 0.03, kx + (k - 1) * 0.1, 2.62 - (0.55 - k * 0.1) / 2, kz, 0, a, (k - 1) * 0.12);
  }
  g.box(IRON, 0.02, 0.4, 0.02, 0.85, 2.72, 0.75);
  lantern(g, glow, 0.85, 2.36, 0.75, 0.15);
  // stool for the brewer
  g.cyl(WOOD_L, 0.22, 0.22, 0.06, 6, 1.5, 0.5, -1.3);
  for (let i = 0; i < 3; i++) g.limb(WOOD_D, 1.5, 0.48, -1.3, 1.5 + Math.sin(i * 2.1) * 0.2, 0, -1.3 + Math.cos(i * 2.1) * 0.2, 0.03);

  const steam = instances(PUFF_GEO, 8, '#f4f4f0');
  const halo = glowSprite(HALO, 1.5);
  halo.position.set(0.85, 2.36, 0.75);
  p.lanterns!.push({ x: 0.85, y: 2.36, z: 0.75 });
  for (const m of [g.mesh(MAT), glow.mesh(GLOW), steam, halo]) if (m) p.group.add(m);
  p.solids.push({ x: 0, z: 0.3, w: 3.3, d: 1.5, rot: 0, y0: 0, y1: 1.15 });
  p.circles.push({ x: 0, z: -0.1, r: 0.1, y0: 0, y1: 4.9 }, { x: 1.5, z: -1.3, r: 0.25, y0: 0, y1: 0.55 });
  p.spots.push({ id: 'npc:keeper', x: 0, y: 0, z: -1.0, facing: Math.PI });
  p.spots.push({ id: 'use:shop', x: 0, y: 0, z: 1.95, facing: 0 });
  const animate = (time: number): void => {
    puffColumn(steam, 0, 5, time, -0.92, top + 1.0, 0.2, 0.95, 0.15, 0.1, 0.1, 0.3);
    puffColumn(steam, 5, 3, time + 2, 0.95, top + 0.8, 0.15, 0.7, 0.11, -0.05, 0.1, 0.36);
    steam.instanceMatrix.needsUpdate = true;
  };
  animate(0.5);
  steam.computeBoundingSphere();
  p.update = (_dt, time, night) => { setNight(night, time); animate(time); };
  return p;
}

// ───────────────────────── lamp post ─────────────────────────

function lamppost(): HubPiece {
  const g = new Geo(), glow = new Geo();
  g.cyl(STONE_D, 0.36, 0.44, 0.22, 8, 0, 0.11, 0).cyl(STONE, 0.24, 0.32, 0.3, 8, 0, 0.37, 0);
  g.cyl(IRON, 0.07, 0.1, 2.85, 6, 0, 1.94, 0).cyl(IRON, 0.13, 0.13, 0.1, 6, 0, 0.95, 0).cyl(IRON, 0.12, 0.09, 0.14, 6, 0, 3.3, 0);
  // lantern head
  g.box(IRON, 0.5, 0.06, 0.5, 0, 3.4, 0);
  glow.cyl(LAMP, 0.27, 0.19, 0.56, 4, 0, 3.71, 0, 0, Math.PI / 4);
  glow.gem('#fff2c0', 0.12, 0, 3.68, 0, 1, 1.4, 1);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.limb(IRON, sx * 0.15, 3.43, sz * 0.15, sx * 0.21, 3.99, sz * 0.21, 0.02, 0.02, 3);
  g.cyl(IRON, 0.04, 0.42, 0.26, 4, 0, 4.12, 0, 0, Math.PI / 4);
  star(glow, GOLD, 0, 4.36, 0, 0.13, 0.4);
  // scrolled arm with a hanging flower basket, and a little pennant on the other side
  g.limb(IRON, 0, 2.75, 0, 0.62, 2.9, 0, 0.03).limb(IRON, 0.62, 2.9, 0, 0.74, 2.78, 0, 0.03).limb(IRON, 0, 2.45, 0, 0.4, 2.84, 0, 0.022);
  g.box(IRON, 0.02, 0.32, 0.02, 0.72, 2.62, 0).cyl(WOOD, 0.2, 0.12, 0.18, 6, 0.72, 2.38, 0);
  g.gem(LEAF, 0.22, 0.72, 2.52, 0, 1.1, 0.7, 1.1).gem('#e86a8a', 0.08, 0.6, 2.63, 0.08).gem('#f0c040', 0.08, 0.82, 2.64, -0.06).gem('#e86a8a', 0.08, 0.74, 2.66, 0.12).gem(LEAF_D, 0.1, 0.9, 2.36, 0.05, 0.7, 1.6, 0.7);
  g.limb(IRON, 0, 2.9, 0, -0.5, 2.9, 0, 0.022);
  g.add(prismGeo(0.36, 0.5, 0.03), A_BLUE, -0.3, 2.88, 0, 0, 0, Math.PI).box(A_BLUE, 0.36, 0.14, 0.03, -0.3, 2.81, 0);
  star(glow, GOLD, -0.3, 2.74, 0.03, 0.07, 0.3);

  // Each lamp has its own glow, so the lamplighter can light them one at a time.
  const glowMat = GLOW.clone(), haloMat = HALO.clone();
  // A soft glow round the lantern, a wider faint one, and a pool of light on the cobbles.
  const halo = glowSprite(haloMat, 2.8);
  halo.position.set(0, 3.7, 0);
  const haze = glowSprite(haloMat, 6.5);
  haze.position.set(0, 3.6, 0);
  haze.material = haloMat.clone();
  const hazeMat = haze.material as THREE.SpriteMaterial;
  const pool = lightPool('#ffc070', 7);
  pool.mesh.position.set(0, 0.04, 0);
  const p = makePiece(1.2, 1.2, [g.mesh(MAT), glow.mesh(glowMat), halo, haze, pool.mesh]);
  p.circles.push({ x: 0, z: 0, r: 0.36, y0: 0, y1: 4.4 });
  const flicker = Math.random() * 10;
  p.update = (_dt, time, night) => {
    const n = Math.min(1, Math.max(0, p.light ?? night));
    // Unlit after dark, the glass goes dull; lit, it glows and flickers.
    const dull = Math.max(0, night - n) * 0.35;
    glowMat.color.setScalar(0.8 - dull + 0.2 * n + n * 0.04 * Math.sin(time * 7.3 + flicker));
    const f = 1 + 0.06 * Math.sin(time * 5.1 + flicker) + 0.03 * Math.sin(time * 13.7 + flicker);
    haloMat.opacity = n * 0.62 * f;
    hazeMat.opacity = n * 0.16 * f;
    pool.mat.opacity = n * 0.3 * f;
  };
  return p;
}

// ───────────────────────── notice board ─────────────────────────

function board(): HubPiece {
  const g = new Geo(), glow = new Geo();
  const PAPER = '#f2e6c8', PAPER2 = '#e6d4a8', INK = '#3a2e2a';
  for (const sx of [-1, 1]) {
    g.box(WOOD_D, 0.16, 2.75, 0.16, sx * 1.35, 1.375, 0).cyl(STONE_D, 0.2, 0.26, 0.25, 6, sx * 1.35, 0.125, 0);
    g.limb(WOOD_D, sx * 1.35, 2.2, 0, sx * 1.35, 2.72, 0.42, 0.04).limb(WOOD_D, sx * 1.35, 2.2, 0, sx * 1.35, 2.72, -0.42, 0.04);
  }
  g.box(WOOD, 2.6, 1.45, 0.08, 0, 1.6, 0).box(WOOD_D, 2.7, 0.1, 0.12, 0, 2.33, 0).box(WOOD_D, 2.7, 0.1, 0.12, 0, 0.87, 0);
  for (let i = 0; i < 4; i++) g.box(WOOD_D, 0.03, 1.4, 0.09, -0.98 + i * 0.65, 1.6, 0);
  // little shingled roof, ridge along X
  g.push(0, 2.72, 0, Math.PI / 2);
  g.add(prismGeo(1.0, 0.42, 2.9), WOOD_D, 0, 0, 0);
  const rl = Math.hypot(0.62, 0.48), ra = Math.atan2(0.48, 0.62);
  for (const sx of [-1, 1]) {
    g.box(TERRA, rl * 0.56, 0.07, 3.3, sx * 0.44, 0.19, 0, 0, 0, -sx * (ra - 0.05)).box(TERRA_D, rl * 0.56, 0.07, 3.3, sx * 0.17, 0.4, 0, 0, 0, -sx * (ra - 0.05));
  }
  g.box('#c86a4a', 0.14, 0.1, 3.36, 0, 0.5, 0);
  g.pop();
  g.box(IRON, 0.02, 0.2, 0.02, 0, 2.62, 0.3);
  lantern(g, glow, 0, 2.38, 0.3, 0.12);

  // pinned papers: sea-monster posters and notes
  const paper = (x: number, y: number, w: number, h: number, rz: number, col: string, draw: (g: Geo) => void): void => {
    g.push(x, y, 0.045, 0, 0, rz);
    g.box(col, w, h, 0.02, 0, 0, 0);
    g.gem(A_RED, 0.035, 0, h / 2 - 0.06, 0.02);
    g.push(0, 0, 0.012);
    draw(g);
    g.pop().pop();
  };
  // the kraken: a purple dome with trailing arms
  paper(-0.85, 1.72, 0.62, 0.82, 0.05, PAPER, (d) => {
    d.gem('#7a3a8a', 0.17, 0, 0.13, 0, 1, 1.1, 0.15);
    for (let i = 0; i < 4; i++) d.box('#7a3a8a', 0.05, 0.26, 0.02, -0.15 + i * 0.1, -0.1, 0, 0, 0, (i - 1.5) * 0.28);
    d.box(FOAM, 0.05, 0.05, 0.03, -0.06, 0.15, 0).box(FOAM, 0.05, 0.05, 0.03, 0.06, 0.15, 0);
    d.box(INK, 0.42, 0.04, 0.02, 0, -0.31, 0);
  });
  // the sea serpent: green humps over a wave line
  paper(-0.12, 1.84, 0.7, 0.56, -0.06, PAPER2, (d) => {
    for (let i = 0; i < 3; i++) d.gem('#3f8a5a', 0.11, -0.2 + i * 0.19, 0.0, 0, 1, 1.15 - i * 0.2, 0.15);
    d.gem('#3f8a5a', 0.08, 0.26, 0.13, 0, 1.3, 0.9, 0.15).box(A_RED, 0.04, 0.03, 0.03, 0.31, 0.14, 0);
    d.box(A_BLUE, 0.56, 0.05, 0.025, 0, -0.07, 0).box(INK, 0.36, 0.035, 0.02, 0, -0.2, 0);
  });
  // the great fin
  paper(0.72, 1.74, 0.6, 0.74, 0.07, PAPER, (d) => {
    d.add(prismGeo(0.28, 0.32, 0.02), '#5a6a7a', -0.02, -0.02, 0, 0, 0, -0.15);
    d.box(A_BLUE, 0.48, 0.06, 0.025, 0, -0.05, 0).box(A_BLUE, 0.3, 0.04, 0.025, 0.06, -0.13, 0);
    d.box(A_RED, 0.4, 0.08, 0.02, 0, 0.27, 0).box(INK, 0.4, 0.035, 0.02, 0, -0.26, 0);
  });
  // notes
  paper(-0.3, 1.28, 0.44, 0.34, 0.1, '#f8f0dc', (d) => { for (let i = 0; i < 3; i++) d.box(INK, 0.3 - i * 0.05, 0.03, 0.02, -i * 0.025, 0.07 - i * 0.07, 0); });
  paper(0.3, 1.32, 0.4, 0.42, -0.12, PAPER2, (d) => { star(d, GOLD, 0, 0.06, 0, 0.1, 0.15); d.box(INK, 0.26, 0.03, 0.02, 0, -0.12, 0); });
  paper(-0.92, 1.17, 0.34, 0.26, -0.08, '#e0ecf0', (d) => { d.box(INK, 0.22, 0.03, 0.02, 0, 0.03, 0).box(INK, 0.16, 0.03, 0.02, -0.03, -0.04, 0); });
  paper(0.93, 1.2, 0.3, 0.3, 0.14, '#f8f0dc', (d) => { fish(d, 0, 0, 0, 0.2, A_BLUE); });

  const p = makePiece(3.4, 1.4, [g.mesh(MAT), glow.mesh(GLOW)]);
  p.solids.push({ x: 0, z: 0, w: 2.9, d: 0.3, rot: 0, y0: 0, y1: 3.2 });
  p.spots.push({ id: 'use:board', x: 0, y: 0, z: 1.3, facing: 0 });
  p.update = (_dt, time, night) => setNight(night, time);
  return p;
}

// ───────────────────────── townhouses ─────────────────────────

const FLOWERS = ['#e86a8a', '#f0c040', '#e8503a', '#f4f0e0'];

/** A window on the +Z face of the current frame, centred at (x, y) on plane z. */
function windowAt(g: Geo, win: Geo, x: number, y: number, z: number, w: number, h: number, shutter: string | null, box: boolean): void {
  g.box(TIMBER, w + 0.18, h + 0.18, 0.1, x, y, z + 0.01);
  win.box('#ffffff', w, h, 0.04, x, y, z + 0.06);
  g.box(TIMBER, 0.05, h, 0.05, x, y, z + 0.08).box(TIMBER, w, 0.05, 0.05, x, y + h * 0.12, z + 0.08);
  g.box(STONE, w + 0.34, 0.08, 0.2, x, y - h / 2 - 0.1, z + 0.08);
  if (shutter) {
    for (const sx of [-1, 1]) {
      const cx = x + sx * (w / 2 + 0.09 + w * 0.24);
      g.box(shutter, w * 0.48, h + 0.12, 0.07, cx, y, z + 0.04);
      g.box(TIMBER, w * 0.4, 0.05, 0.03, cx, y + h * 0.28, z + 0.085).box(TIMBER, w * 0.4, 0.05, 0.03, cx, y - h * 0.28, z + 0.085);
    }
  }
  if (box) {
    g.box(WOOD, w + 0.3, 0.2, 0.28, x, y - h / 2 - 0.24, z + 0.22);
    flowers(g, x, y - h / 2 - 0.14, z + 0.22, w + 0.2, FLOWERS);
  }
}

function doorAt(g: Geo, glow: Geo, x: number, z: number, col: string, stepY: number): void {
  const h = 2.05, w = 1.1, y0 = stepY;
  g.box(STONE, w + 0.7, stepY, 0.7, x, stepY / 2, z + 0.3);
  g.box(TIMBER, w + 0.3, h + 0.16, 0.14, x, y0 + (h + 0.16) / 2, z + 0.02).box(col, w, h, 0.1, x, y0 + h / 2, z + 0.08);
  for (let i = 0; i < 3; i++) g.box(TIMBER, 0.03, h - 0.1, 0.03, x - 0.28 + i * 0.28, y0 + h / 2, z + 0.135);
  g.box(IRON, w - 0.1, 0.07, 0.03, x, y0 + h * 0.78, z + 0.14).box(IRON, w - 0.1, 0.07, 0.03, x, y0 + h * 0.22, z + 0.14);
  g.gem(BRASS, 0.07, x + w * 0.32, y0 + h * 0.5, z + 0.16);
  g.limb(IRON, x + w / 2 + 0.34, y0 + 2.2, z + 0.05, x + w / 2 + 0.34, y0 + 2.2, z + 0.38, 0.02).box(IRON, 0.02, 0.14, 0.02, x + w / 2 + 0.34, y0 + 2.13, z + 0.34);
  lantern(g, glow, x + w / 2 + 0.34, y0 + 1.9, z + 0.34, 0.13);
}

/** A tiled gable roof in the current frame: ridge along Z, eaves at y = 0, span along X. */
function gableRoof(g: Geo, span: number, rise: number, depth: number, over: number, wall: string, tileA: string, tileB: string): void {
  g.add(prismGeo(span, rise, depth), wall, 0, 0, 0);
  const a = Math.atan2(rise, span / 2), cos = Math.cos(a), sin = Math.sin(a);
  const L = (span / 2 + over) / cos, n = 4, cl = L / n;
  for (const sx of [-1, 1]) {
    for (let k = 0; k < n; k++) {
      const s = (k + 0.5) * cl, lift = 0.09;
      g.box(k % 2 ? tileA : tileB, cl + 0.16, 0.14, depth + 0.5, sx * (s * cos + lift * sin), rise - s * sin + lift * cos, 0, 0, 0, -sx * (a - 0.07));
    }
    // barge boards on both gable ends
    for (const sz of [-1, 1]) g.box(TIMBER, L, 0.2, 0.09, sx * ((L / 2) * cos), rise - (L / 2) * sin - 0.06, sz * (depth / 2 + 0.2), 0, 0, -sx * a);
  }
  g.box(tileA, 0.34, 0.2, depth + 0.56, 0, rise + 0.12, 0);
}

function chimney(g: Geo, x: number, y: number, z: number, h: number): void {
  g.box('#a8685a', 0.8, h, 0.8, x, y + h / 2, z).box(STONE_D, 0.96, 0.16, 0.96, x, y + h, z);
  g.cyl(TERRA, 0.14, 0.17, 0.34, 6, x - 0.2, y + h + 0.24, z).cyl(TERRA, 0.14, 0.17, 0.26, 6, x + 0.2, y + h + 0.2, z);
}

function finishHouse(g: Geo, win: Geo, glow: Geo, sx: number, sy: number, sz: number, solidW: number, solidD: number, solidZ: number, top: number): HubPiece {
  const smoke = instances(PUFF_GEO, 4, '#e4e0d8');
  const p = makePiece(7, 7, [g.mesh(MAT), win.mesh(WIN), glow.mesh(GLOW), smoke]);
  p.solids.push({ x: 0, z: solidZ, w: solidW, d: solidD, rot: 0, y0: 0, y1: top });
  const animate = (time: number): void => {
    puffColumn(smoke, 0, 4, time, sx, sy, sz, 2.2, 0.36, 0.7, 0.2, 0.16);
    smoke.instanceMatrix.needsUpdate = true;
  };
  animate(1);
  smoke.computeBoundingSphere();
  p.update = (_dt, time, night) => { setNight(night, time); animate(time); };
  return p;
}

/** House A: jettied upper storey, gable to the street, blue shutters. */
function houseA(): HubPiece {
  const g = new Geo(), win = new Geo(), glow = new Geo();
  const SH = A_BLUE;
  const zB = -3.2, zG = 2.5, zU = 2.85, h1 = 2.9, h2 = 2.7, eave = h1 + h2;
  const dG = zG - zB, dU = zU - zB;
  const room: RoomSpec = { x0: -2.65, x1: 2.65, z0: zB + 0.3, z1: zG - 0.3, zFace: zG, floor: 0.22, ceil: h1 - 0.2,
    door: { x: -1.35, w: 1.1, h: 2.05, col: '#3a6a8a' }, kind: 'home', wall: '#f2e6cc', seed: 91 };
  g.holes = win.holes = glow.holes = roomHoles(room);
  // ground floor on a stone plinth, jettied upper floor
  g.box(STONE_D, 6.1, 0.6, dG + 0.1, 0, 0.3, (zG + zB) / 2).box(PLASTER, 5.9, h1, dG, 0, h1 / 2, (zG + zB) / 2);
  g.box(PLASTER, 6.1, h2, dU, 0, h1 + h2 / 2, (zU + zB) / 2);
  g.box(TIMBER, 6.3, 0.26, dU + 0.1, 0, h1, (zU + zB) / 2);
  for (let i = 0; i < 6; i++) g.box(TIMBER, 0.18, 0.2, 0.3, -2.7 + i * 1.08, h1 - 0.2, zG + 0.16);
  // timber frame: corner posts on all four corners, front bays
  for (const sx of [-1, 1]) {
    g.box(TIMBER, 0.24, h1 - 0.6, 0.24, sx * 2.9, 0.6 + (h1 - 0.6) / 2, zG - 0.06).box(TIMBER, 0.24, h1 - 0.6, 0.24, sx * 2.9, 0.6 + (h1 - 0.6) / 2, zB + 0.06);
    g.box(TIMBER, 0.24, h2, 0.24, sx * 3.0, h1 + h2 / 2, zU - 0.06).box(TIMBER, 0.24, h2, 0.24, sx * 3.0, h1 + h2 / 2, zB + 0.06);
    g.box(TIMBER, 0.2, h2, 0.1, sx * 1.0, h1 + h2 / 2, zU + 0.01);
    // side walls: mid post, rail and a brace
    g.box(TIMBER, 0.1, h2, 0.2, sx * 3.06, h1 + h2 / 2, -0.2).box(TIMBER, 0.1, 0.2, dU, sx * 3.06, eave - 0.1, (zU + zB) / 2);
    g.box(TIMBER, 0.1, 0.18, 2.6, sx * 3.06, h1 + 1.2, -1.75, 0.75).box(TIMBER, 0.08, 0.2, dG, sx * 2.96, h1 - 0.9, (zG + zB) / 2);
  }
  g.box(TIMBER, 6.3, 0.22, 0.1, 0, eave - 0.11, zU + 0.01);
  g.box(TIMBER, 2.9, 0.16, 0.08, 0, h1 + h2 / 2 + 0.1, zU + 0.01, 0, 0, 0.86).box(TIMBER, 2.9, 0.16, 0.08, 0, h1 + h2 / 2 + 0.1, zU + 0.012, 0, 0, -0.86);
  g.box(TIMBER, 0.2, h1 - 0.6, 0.1, 0.25, 0.6 + (h1 - 0.6) / 2, zG + 0.01);
  // openings
  doorAt(g, glow, -1.35, zG, '#3a6a8a', 0.22);
  windowAt(g, win, 1.5, 1.75, zG, 1.2, 1.15, SH, true);
  windowAt(g, win, -2.0, h1 + 1.45, zU, 0.95, 1.2, SH, true);
  windowAt(g, win, 2.0, h1 + 1.45, zU, 0.95, 1.2, SH, true);
  for (const [ry, wx] of [[Math.PI / 2, 3.05], [-Math.PI / 2, 3.05]] as const) {
    g.push(0, 0, 0, ry); win.push(0, 0, 0, ry);
    windowAt(g, win, ry > 0 ? 1.4 : -1.4, h1 + 1.5, wx, 0.9, 1.1, SH, false);
    windowAt(g, win, ry > 0 ? 0.6 : -0.6, 1.75, wx - 0.1, 0.9, 1.0, null, false);
    g.pop(); win.pop();
  }
  // roof, gable to the front, with an attic window under a gold star
  g.push(0, eave, (zU + zB) / 2);
  gableRoof(g, 6.1, 2.5, dU, 0.4, PLASTER, TERRA, TERRA_D);
  g.box(TIMBER, 0.2, 2.3, 0.1, 0, 1.15, dU / 2 + 0.01).box(TIMBER, 3.4, 0.18, 0.1, 0, 1.12, dU / 2 + 0.012);
  g.pop();
  win.box('#ffffff', 0.6, 0.6, 0.04, 0.0, eave + 0.58, zU + 0.07);
  g.box(TIMBER, 0.8, 0.8, 0.1, 0, eave + 0.58, zU + 0.02).box(TIMBER, 0.05, 0.6, 0.05, 0, eave + 0.58, zU + 0.09);
  star(glow, GOLD, 0, eave + 1.62, zU + 0.1, 0.2, 0.3);
  chimney(g, 1.75, eave + 0.5, -1.6, 2.3);
  // bench and a barrel of flowers by the door
  g.box(WOOD_L, 1.3, 0.08, 0.4, 1.5, 0.48, zG + 0.6).box(WOOD_D, 0.1, 0.46, 0.36, 0.95, 0.23, zG + 0.6).box(WOOD_D, 0.1, 0.46, 0.36, 2.05, 0.23, zG + 0.6);
  barrel(g, -2.55, 0, zG + 0.45, 0.3, 0.55);
  flowers(g, -2.55, 0.6, zG + 0.45, 0.5, FLOWERS);
  const p = finishHouse(g, win, glow, 1.75, eave + 3.3, -1.6, 6.3, dU + 0.2, (zU + zB) / 2, eave + 2.7);
  p.solids.splice(0, 1);
  p.solids.push({ x: 0, z: (zU + zB) / 2, w: 6.3, d: dU + 0.2, rot: 0, y0: h1 - 0.1, y1: eave + 2.7 });
  buildRoom(p, room);
  p.solids.push({ x: 1.5, z: zG + 0.6, w: 1.4, d: 0.5, rot: 0, y0: 0, y1: 0.55 });
  p.circles.push({ x: -2.55, z: zG + 0.45, r: 0.32, y0: 0, y1: 0.8 });
  return p;
}

/** House B: stone ground floor, ochre upper storey with an oriel bay, eaves to the street, green shutters. */
function houseB(): HubPiece {
  const g = new Geo(), win = new Geo(), glow = new Geo();
  const SH = A_GRN, OCHRE = '#ecd09a';
  const zB = -3.1, zF = 2.5, h1 = 3.0, h2 = 2.5, eave = h1 + h2, dep = zF - zB, zc = (zF + zB) / 2;
  const room: RoomSpec = { x0: -2.8, x1: 2.8, z0: zB + 0.3, z1: zF - 0.3, zFace: zF, floor: 0.2, ceil: h1 - 0.2,
    door: { x: 1.45, w: 1.1, h: 2.05, col: '#7a3a34' }, kind: 'store', wall: '#e4d8bc', seed: 92 };
  g.holes = win.holes = glow.holes = roomHoles(room);
  g.box((x, y, z) => ((Math.floor(y / 0.75) + Math.floor((x + z) / 1.5 + 10)) % 2 ? STONE : '#aca18c'), 6.2, h1, dep, 0, h1 / 2, zc);
  g.box(STONE_D, 6.3, 0.4, dep + 0.1, 0, 0.2, zc);
  for (const sx of [-1, 1]) for (let k = 0; k < 4; k++) g.box('#cfc5b0', 0.5 - (k % 2) * 0.14, 0.5, 0.12, sx * (2.87 + (k % 2) * 0.07), 0.7 + k * 0.62, zF + 0.01);
  g.box(OCHRE, 6.2, h2, dep, 0, h1 + h2 / 2, zc);
  g.box(TIMBER, 6.36, 0.26, dep + 0.16, 0, h1, zc).box(TIMBER, 6.36, 0.22, dep + 0.16, 0, eave - 0.11, zc);
  for (const sx of [-1, 1]) {
    for (const z of [zF - 0.08, zB + 0.08]) g.box(TIMBER, 0.24, h2, 0.24, sx * 3.02, h1 + h2 / 2, z);
    g.box(TIMBER, 0.18, h2, 0.1, sx * 1.25, h1 + h2 / 2, zF + 0.01);
    g.box(TIMBER, 1.5, 0.15, 0.08, sx * 2.14, h1 + 0.55, zF + 0.01, 0, 0, sx * 0.62);
    g.box(TIMBER, 0.1, h2, 0.2, sx * 3.1, h1 + h2 / 2, zc).box(TIMBER, 0.1, 0.16, 3.2, sx * 3.1, h1 + h2 / 2, zc - 1.4, 0.72).box(TIMBER, 0.1, 0.16, 3.2, sx * 3.1, h1 + h2 / 2, zc + 1.4, -0.72);
  }
  // oriel bay window on brackets, with its own little roof
  const oz = zF + 0.5;
  g.box(OCHRE, 2.1, 1.9, 0.6, 0, h1 + 1.25, zF + 0.25).box(TIMBER, 2.26, 0.16, 0.7, 0, h1 + 0.3, zF + 0.27).box(TIMBER, 2.26, 0.14, 0.7, 0, h1 + 2.2, zF + 0.27);
  for (const sx of [-1, 1]) {
    g.box(TIMBER, 0.14, 1.9, 0.14, sx * 1.02, h1 + 1.25, oz).limb(TIMBER, sx * 0.85, h1 - 0.5, zF, sx * 0.85, h1 + 0.24, oz, 0.07);
    g.box(SH, 0.34, 1.2, 0.06, sx * 0.72, h1 + 1.3, oz + 0.05);
  }
  g.box(TERRA_D, 2.4, 0.12, 0.95, 0, h1 + 2.42, zF + 0.3, 0.42);
  windowAt(g, win, 0, h1 + 1.3, oz + 0.02, 0.95, 1.1, null, true);
  // openings
  windowAt(g, win, -2.2, h1 + 1.4, zF, 0.8, 1.1, SH, false);
  windowAt(g, win, 2.2, h1 + 1.4, zF, 0.8, 1.1, SH, false);
  doorAt(g, glow, 1.45, zF, '#7a3a34', 0.2);
  g.box(TERRA_D, 1.9, 0.1, 0.9, 1.45, 2.62, zF + 0.4, 0.4).limb(TIMBER, 0.65, 2.1, zF, 0.65, 2.5, zF + 0.75, 0.04).limb(TIMBER, 2.25, 2.1, zF, 2.25, 2.5, zF + 0.75, 0.04);
  windowAt(g, win, -1.5, 1.7, zF, 1.3, 1.2, SH, true);
  for (const ry of [Math.PI / 2, -Math.PI / 2]) {
    g.push(0, 0, zc, ry); win.push(0, 0, zc, ry);
    windowAt(g, win, 0, h1 + 1.35, 3.1, 0.9, 1.1, SH, false);
    windowAt(g, win, ry > 0 ? -1.2 : 1.2, 1.7, 3.1, 0.9, 1.0, null, false);
    g.pop(); win.pop();
  }
  // roof with the ridge along the street, a dormer peeking out
  g.push(0, eave, zc, Math.PI / 2);
  gableRoof(g, dep, 2.5, 6.2, 0.4, OCHRE, '#a04a34', '#8a3e2c');
  g.pop();
  for (const sx of [-1, 1]) g.box(TIMBER, 0.1, 2.1, 0.18, sx * 3.11, eave + 1.05, zc);
  g.push(-1.6, eave + 0.95, zF - 1.35); win.push(-1.6, eave + 0.95, zF - 1.35);
  g.box(OCHRE, 1.1, 1.0, 1.5, 0, 0.2, 0);
  windowAt(g, win, 0, 0.28, 0.75, 0.62, 0.62, null, false);
  g.add(prismGeo(1.4, 0.55, 1.75), '#8a3e2c', 0, 0.7, -0.02);
  g.pop(); win.pop();
  chimney(g, 2.3, eave + 0.3, zc - 0.9, 2.9);
  // a potted tree and a water butt out front
  g.cyl(TERRA, 0.3, 0.22, 0.4, 6, -2.75, 0.2, zF + 0.5).cyl(WOOD_D, 0.05, 0.06, 0.7, 5, -2.75, 0.75, zF + 0.5).gem(LEAF, 0.42, -2.75, 1.4, zF + 0.5, 1, 1.15, 1).gem(LEAF_D, 0.3, -2.6, 1.15, zF + 0.6);
  g.gem('#e86a8a', 0.07, -2.9, 1.55, zF + 0.72).gem('#f4f0e0', 0.07, -2.6, 1.6, zF + 0.75).gem('#e86a8a', 0.07, -2.7, 1.25, zF + 0.85);
  const p = finishHouse(g, win, glow, 2.3, eave + 3.7, zc - 0.9, 6.4, dep + 0.2, zc, eave + 2.7);
  p.solids.splice(0, 1);
  p.solids.push({ x: 0, z: zc, w: 6.4, d: dep + 0.2, rot: 0, y0: h1 - 0.1, y1: eave + 2.7 });
  buildRoom(p, room);
  p.solids.push({ x: 0, z: zF + 0.3, w: 2.2, d: 0.6, rot: 0, y0: h1 - 0.5, y1: eave });
  p.circles.push({ x: -2.75, z: zF + 0.5, r: 0.32, y0: 0, y1: 1.8 });
  return p;
}

// ───────────────────────── crates and clutter ─────────────────────────

function crates(): HubPiece {
  const g = new Geo(), glow = new Geo();
  const p = makePiece(5.2, 4, []);
  // handcart, tipped onto its prop
  const cx = -1.2, cz = -0.75, cr = 0.3;
  g.push(cx, 0, cz, cr);
  g.box(WOOD, 2.0, 0.1, 1.15, 0, 0.78, 0).box(WOOD_D, 2.0, 0.34, 0.07, 0, 0.98, 0.56).box(WOOD_D, 2.0, 0.34, 0.07, 0, 0.98, -0.56).box(WOOD_D, 0.07, 0.34, 1.15, -0.98, 0.98, 0);
  for (const sz of [-1, 1]) {
    g.cyl((_x, y) => (Math.abs(y) > 0.039 ? WOOD_L : WOOD_D), 0.52, 0.52, 0.08, 10, -0.2, 0.52, sz * 0.7, Math.PI / 2);
    g.cyl(IRON, 0.1, 0.1, 0.14, 6, -0.2, 0.52, sz * 0.7, Math.PI / 2);
    for (let k = 0; k < 4; k++) g.box(WOOD_D, 0.06, 0.94, 0.03, -0.2, 0.52, sz * 0.75, 0, 0, (k * Math.PI) / 4);
    g.limb(WOOD_D, 0.95, 0.8, sz * 0.5, 1.9, 0.86, sz * 0.5, 0.045, 0.035);
  }
  g.box(WOOD_D, 0.08, 0.74, 0.08, 0.85, 0.37, 0);
  sack(g, -0.5, 0.83, 0.1, 0.36, CANVAS, 0.5);
  sack(g, 0.1, 0.83, -0.15, 0.32, '#e8dcc0', 2.0);
  crate(g, 0.62, 0.83, 0.12, 0.5, 0.3, WOOD_L);
  g.pop();
  // crates
  crate(g, 1.45, 0, -1.0, 0.95, 0.1);
  crate(g, 1.5, 0.95, -1.05, 0.7, 0.45, WOOD_L);
  crate(g, 0.5, 0, -1.25, 0.7, -0.2, WOOD_L);
  g.box(IRON, 0.02, 0.1, 0.02, 0.5, 0.74, -1.25);
  lantern(g, glow, 0.5, 0.94, -1.25, 0.14);
  // barrels (one open, full of apples)
  barrel(g, 1.75, 0, 0.55, 0.44, 1.05);
  barrel(g, 0.85, 0, 0.95, 0.38, 0.9, WOOD_L);
  for (let i = 0; i < 6; i++) g.gem(i % 3 ? '#e04a3a' : '#8ac040', 0.1, 0.85 + Math.cos(i * 1.05) * 0.17, 0.95, 0.95 + Math.sin(i * 1.05) * 0.17);
  g.gem('#e04a3a', 0.1, 0.85, 1.0, 0.95);
  // sacks and a coil of rope
  sack(g, -0.45, 0, 1.0, 0.42, CANVAS, 0.2);
  sack(g, -1.15, 0, 1.2, 0.38, '#e8dcc0', 1.4);
  sack(g, -0.8, 0.4, 1.12, 0.34, '#c8b078', 2.4);
  g.add(new THREE.TorusGeometry(0.26, 0.08, 4, 8), ROPE, 0.1, 0.08, 1.45, Math.PI / 2).add(new THREE.TorusGeometry(0.22, 0.07, 4, 8), '#b8985a', 0.1, 0.2, 1.45, Math.PI / 2, 0, 0.4);
  // a fish crate
  crate(g, -2.15, 0, 0.75, 0.6, 0.5);
  fish(g, -2.15, 0.63, 0.75, 0.5, '#b8c8d8', 0.9, Math.PI / 2);
  fish(g, -2.1, 0.66, 0.85, 0.44, '#3fb6ff', 0.3, Math.PI / 2);

  for (const m of [g.mesh(MAT), glow.mesh(GLOW)]) if (m) p.group.add(m);
  p.solids.push({ x: cx + 0.1, z: cz, w: 2.9, d: 1.6, rot: cr, y0: 0, y1: 1.3 });
  p.solids.push({ x: 1.45, z: -1.0, w: 1.0, d: 1.0, rot: 0.1, y0: 0, y1: 1.65 });
  p.solids.push({ x: 0.5, z: -1.25, w: 0.75, d: 0.75, rot: -0.2, y0: 0, y1: 0.75 });
  p.solids.push({ x: -2.15, z: 0.75, w: 0.65, d: 0.65, rot: 0.5, y0: 0, y1: 0.7 });
  p.circles.push({ x: 1.75, z: 0.55, r: 0.46, y0: 0, y1: 1.1 }, { x: 0.85, z: 0.95, r: 0.4, y0: 0, y1: 1.0 });
  p.circles.push({ x: -0.8, z: 1.1, r: 0.7, y0: 0, y1: 0.75 });
  p.update = (_dt, time, night) => setNight(night, time);
  return p;
}

// ───────────────────────── kit ─────────────────────────

const kit: HubKit = {
  name: 'market',
  pieces: {
    fountain,
    'stall-fish': stallFish,
    'stall-curio': stallCurio,
    'stall-outfitter': stallOutfitter,
    'stall-food': stallFood,
    'stall-tea': stallTea,
    lamppost,
    board,
    'house-a': houseA,
    'house-b': houseB,
    crates,
  },
};

export default kit;
