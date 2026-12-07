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

/**
 * A rock: a lumpy dodecahedron with cracks and pale scratches on its sides. A mossy rock
 * has moss on its upward faces, and in the moss tiny plants: cushions, grass tufts, clover
 * and the odd flower. All one mesh. Colours are bright because instances are tinted grey.
 */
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
  const LIFT = 1.6; // instances are tinted about 0.55 grey
  const col = (hex: string, k = LIFT) => new THREE.Color(hex).multiplyScalar(k);
  const mossA = col('#7cb04e', 1.9), mossB = col('#92bc5a', 1.9), mossC = col('#68a046', 1.9);
  const MOSS_UP = 0.62;
  const base = paint(g, (_y, i, ny) => {
    if (moss && ny > MOSS_UP) return [mossA, mossB, mossC][(i * 7 + seed) % 3];
    // A softer, patchy edge: moss creeping just over the rim.
    if (moss && ny > 0.35 && (i * 13 + seed) % 3 === 0) return mossC.clone().lerp(grey(0.95), 0.45);
    return grey(0.92 + ((i * 37) % 7) * 0.025);
  });

  // Detail goes in a soup of loose triangles: position, normal, colour.
  const P: number[] = [], N: number[] = [], C: number[] = [];
  const V = THREE.Vector3;
  const _e1 = new V(), _e2 = new V();
  /** A triangle that faces along n (its winding is fixed to match). Plants show both sides. */
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, k: THREE.Color, n: THREE.Vector3, both = false) => {
    const flip = _e1.subVectors(b, a).cross(_e2.subVectors(c, a)).dot(n) < 0;
    const order = flip ? [a, c, b] : [a, b, c];
    for (const v of order) { P.push(v.x, v.y, v.z); N.push(n.x, n.y, n.z); C.push(k.r, k.g, k.b); }
    if (both) for (const v of [order[0], order[2], order[1]]) { P.push(v.x, v.y, v.z); N.push(n.x, n.y, n.z); C.push(k.r, k.g, k.b); }
  };
  const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, k: THREE.Color, n: THREE.Vector3) => { tri(a, b, c, k, n); tri(a, c, d, k, n); };
  const bp = base.getAttribute('position');
  const faces: { a: THREE.Vector3; b: THREE.Vector3; c: THREE.Vector3; n: THREE.Vector3; area: number }[] = [];
  for (let k = 0; k < bp.count; k += 3) {
    const a = new V().fromBufferAttribute(bp, k), b = new V().fromBufferAttribute(bp, k + 1), c = new V().fromBufferAttribute(bp, k + 2);
    const n = new V().subVectors(b, a).cross(new V().subVectors(c, a));
    const area = n.length() / 2;
    if (area < 1e-4) continue;
    faces.push({ a, b, c, n: n.normalize(), area });
  }
  const inFace = (f: (typeof faces)[number]) => {
    let u = r(), v = r();
    if (u + v > 1) { u = 1 - u; v = 1 - v; }
    return f.a.clone().addScaledVector(new V().subVectors(f.b, f.a), u).addScaledVector(new V().subVectors(f.c, f.a), v);
  };
  /** Is p inside face f, at least `m` in from its edges (barycentric)? */
  const inside = (f: (typeof faces)[number], p: THREE.Vector3, m = 0.04) => {
    const v0 = new V().subVectors(f.b, f.a), v1 = new V().subVectors(f.c, f.a), v2 = new V().subVectors(p, f.a);
    const d00 = v0.dot(v0), d01 = v0.dot(v1), d11 = v1.dot(v1), d20 = v2.dot(v0), d21 = v2.dot(v1);
    const den = d00 * d11 - d01 * d01;
    const v = (d11 * d20 - d01 * d21) / den, w = (d00 * d21 - d01 * d20) / den;
    return v > m && w > m && v + w < 1 - m;
  };
  /** A thin strip on a face from p along dir (in the face plane), lifted off it a hair. */
  const strip = (f: (typeof faces)[number], p: THREE.Vector3, dir: THREE.Vector3, len: number, w: number, k: THREE.Color) => {
    const side = new V().crossVectors(f.n, dir).normalize().multiplyScalar(w / 2);
    const lift = f.n.clone().multiplyScalar(0.012);
    const a = p.clone().add(lift), b = p.clone().addScaledVector(dir, len).add(lift);
    quad(a.clone().sub(side), a.clone().add(side), b.clone().add(side), b.clone().sub(side), k, f.n);
    return b.sub(lift);
  };
  const sides = faces.filter((f) => Math.abs(f.n.y) < (moss ? 0.34 : 0.7));
  // Cracks: dark, jagged, three or four kinks long.
  const crackC = grey(0.42), scratchC = grey(1.3);
  for (let k = 0; k < 10 && sides.length; k++) {
    const f = sides[Math.floor(r() * sides.length)];
    let p = f.a.clone().add(f.b).add(f.c).divideScalar(3).lerp(inFace(f), 0.6);
    const t = new V().subVectors(f.b, f.a).normalize();
    const u = new V().crossVectors(f.n, t);
    const ang = r() * Math.PI * 2;
    const segs = 3 + Math.floor(r() * 3);
    for (let s = 0; s < segs; s++) {
      const a = ang + (r() - 0.5) * 1.1;
      const dir = t.clone().multiplyScalar(Math.cos(a)).addScaledVector(u, Math.sin(a));
      let len = 0.16 + r() * 0.18;
      while (len > 0.03 && !inside(f, p.clone().addScaledVector(dir, len))) len *= 0.5;
      if (len <= 0.03) break; // reached the face's edge
      p = strip(f, p, dir, len, 0.055 - s * 0.008, crackC);
    }
  }
  // Scratches: pale, straight, in little parallel sets, as if something dragged past.
  for (let k = 0; k < 3 && sides.length; k++) {
    const f = sides[Math.floor(r() * sides.length)];
    const p = f.a.clone().add(f.b).add(f.c).divideScalar(3).lerp(inFace(f), 0.5);
    const t = new V().subVectors(f.c, f.a).normalize();
    const u = new V().crossVectors(f.n, t);
    const a = r() * Math.PI;
    const dir = t.clone().multiplyScalar(Math.cos(a)).addScaledVector(u, Math.sin(a));
    const across = new V().crossVectors(f.n, dir).normalize();
    for (let m = 0; m < 2 + Math.floor(r() * 2); m++) {
      const q = p.clone().addScaledVector(across, m * 0.06);
      let len = 0.24 + r() * 0.16;
      while (len > 0.05 && !(inside(f, q) && inside(f, q.clone().addScaledVector(dir, len)))) len *= 0.6;
      if (len > 0.05) strip(f, q, dir, len, 0.02, scratchC);
    }
  }

  if (moss) {
    const up = new V(0, 1, 0);
    const blade = [col('#8ed456', 1.9), col('#a6dc64', 1.9), col('#76b84a', 1.9), col('#bce47a', 1.9)];
    const petals = [col('#fff6e0', 1.5), col('#ffd84a', 1.4), col('#f6a0c0', 1.4), col('#c8a8f0', 1.4)];
    const cushion = [col('#9cd062', 1.9), col('#5f9640', 1.9), col('#b4dc70', 1.9)];
    for (const f of faces.filter((q) => q.n.y > MOSS_UP)) {
      const count = Math.round(f.area * 14);
      for (let k = 0; k < count; k++) {
        const p = inFace(f).addScaledVector(f.n, 0.004);
        const kind = r();
        if (kind < 0.35) {
          // A moss cushion: a low, squashed little dome.
          const rad = 0.05 + r() * 0.06, h = rad * (0.5 + r() * 0.4), c = cushion[Math.floor(r() * cushion.length)];
          const n = 5, top = p.clone().addScaledVector(up, h);
          for (let s = 0; s < n; s++) {
            const a0 = (s / n) * Math.PI * 2, a1 = ((s + 1) / n) * Math.PI * 2;
            const e0 = p.clone().add(new V(Math.cos(a0) * rad, 0, Math.sin(a0) * rad)), e1 = p.clone().add(new V(Math.cos(a1) * rad, 0, Math.sin(a1) * rad));
            tri(e0, top, e1, c, new V(Math.cos((a0 + a1) / 2) * 0.5, 1, Math.sin((a0 + a1) / 2) * 0.5).normalize());
          }
        } else if (kind < 0.75) {
          // A grass tuft: three or four thin blades, leaning out.
          const nb = 3 + Math.floor(r() * 2), hgt = 0.08 + r() * 0.1;
          for (let s = 0; s < nb; s++) {
            const a = r() * Math.PI * 2, lean = 0.3 + r() * 0.5;
            const w = 0.012 + r() * 0.01, dx = Math.cos(a), dz = Math.sin(a);
            const tip = p.clone().add(new V(dx * lean * hgt, hgt * (0.7 + r() * 0.5), dz * lean * hgt));
            const side = new V(-dz * w, 0, dx * w);
            tri(p.clone().sub(side), p.clone().add(side), tip, blade[Math.floor(r() * blade.length)], new V(dx * 0.3, 1, dz * 0.3).normalize(), true);
          }
        } else if (kind < 0.88) {
          // Clover: three round-ish leaves on a short stalk.
          const h = 0.03 + r() * 0.03, c = blade[Math.floor(r() * 2) + 1], ctr = p.clone().addScaledVector(up, h);
          const rot = r() * 6;
          for (let s = 0; s < 3; s++) {
            const a = rot + (s / 3) * Math.PI * 2, L = 0.045;
            const o = ctr.clone().add(new V(Math.cos(a) * L, 0.006, Math.sin(a) * L));
            const l = ctr.clone().add(new V(Math.cos(a - 0.6) * L * 0.8, 0.012, Math.sin(a - 0.6) * L * 0.8));
            const rr = ctr.clone().add(new V(Math.cos(a + 0.6) * L * 0.8, 0.012, Math.sin(a + 0.6) * L * 0.8));
            tri(ctr, l, o, c, up, true); tri(ctr, o, rr, c, up, true);
          }
          tri(p.clone().add(new V(-0.006, 0, 0)), p.clone().add(new V(0.006, 0, 0)), ctr, blade[2], up, true);
        } else {
          // A tiny flower: a stalk and a five-petalled star.
          const h = 0.12 + r() * 0.1, head = p.clone().addScaledVector(up, h), c = petals[Math.floor(r() * petals.length)];
          tri(p.clone().add(new V(-0.008, 0, 0)), p.clone().add(new V(0.008, 0, 0)), head, blade[2], new V(0, 0.3, 1).normalize(), true);
          const R = 0.05 + r() * 0.02;
          for (let s = 0; s < 5; s++) {
            const a0 = (s / 5) * Math.PI * 2, a1 = a0 + 0.55;
            tri(head, head.clone().add(new V(Math.cos(a0) * R, 0.008, Math.sin(a0) * R)), head.clone().add(new V(Math.cos(a1) * R, 0.008, Math.sin(a1) * R)), c, up, true);
          }
          const eye = col('#ffcc33', 1.5);
          tri(head.clone().add(new V(-0.01, 0.014, -0.006)), head.clone().add(new V(0.01, 0.014, -0.006)), head.clone().add(new V(0, 0.014, 0.012)), eye, up, true);
        }
      }
    }
  }

  const detail = new THREE.BufferGeometry();
  detail.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  detail.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  detail.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  return P.length ? mergeGeometries([base, detail])! : base;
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
