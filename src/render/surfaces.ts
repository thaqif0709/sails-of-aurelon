import * as THREE from 'three';
import { toonMaterial } from './materials';

/**
 * Surface texture for the town's buildings without any image files: the shader draws
 * plaster mottling and hairline cracks, speckled stone, and wood grain that runs along
 * each beam, all in world space so it flows across merged geometry.
 *
 * Which pattern a triangle gets is worked out once on the CPU from its colour and size
 * (tagSurfaces), and stored in a `surf` attribute: x is the kind (0 none, 1 plaster,
 * 2 stone, 3 wood, 4 hull strakes, 5 deck planks), yzw the direction of the grain. Small triangles (props, trim) get none.
 */

const KIND_NONE = 0, PLASTER = 1, STONE = 2, WOOD = 3;
const MIN_AREA = 0.05; // m² per triangle

const GLSL_NOISE = /* glsl */ `
float sHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float sNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(sHash(i), sHash(i + vec2(1.0, 0.0)), f.x), mix(sHash(i + vec2(0.0, 1.0)), sHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float sFbm(vec2 p) { return 0.5 * sNoise(p) + 0.3 * sNoise(p * 2.03 + 7.1) + 0.2 * sNoise(p * 4.07 + 3.3); }
// Boards laid side by side: uv.x runs along them, uv.y across. Each board has its own
// tone, butt joints staggered from row to row, caulked seams, pegs and grain.
float sPlanks(vec2 uv, float width, float len) {
  float row = floor(uv.y / width), fy = fract(uv.y / width);
  float off = sHash(vec2(row, 3.7)) * len;
  float run = (uv.x + off) / len, col = floor(run), bx = fract(run) * len;
  float f = 1.0 + 0.16 * (sHash(vec2(row, col)) - 0.5);
  float w = sFbm(vec2(uv.x * 0.5, uv.y * 6.0 + row * 3.1)) * 4.0;
  f += 0.07 * sin(uv.y * 55.0 + w) + 0.06 * (sNoise(vec2(uv.x * 1.5, uv.y * 30.0)) - 0.5);
  if (fy < 0.13) f *= 0.6;                       // caulked seam
  if (bx < 0.045 || bx > len - 0.02) f *= 0.62;   // butt joint
  vec2 peg = vec2(min(bx, len - bx) - 0.14, (fy - 0.56) * width);
  if (length(peg) < 0.03) f *= 0.72;             // treenails by the ends
  return f;
}
float surfaceShade(float kind, vec3 P, vec3 N, vec3 G) {
  if (kind < 0.5) return 1.0;
  if (kind > 3.5) {
    // 4: hull strakes, running fore and aft at fixed heights; 5: deck planks.
    if (kind < 4.5) return sPlanks(vec2(abs(N.z) > 0.7 ? P.x : P.z, P.y), 0.3, 3.4);
    return sPlanks(vec2(P.z, P.x), 0.32, 3.0);
  }
  // A frame on the face: T along the grain (or along the wall), B across it.
  vec3 T = G - N * dot(G, N);
  if (dot(T, T) < 1e-4) T = abs(N.y) > 0.7 ? vec3(1.0, 0.0, 0.0) : normalize(cross(vec3(0.0, 1.0, 0.0), N));
  T = normalize(T);
  vec3 B = cross(N, T);
  vec2 uv = vec2(dot(P, T), dot(P, B));
  float f = 1.0;
  if (kind < 1.5) {
    // Plaster: soft blotches, a fine tooth, and the odd hairline crack.
    f += 0.24 * (sFbm(uv * 1.6) - 0.5) + 0.1 * (sNoise(uv * 14.0) - 0.5);
    float c = abs(sNoise(uv * vec2(1.1, 1.7) + 4.0) * 2.0 - 1.0);
    if (c < 0.05 && sNoise(uv * 0.45 + 9.0) > 0.55) f *= 0.72;
    f *= 1.0 - 0.16 * smoothstep(0.5, 0.8, sFbm(uv * 0.35 + 2.0)); // weathered patches
  } else if (kind < 2.5) {
    // Stone: grainy, with dark pits and pale flecks.
    f += 0.26 * (sFbm(uv * 3.0) - 0.5) + 0.1 * (sNoise(uv * 16.0) - 0.5);
    float n = sNoise(uv * 13.0 + 1.7);
    if (n > 0.84) f *= 0.8; else if (n < 0.08) f *= 1.1;
  } else if (kind < 3.5) {
    // Wood: streaks along the grain, wavering, with the odd knot.
    float w = sFbm(vec2(uv.x * 0.6, uv.y * 3.0)) * 5.0;
    float s = sin(uv.y * 38.0 + w);
    f += 0.12 * s + 0.1 * (sNoise(vec2(uv.x * 1.2, uv.y * 30.0)) - 0.5);
    float k = sNoise(vec2(uv.x * 1.4, uv.y * 7.0) + 5.0);
    f *= 1.0 - 0.3 * smoothstep(0.84, 0.94, k);
  }
  return f;
}
`;

