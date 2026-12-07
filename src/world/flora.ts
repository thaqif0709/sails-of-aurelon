import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng } from './noise';
import { toonMaterial } from '../render/materials';

/**
 * Island plants and clutter: grass tufts, flowers, ferns, broadleaf trees, palms,
 * bushes, mossy rocks and beach things. Geometry carries grey-scale or baked vertex
 * colours; per-instance colours tint them. One shared shader patch makes plants sway
 * in the wind and shrinks small clutter to nothing far from the camera.
 */

export const floraUniforms = {
  uFloraTime: { value: 0 },
  uWindDir: { value: new THREE.Vector2(0.6, -0.8) },
  uWindStrength: { value: 0.8 },
};

/**
 * A toon material whose vertices sway with height above the instance origin.
 * sway: metres of bend at 1 m height. swayFrom: height where bending starts.
 * fade: [start, end] distance where instances shrink away (0 = never).
 */
export function floraMaterial(opts: { sway: number; swayFrom?: number; stiff?: number; fade?: [number, number]; doubleSide?: boolean }) {
  const mat = toonMaterial({ vertexColors: true, side: opts.doubleSide ? THREE.DoubleSide : THREE.FrontSide });
  const from = (opts.swayFrom ?? 0).toFixed(2);
  const stiff = (opts.stiff ?? 1).toFixed(2);
  const fade = opts.fade ?? [0, 0];
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, floraUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
uniform float uFloraTime;
uniform vec2 uWindDir;
uniform float uWindStrength;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
  vec3 instOrigin = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
#else
  vec3 instOrigin = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
#endif
  float hgt = max(transformed.y - ${from}, 0.0);
  float bend = pow(hgt, ${stiff});
  float gust = sin(dot(instOrigin.xz, uWindDir) * 0.12 - uFloraTime * 1.7) * 0.5 + 0.5;
  float flutter = sin(uFloraTime * 3.1 + instOrigin.x * 0.7 + instOrigin.z * 0.4 + transformed.y * 1.3);
  vec2 sway = (uWindDir * (0.35 + gust * 0.9) * uWindStrength + vec2(flutter, -flutter) * 0.18) * ${opts.sway.toFixed(3)} * bend;
#ifdef USE_INSTANCING
  // The wind blows in world space; turn it into this instance's local frame.
  mat3 im3 = mat3(instanceMatrix);
  vec3 localSway = transpose(im3) * vec3(sway.x, 0.0, sway.y);
  float sc = length(im3[0]);
  transformed += localSway / max(sc * sc, 0.0001);
#else
  transformed.xz += sway;
#endif
  ${fade[1] > 0 ? `float fd = distance(instOrigin.xz, cameraPosition.xz);
  transformed *= 1.0 - smoothstep(${fade[0].toFixed(1)}, ${fade[1].toFixed(1)}, fd);` : ''}`);
  };
  mat.customProgramCacheKey = () => `flora-${opts.sway}-${from}-${stiff}-${fade.join('-')}-${opts.doubleSide ? 1 : 0}`;
  return mat;
}

// ───────────────────────── geometry helpers ─────────────────────────

function paint(g: THREE.BufferGeometry, color: THREE.Color | ((y: number, i: number, ny: number) => THREE.Color)): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  geo.deleteAttribute('uv');
  geo.computeVertexNormals();
  const pos = geo.getAttribute('position');
  const nrm = geo.getAttribute('normal');
  const arr = new Float32Array(pos.count * 3);
  for (let k = 0; k < pos.count; k++) {
    const c = typeof color === 'function' ? color(pos.getY(k), Math.floor(k / 3), nrm.getY(k)) : color;
    arr[k * 3] = c.r; arr[k * 3 + 1] = c.g; arr[k * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

/** Face normals pointing up, so thin plant shapes light like the ground they stand on. */
function upNormals(g: THREE.BufferGeometry, tilt = 0.25): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const arr = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  for (let k = 0; k < pos.count; k++) {
    v.set(pos.getX(k) * tilt, 1, pos.getZ(k) * tilt).normalize();
    arr[k * 3] = v.x; arr[k * 3 + 1] = v.y; arr[k * 3 + 2] = v.z;
  }
  g.setAttribute('normal', new THREE.BufferAttribute(arr, 3));
  return g;
}

const grey = (v: number) => new THREE.Color(v, v, v);

function triGeo(pts: number[][]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flat(), 3));
  return g;
}

// ───────────────────────── plants ─────────────────────────

/** A tuft of 7 blades, darker at the root, bright at the tips. Tinted per instance. */
export function grassTuftGeometry(): THREE.BufferGeometry {
  const r = rng(5);
  const pts: number[][] = [];
  const blades = 7;
  for (let b = 0; b < blades; b++) {
    const a = (b / blades) * Math.PI * 2 + r() * 0.6;
    const rad = 0.08 + r() * 0.16;
    const cx = Math.cos(a) * rad, cz = Math.sin(a) * rad;
    const h = 0.45 + r() * 0.45;
    const w = 0.09 + r() * 0.05;
    const lean = 0.12 + r() * 0.22;
    const px = -Math.sin(a) * w, pz = Math.cos(a) * w;
    pts.push([cx - px, 0, cz - pz], [cx + px, 0, cz + pz], [cx + Math.cos(a) * lean, h, cz + Math.sin(a) * lean]);
  }
  const g = triGeo(pts);
  const pos = g.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  for (let k = 0; k < pos.count; k++) {
    const t = Math.min(1, pos.getY(k) / 0.8);
    const v = 0.62 + t * 0.55;
    col[k * 3] = v; col[k * 3 + 1] = v; col[k * 3 + 2] = v * 0.92;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return upNormals(g, 0.6);
}

/** A few stems with a small faceted bloom. Bloom colour baked in. */
export function flowerGeometry(bloom: string): THREE.BufferGeometry {
  const r = rng(bloom.length * 31 + bloom.charCodeAt(1));
  const parts: THREE.BufferGeometry[] = [];
  const stem = new THREE.Color('#4f8a3c');
  const head = new THREE.Color(bloom);
  const centre = new THREE.Color('#f4d24a');
  const n = 3;
  for (let s = 0; s < n; s++) {
    const a = r() * Math.PI * 2, rad = r() * 0.22;
    const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
    const h = 0.35 + r() * 0.3;
    const st = triGeo([[x - 0.03, 0, z], [x + 0.03, 0, z], [x, h, z]]);
    parts.push(upNormals(paint(st, stem)));
    const st2 = triGeo([[x, 0, z - 0.03], [x, 0, z + 0.03], [x, h, z]]);
    parts.push(upNormals(paint(st2, stem)));
    // Bloom: a flat four-petal cross and a centre.
    const petals = new THREE.OctahedronGeometry(0.13, 0);
    petals.scale(1, 0.45, 1);
    petals.translate(x, h, z);
    parts.push(upNormals(paint(petals, (y) => (y > h + 0.03 ? centre : head)), 0.4));
  }
  // A couple of leaves at the base.
  const leaf = triGeo([[-0.18, 0.02, 0], [0.18, 0.02, 0], [0, 0.22, 0.12]]);
  parts.push(upNormals(paint(leaf, stem)));
  return mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!;
}

/** A fern: arching fronds from one root, grey-scale for tinting. */
export function fernGeometry(): THREE.BufferGeometry {
  const r = rng(77);
  const parts: THREE.BufferGeometry[] = [];
  const fronds = 7;
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2 + r() * 0.4;
    const len = 0.9 + r() * 0.5;
    const rise = 0.5 + r() * 0.3;
    // Two segments: up and out, then drooping.
    const p0 = [0, 0.05, 0];
    const p1 = [Math.cos(a) * len * 0.5, rise, Math.sin(a) * len * 0.5];
    const p2 = [Math.cos(a) * len, rise * 0.55, Math.sin(a) * len];
    const w = 0.16;
    const sx = -Math.sin(a) * w, sz = Math.cos(a) * w;
    const pts = [
      [p0[0], p0[1], p0[2]], [p1[0] + sx, p1[1], p1[2] + sz], [p1[0] - sx, p1[1], p1[2] - sz],
      [p1[0] + sx, p1[1], p1[2] + sz], [p2[0], p2[1], p2[2]], [p1[0] - sx, p1[1], p1[2] - sz],
    ];
    const g = triGeo(pts);
    parts.push(upNormals(paint(g, (_y, i) => grey(i === 0 ? 0.75 : 1.05)), 0.5));
  }
  return mergeGeometries(parts)!;
}

/** A bush of three or four lobes, some lighter on top. Grey-scale for tinting. */
export function bushGeometry(seed: number, berries = false): THREE.BufferGeometry {
  const r = rng(seed);
  const parts: THREE.BufferGeometry[] = [];
  const lobes = 3 + Math.floor(r() * 2);
  for (let l = 0; l < lobes; l++) {
    const s = 0.7 + r() * 0.5;
    const g = new THREE.IcosahedronGeometry(s, 0);
    g.scale(1.1, 0.85, 1.05);
    const a = (l / lobes) * Math.PI * 2 + r();
    const rad = l === 0 ? 0 : 0.55 + r() * 0.35;
    g.rotateY(r() * 3);
    g.translate(Math.cos(a) * rad, s * 0.65 + (l === 0 ? 0.25 : 0), Math.sin(a) * rad);
    const shade = 0.85 + r() * 0.25;
    parts.push(paint(g, (_y, _i, ny) => grey(ny > 0.55 ? shade * 1.12 : ny < -0.2 ? shade * 0.7 : shade)));
  }
  if (berries) {
    const red = new THREE.Color('#d8443c');
    for (let b = 0; b < 7; b++) {
      const g = new THREE.OctahedronGeometry(0.11, 0);
      const a = r() * Math.PI * 2;
      g.translate(Math.cos(a) * 0.95, 0.5 + r() * 0.8, Math.sin(a) * 0.95);
      parts.push(paint(g, red));
    }
  }
  return mergeGeometries(parts)!;
}

/** A broadleaf tree: a short trunk and three stacked canopy blobs. */
export function treeGeometry(seed: number): THREE.BufferGeometry {
  const r = rng(seed);
  const parts: THREE.BufferGeometry[] = [];
  const trunkC = new THREE.Color('#6e5136');
  const trunk = new THREE.CylinderGeometry(0.28, 0.42, 3.6, 5, 1);
  trunk.translate(0, 1.8, 0);
  parts.push(paint(trunk, trunkC));
  const branch = new THREE.CylinderGeometry(0.1, 0.16, 1.6, 4, 1);
  branch.rotateZ(0.9);
  branch.translate(0.6, 3.0, 0);
  parts.push(paint(branch, trunkC));
  const blobs: [number, number, number, number][] = [[0, 4.6, 0, 1.9], [0.9, 4.0, 0.5, 1.3], [-0.7, 5.4, -0.3, 1.25], [-0.6, 3.9, 0.8, 1.1]];
  for (const [x, y, z, s] of blobs) {
    const g = new THREE.IcosahedronGeometry(s * (0.9 + r() * 0.2), 0);
    g.rotateY(r() * 3);
    g.translate(x, y, z);
    parts.push(paint(g, (_y, _i, ny) => (ny > 0.5 ? new THREE.Color('#62a648') : ny < -0.3 ? new THREE.Color('#2f6a34') : new THREE.Color('#4a8c3e'))));
  }
  return mergeGeometries(parts)!;
}

/** A palm with a ringed, curving trunk, drooping two-part fronds and coconuts. */
export function palmGeometry(seed = 3): THREE.BufferGeometry {
  const r = rng(seed);
  const parts: THREE.BufferGeometry[] = [];
  let x = 0, y = 0;
  const segs = 6;
  for (let s = 0; s < segs; s++) {
    const seg = new THREE.CylinderGeometry(0.3 - s * 0.028, 0.36 - s * 0.028, 1.45, 5, 1);
    const lean = s * 0.085;
    seg.rotateZ(-lean);
    seg.translate(x + Math.sin(lean) * 0.72, y + 0.72, 0);
    parts.push(paint(seg, new THREE.Color(s % 2 ? '#8a6a44' : '#73563a')));
    x += Math.sin(lean) * 1.45;
    y += Math.cos(lean) * 1.42;
  }
  const leafA = new THREE.Color('#4fa043');
  const leafB = new THREE.Color('#3b8438');
  const leafTip = new THREE.Color('#77b84e');
  const fronds = 9;
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2 + r() * 0.3;
    const len = 3.4 + r() * 1.2;
    const up = 0.5 + r() * 0.4;
    const dx = Math.cos(a), dz = Math.sin(a);
    const sx = -dz, sz = dx;
    const p0 = [x, y, 0];
    const p1 = [x + dx * len * 0.45, y + up, dz * len * 0.45];
    const p2 = [x + dx * len, y - 1.0 - r() * 0.6, dz * len];
    const w1 = 0.75, w2 = 0.25;
    // Each frond: a central rib with leaflet "teeth" on both sides, as flat triangles.
    const pts: number[][] = [
      p0, [p1[0] + sx * w1, p1[1] - 0.15, p1[2] + sz * w1], p1,
      p0, p1, [p1[0] - sx * w1, p1[1] - 0.15, p1[2] - sz * w1],
      p1, [p2[0] + sx * w2, p2[1], p2[2] + sz * w2], p2,
      p1, p2, [p2[0] - sx * w2, p2[1], p2[2] - sz * w2],
      p1, [p1[0] + sx * w1, p1[1] - 0.15, p1[2] + sz * w1], [p2[0] + sx * w2, p2[1], p2[2] + sz * w2],
      p1, [p2[0] - sx * w2, p2[1], p2[2] - sz * w2], [p1[0] - sx * w1, p1[1] - 0.15, p1[2] - sz * w1],
    ];
    const g = triGeo(pts);
    const c = f % 2 ? leafA : leafB;
    parts.push(upNormals(paint(g, (yy) => (yy < y - 0.6 ? leafTip : c)), 0.15));
  }
  for (let k = 0; k < 3; k++) {
    const coco = new THREE.IcosahedronGeometry(0.28, 0);
    const a = k * 2.1;
    coco.translate(x + Math.cos(a) * 0.3, y - 0.35, Math.sin(a) * 0.3);
    parts.push(paint(coco, new THREE.Color('#5a3e22')));
  }
  return mergeGeometries(parts)!;
}

// ───────────────────────── stones and beach things ─────────────────────────

/** A rock with moss on its upward faces. */
export function rockGeometry(seed: number, moss: boolean): THREE.BufferGeometry {
  const r = rng(seed);
  const g = new THREE.DodecahedronGeometry(1.4, 0);
  const pos = g.getAttribute('position');
  // Each face keeps its own copy of a corner, so jitter by corner (its position), not by
  // vertex: every copy moves together and the faces stay joined.
  const corners = new Map<string, number[]>();
  for (let k = 0; k < pos.count; k++) {
    const key = `${pos.getX(k).toFixed(3)},${pos.getY(k).toFixed(3)},${pos.getZ(k).toFixed(3)}`;
    let j = corners.get(key);
    if (!j) corners.set(key, (j = [0.85 + r() * 0.3, 0.85 + r() * 0.3, 0.85 + r() * 0.3]));
    pos.setXYZ(k, pos.getX(k) * j[0], pos.getY(k) * j[1], pos.getZ(k) * j[2]);
  }
  g.scale(1.3, 0.8, 1);
  g.translate(0, 0.3, 0);
  const mossC = new THREE.Color('#6b9a48');
  return paint(g, (_y, i, ny) => (moss && ny > 0.62 ? mossC : grey(0.92 + ((i * 37) % 7) * 0.025)));
}

export function pebbleGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const r = rng(9);
  for (let k = 0; k < 4; k++) {
    const g = new THREE.DodecahedronGeometry(0.12 + r() * 0.12, 0);
    g.scale(1.2, 0.55, 1);
    g.translate((r() - 0.5) * 0.9, 0.04, (r() - 0.5) * 0.9);
    parts.push(paint(g, grey(0.85 + r() * 0.3)));
  }
  return mergeGeometries(parts)!;
}

export function shellGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const spiral = new THREE.ConeGeometry(0.16, 0.34, 5, 1);
  spiral.rotateZ(Math.PI / 2.4);
  spiral.translate(0, 0.08, 0);
  parts.push(paint(spiral, (y) => (y > 0.12 ? new THREE.Color('#fbe9da') : new THREE.Color('#f0b9a8'))));
  // A scallop: a flat fan.
  const fan = new THREE.CircleGeometry(0.2, 5, 0, Math.PI);
  fan.rotateX(-Math.PI / 2.3);
  fan.translate(0.45, 0.04, 0.2);
  parts.push(paint(fan, new THREE.Color('#f6d7b8')));
  return mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!;
}

export function starfishGeometry(): THREE.BufferGeometry {
  const pts: number[][] = [];
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    const a0 = a - 0.42, a1 = a + 0.42;
    pts.push([0, 0.06, 0], [Math.cos(a1) * 0.1, 0.04, Math.sin(a1) * 0.1], [Math.cos(a) * 0.32, 0.02, Math.sin(a) * 0.32]);
    pts.push([0, 0.06, 0], [Math.cos(a) * 0.32, 0.02, Math.sin(a) * 0.32], [Math.cos(a0) * 0.1, 0.04, Math.sin(a0) * 0.1]);
  }
  const g = triGeo(pts);
  return upNormals(paint(g, new THREE.Color('#e8794a')), 0.1);
}

export function driftwoodGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const log = new THREE.CylinderGeometry(0.16, 0.22, 3.2, 5, 1);
  log.rotateZ(Math.PI / 2);
  log.translate(0, 0.15, 0);
  parts.push(paint(log, new THREE.Color('#b8a58a')));
  const stub = new THREE.CylinderGeometry(0.06, 0.1, 0.9, 4, 1);
  stub.rotateZ(-0.8);
  stub.translate(0.7, 0.4, 0.05);
  parts.push(paint(stub, new THREE.Color('#a8957a')));
  return mergeGeometries(parts)!;
}