/** A toon material that draws the surface texture on tagged geometry. */
export function surfaceMaterial(params: THREE.MeshToonMaterialParameters = {}, opts: { local?: boolean } = {}): THREE.MeshToonMaterial {
  const m = toonMaterial({ vertexColors: true, ...params });
  // local: the pattern is fixed to the object (a ship that moves and rolls), not the world.
  const P = opts.local ? 'transformed' : '(modelMatrix * vec4(transformed, 1.0)).xyz';
  const N = opts.local ? 'objectNormal' : 'normalize(mat3(modelMatrix) * objectNormal)';
  const G = opts.local ? 'surf.yzw' : 'mat3(modelMatrix) * surf.yzw';
  m.userData.surfaces = true;
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 surf;\nvarying vec3 vSurfP;\nvarying vec3 vSurfN;\nvarying vec4 vSurf;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vSurfP = ${P};
        vSurfN = ${N};
        vSurf = vec4(surf.x, ${G});`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSurfP;\nvarying vec3 vSurfN;\nvarying vec4 vSurf;\n' + GLSL_NOISE)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= surfaceShade(floor(vSurf.x + 0.5), vSurfP, normalize(vSurfN), vSurf.yzw);`);
  };
  m.customProgramCacheKey = () => (opts.local ? 'surfaces-v2-local' : 'surfaces-v2');
  return m;
}

const hsl = { h: 0, s: 0, l: 0 };
const tmpC = new THREE.Color();
function kindOf(r: number, g: number, b: number): number {
  tmpC.setRGB(r, g, b).getHSL(hsl);
  const { h, s, l } = hsl;
  if (s < 0.25 && l > 0.28 && l < 0.8) return STONE;
  if (l > 0.68 && s < 0.7) return PLASTER;
  if (h > 0.055 && h < 0.14 && s > 0.15 && l > 0.1 && l < 0.64) return WOOD;
  return KIND_NONE;
}

const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), e3 = new THREE.Vector3(), cr = new THREE.Vector3();

/** Give every mesh under root that uses a surface material its `surf` attribute (once). */
export function tagSurfaces(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (mesh as unknown as THREE.InstancedMesh).isInstancedMesh) return;
    const mat = mesh.material as THREE.Material;
    if (!mat || Array.isArray(mat) || !mat.userData.surfaces) return;
    const geo = mesh.geometry;
    if (geo.getAttribute('surf')) return;
    const pos = geo.getAttribute('position'), col = geo.getAttribute('color');
    const surf = new Float32Array(pos.count * 4);
    if (col) {
      const idx = geo.index;
      const tris = (idx ? idx.count : pos.count) / 3;
      for (let t = 0; t < tris; t++) {
        const i0 = idx ? idx.getX(t * 3) : t * 3, i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1, i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
        a.fromBufferAttribute(pos, i0); b.fromBufferAttribute(pos, i1); c.fromBufferAttribute(pos, i2);
        e1.subVectors(b, a); e2.subVectors(c, b); e3.subVectors(a, c);
        const area = cr.crossVectors(e1, e3).length() / 2;
        if (area < MIN_AREA) continue;
        const kind = kindOf(col.getX(i0), col.getY(i0), col.getZ(i0));
        if (!kind) continue;
        // Grain along the face's long side: the longer of the two shorter edges.
        const es = [e1, e2, e3].sort((p, q) => p.lengthSq() - q.lengthSq());
        const g = es[1].clone().normalize();
        for (const i of [i0, i1, i2]) surf.set([kind, g.x, g.y, g.z], i * 4);
      }
    }
    geo.setAttribute('surf', new THREE.BufferAttribute(surf, 4));
  });
}
