import * as THREE from 'three';
import { fbm, rng } from './noise';
import { calmZones, WAVE_GLSL, waveUniforms, islandUniform, sea } from './waves';
import type { Look } from './daycycle';
import { toonMaterial } from '../render/materials';
import * as F from './flora';
import { addCircle, addBoxSolid, addPlatform } from './collide';

export * from '../shared/terrain';
import { ISLANDS, SEABED, VILLAGE, terrainHeight, islandGrid, havenSurface, type Island } from '../shared/terrain';

for (const i of ISLANDS) calmZones.push({ x: i.x, z: i.z, r: i.r });

const C = (hex: string) => new THREE.Color(hex);
const PAL = {
  deepSand: C('#8a7a5a'),
  wetSand: C('#c9ac76'),
  sand: C('#ecd7a2'),
  grass: C('#5e9a48'),
  grass2: C('#7aae52'),
  darkGrass: C('#3f7a3c'),
  rock: C('#7d7468'),
  rock2: C('#94897a'),
  cliff: C('#5e574f'),
  ruinGrass: C('#9ab46a'),
  dryGrass: C('#a9b565'),
  meadow: C('#6aa84c'),
  earth: C('#9a7d55'),
  path: C('#8b7a5c'),
  mortar: C('#6a6252'),
  mossy: C('#5a7f3e'),
  shingle: C('#a59a86'),
};

/** Tidehaven's ground: sand on the beaches, rock on the cliffs and stacks, grass and bare earth between. */
function havenColor(i: Island, h: number, slope: number, x: number, z: number): THREE.Color {
  const n = fbm(x * 0.08, z * 0.08, i.seed + 9, 2);
  const s = havenSurface(x, z);
  if (slope > 0.36 || (s.rock > 0.7 && slope > 0.15) || (s.rock > 0.9 && h > 4.2 && n > 0.45)) return (n > 0.5 ? PAL.rock2 : PAL.rock).clone().lerp(PAL.cliff, slope > 0.5 ? 0.5 : 0);
  if (h < 1.45) return s.rock > 0.6 ? PAL.shingle.clone().lerp(PAL.sand, n) : PAL.sand.clone();
  // Under the paving: packed earth in the joints, going green toward the edges.
  if (s.paved > 0.6) return PAL.mortar.clone().lerp(PAL.mossy, Math.max(0, Math.min(1, 1.15 - s.paved / 3.2 + (n - 0.5) * 0.6)) * 0.8);
  if (h < 2.1) return PAL.sand.clone().lerp(PAL.dryGrass, (h - 1.45) / 0.65);
  const m = fbm(x * 0.035 + 7, z * 0.035, i.seed + 31, 3);
  // Trodden earth round the houses and bare patches on the slopes; meadow on the hill.
  if (s.town > 0.25 && s.paved > -1.6 && m > 0.5) return PAL.path.clone().lerp(PAL.grass, 0.3 + n * 0.3);
  if (m > 0.7 || (slope > 0.24 && n > 0.5)) return PAL.earth.clone().lerp(PAL.grass, 0.25 + n * 0.3);
  const g = h > 5.2 ? (n > 0.5 ? PAL.meadow : PAL.darkGrass) : n > 0.58 ? PAL.grass2 : n < 0.34 ? PAL.darkGrass : PAL.grass;
  return g.clone().lerp(PAL.dryGrass, h < 2.6 ? 0.45 : m < 0.36 ? 0.3 : 0);
}

function terrainColor(i: Island, h: number, slope: number, x: number, z: number): THREE.Color {
  const n = fbm(x * 0.08, z * 0.08, i.seed + 9, 2);
  if (h < -3) return PAL.deepSand.clone().lerp(PAL.wetSand, Math.max(0, (h + 10) / 7));
  if (h < 0.3) return PAL.wetSand.clone().lerp(PAL.sand, (h + 3) / 3.3);
  if (i.kind === 'haven') return havenColor(i, h, slope, x, z);
  if (h < 1.6 && i.kind !== 'rocky') return PAL.sand;
  if (i.kind === 'rocky' || slope > 0.62) return (n > 0.5 ? PAL.rock2 : PAL.rock).clone().lerp(PAL.cliff, slope > 0.8 ? 0.5 : 0);
  if (h > i.h * 0.82 && i.kind !== 'ruins') return PAL.rock2;
  const g = i.kind === 'ruins' ? PAL.ruinGrass : n > 0.55 ? PAL.grass2 : n < 0.35 ? PAL.darkGrass : PAL.grass;
  return g.clone();
}

function buildTerrain(i: Island): THREE.BufferGeometry {
  const grid = islandGrid(i);
  const { n, step } = grid;
  const N = n + 1;
  // One shared vertex per grid point, so normals and colours run smoothly across the ground.
  const pos = new Float32Array(N * N * 3);
  for (let gx = 0; gx <= n; gx++) for (let gz = 0; gz <= n; gz++) {
    const k = (gx * N + gz) * 3;
    pos[k] = grid.x0 + gx * step; pos[k + 1] = grid.h[gx * N + gz]; pos[k + 2] = grid.z0 + gz * step;
  }
  const idx: number[] = [];
  const low = (k: number) => grid.h[k] <= SEABED + 0.01;
  const tri = (p: number, q: number, r: number) => {
    // Faces lying on the open seabed are drawn by the seabed instead.
    if (low(p) && low(q) && low(r)) return;
    idx.push(p, q, r);
  };
  for (let gx = 0; gx < n; gx++) {
    for (let gz = 0; gz < n; gz++) {
      const p00 = gx * N + gz, p10 = (gx + 1) * N + gz, p01 = gx * N + gz + 1, p11 = (gx + 1) * N + gz + 1;
      if ((gx + gz) % 2 === 0) { tri(p00, p01, p11); tri(p00, p11, p10); }
      else { tri(p00, p01, p10); tri(p10, p01, p11); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Colour each vertex from its own height and slope, with a faint jitter of tone.
  const nrm = g.getAttribute('normal');
  const col = new Float32Array(N * N * 3);
  for (let k = 0; k < N * N; k++) {
    const x = pos[k * 3], h = pos[k * 3 + 1], z = pos[k * 3 + 2];
    const slope = 1 - Math.abs(nrm.getY(k));
    const c = terrainColor(i, h, slope, x, z);
    const jit = 0.97 + (((Math.imul(Math.floor(x * 7.3 + z * 3.1) | 0, 2654435761) >>> 0) % 1000) / 1000) * 0.06;
    col[k * 3] = c.r * jit; col[k * 3 + 1] = c.g * jit; col[k * 3 + 2] = c.b * jit;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/**
 * The island ground's material: toon lighting over the vertex colours, with a texture of
 * fine grain and broader patches laid on in world space, stronger on sand and earth.
 */
function groundMaterial(): THREE.MeshToonMaterial {
  const m = toonMaterial({ vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGroundP;\nvarying float vGroundUp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGroundP = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvGroundUp = normalize(mat3(modelMatrix) * objectNormal).y;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vGroundP;
varying float vGroundUp;
float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), u.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), u.x), u.y);
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec2 q = vGroundP.xz;
  float patches = gNoise(q * 0.11) * 0.6 + gNoise(q * 0.29) * 0.4;
  float grain = gNoise(q * 1.7) * 0.55 + gNoise(q * 4.3) * 0.45;
  // Steep ground: streaks down the slope, like weathered strata.
  float strata = gNoise(vec2(vGroundP.y * 2.2, (q.x + q.y) * 0.15));
  float steep = 1.0 - smoothstep(0.55, 0.85, vGroundUp);
  float shade = 1.0 + (patches - 0.5) * 0.24 + (grain - 0.5) * 0.2 + (strata - 0.5) * 0.2 * steep;
  diffuseColor.rgb *= shade;
}`);
  };
  m.customProgramCacheKey = () => 'ground-v1';
  return m;
}

function colorize(g: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(hex);
  const n = geo.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) { arr[k * 3] = c.r; arr[k * 3 + 1] = c.g; arr[k * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  geo.deleteAttribute('uv');
  geo.computeVertexNormals();
  return geo;
}

/** Toon-lit material for emissive glow objects (lanterns, crystals). */
function glowMaterial(hex: string) {
  return new THREE.MeshBasicMaterial({ color: hex, fog: true });
}

export interface IslandsHandle {
  group: THREE.Group;
  update(time: number, dt: number, look: Look, sunDir: THREE.Vector3, cam?: THREE.Vector3): void;
  lanternLights: THREE.PointLight[];
}

export function buildIslands(): IslandsHandle {
  const group = new THREE.Group();
  group.name = 'islands';
  const mat = groundMaterial();
  const propMat = toonMaterial({ vertexColors: true });

  type Inst = { m: THREE.Matrix4; c?: THREE.Color };
  const lists: Record<string, Inst[]> = {};
  const put = (key: string, m: THREE.Matrix4, c?: THREE.Color) => (lists[key] ??= []).push({ m: m.clone(), c });
  const glows: { mesh: THREE.Mesh; base: number; mat: THREE.MeshBasicMaterial }[] = [];
  const spinners: { obj: THREE.Object3D; speed: number; bob?: number; baseY?: number }[] = [];
  const beams: Beam[] = [];
  const lanternLights: THREE.PointLight[] = [];

  for (const isl of ISLANDS) {
    const terrain = new THREE.Mesh(buildTerrain(isl), mat);
    terrain.name = isl.name;
    terrain.receiveShadow = true;
    group.add(terrain);

    scatterFlora(isl, put);

    if (isl.kind === 'outpost') buildOutpost(isl, group, propMat, glows, beams, lanternLights);
    if (isl.kind === 'ruins') buildRuins(isl, group, propMat, glows, spinners);
    if (isl.kind === 'shrine') buildShrine(isl, group, propMat, glows);
  }

  const still = propMat;
  const kinds: Record<string, { geo: THREE.BufferGeometry; mat: THREE.Material; shadow?: boolean }> = {
    palm: { geo: F.palmGeometry(3), mat: F.floraMaterial({ sway: 0.05, swayFrom: 5.5, stiff: 1.6 }), shadow: true },
    palm2: { geo: F.palmGeometry(8), mat: F.floraMaterial({ sway: 0.05, swayFrom: 5.5, stiff: 1.6 }), shadow: true },
    tree: { geo: F.treeGeometry(4), mat: F.floraMaterial({ sway: 0.035, swayFrom: 2.5, stiff: 1.3 }), shadow: true },
    tree2: { geo: F.treeGeometry(12), mat: F.floraMaterial({ sway: 0.035, swayFrom: 2.5, stiff: 1.3 }), shadow: true },
    bush: { geo: F.bushGeometry(2), mat: F.floraMaterial({ sway: 0.05, swayFrom: 0.3 }) },
    bush2: { geo: F.bushGeometry(6), mat: F.floraMaterial({ sway: 0.05, swayFrom: 0.3 }) },
    berry: { geo: F.bushGeometry(9, true), mat: F.floraMaterial({ sway: 0.05, swayFrom: 0.3 }) },
    rock: { geo: F.rockGeometry(1, false), mat: still },
    mossRock: { geo: F.rockGeometry(2, true), mat: still },
    grass: { geo: F.grassTuftGeometry(), mat: F.floraMaterial({ sway: 0.32, stiff: 1.5, fade: [70, 110], doubleSide: true }) },
    fern: { geo: F.fernGeometry(), mat: F.floraMaterial({ sway: 0.14, stiff: 1.4, fade: [80, 120], doubleSide: true }) },
    flowerW: { geo: F.flowerGeometry('#f4f1ea'), mat: F.floraMaterial({ sway: 0.25, stiff: 1.5, fade: [60, 95], doubleSide: true }) },
    flowerY: { geo: F.flowerGeometry('#f6c93c'), mat: F.floraMaterial({ sway: 0.25, stiff: 1.5, fade: [60, 95], doubleSide: true }) },
    flowerP: { geo: F.flowerGeometry('#ee8fb4'), mat: F.floraMaterial({ sway: 0.25, stiff: 1.5, fade: [60, 95], doubleSide: true }) },
    flowerR: { geo: F.flowerGeometry('#e0503e'), mat: F.floraMaterial({ sway: 0.25, stiff: 1.5, fade: [60, 95], doubleSide: true }) },
    flowerB: { geo: F.flowerGeometry('#7c8ff0'), mat: F.floraMaterial({ sway: 0.25, stiff: 1.5, fade: [60, 95], doubleSide: true }) },
    pebbles: { geo: F.pebbleGeometry(), mat: F.floraMaterial({ sway: 0, fade: [50, 80] }) },
    shell: { geo: F.shellGeometry(), mat: F.floraMaterial({ sway: 0, fade: [40, 65], doubleSide: true }) },
    starfish: { geo: F.starfishGeometry(), mat: F.floraMaterial({ sway: 0, fade: [40, 65], doubleSide: true }) },
    driftwood: { geo: F.driftwoodGeometry(), mat: still },
  };
  const FADE_END: Record<string, number> = { grass: 110, fern: 120, flowerW: 95, flowerY: 95, flowerP: 95, flowerR: 95, flowerB: 95, pebbles: 80, shell: 65, starfish: 65 };
  const culled: { im: THREE.InstancedMesh; at: THREE.Vector3; r: number; far: number }[] = [];
  for (const [key, list] of Object.entries(lists)) {
    const k = kinds[key];
    if (!k || !list.length) continue;
    // One instanced mesh per island per kind would cull better, but a kind's list spans
    // islands; split by island so off-screen islands are skipped.
    const byIsland = new Map<number, Inst[]>();
    for (const it of list) {
      const e = it.m.elements;
      const ni = nearestIndex(e[12], e[14]);
      (byIsland.get(ni) ?? byIsland.set(ni, []).get(ni)!).push(it);
    }
    for (const part of byIsland.values()) {
      const im = new THREE.InstancedMesh(k.geo, k.mat, part.length);
      const white = new THREE.Color(1, 1, 1);
      part.forEach((it, n) => { im.setMatrixAt(n, it.m); im.setColorAt(n, it.c ?? white); });
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.computeBoundingSphere();
      im.castShadow = !!k.shadow;
      group.add(im);
      // Past this distance the clump is too small to see (or has faded right out): don't draw it.
      const fade = FADE_END[key] ?? (k.shadow ? 900 : 260);
      im.computeBoundingSphere();
      culled.push({ im, at: im.boundingSphere!.center.clone(), r: im.boundingSphere!.radius, far: fade });
    }
  }

  const foam = buildShoreFoam();
  group.add(foam.mesh);

  return {
    group,
    lanternLights,
    update(time, _dt, look, sunDir, cam) {
      F.floraUniforms.uFloraTime.value = time;
      if (cam) for (const c of culled) c.im.visible = Math.hypot(c.at.x - cam.x, c.at.z - cam.z) - c.r < c.far;
      foam.uniforms.uTime.value = time;
      foam.uniforms.uSeaScale.value = sea.scale;
      foam.uniforms.uFoam.value.copy(look.foam);
      foam.uniforms.uFogColor.value.copy(look.fog);
      foam.uniforms.uFogDensity.value = look.fogDensity;
      const lit = look.lanterns;
      for (const g of glows) {
        const flicker = 0.85 + 0.15 * Math.sin(time * 7 + g.base * 13) * Math.sin(time * 3.1 + g.base);
        g.mat.color.setRGB(1, 0.78, 0.42).multiplyScalar(0.35 + lit * 0.9 * flicker);
        if (g.base > 100) g.mat.color.setRGB(0.55, 1, 0.95).multiplyScalar(0.7 + 0.3 * Math.sin(time * 1.7));
      }
      for (const s of spinners) {
        s.obj.rotation.y += s.speed * _dt;
        if (s.bob !== undefined && s.baseY !== undefined) s.obj.position.y = s.baseY + Math.sin(time * 0.8) * s.bob;
      }
      for (const b of beams) {
        b.pivot.rotation.y = time * 0.6;
        b.mat.opacity = 0.22 * Math.max(0, lit - 0.3);
        b.pivot.visible = b.mat.opacity > 0.01;
      }
      for (const l of lanternLights) l.intensity = lit * 40 * (0.9 + 0.1 * Math.sin(time * 9));
      void sunDir;
    },
  };
}

function addBox(group: THREE.Group, mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, hex: string, ry = 0) {
  const g = colorize(new THREE.BoxGeometry(w, h, d), hex);
  const m = new THREE.Mesh(g, mat);
  m.position.set(x, y, z);
  m.rotation.y = ry;
  group.add(m);
  return m;
}

function addLantern(group: THREE.Group, glows: { mesh: THREE.Mesh; base: number; mat: THREE.MeshBasicMaterial }[], x: number, y: number, z: number, size = 0.5) {
  const mat = glowMaterial('#ffc46a');
  const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(size, 0), mat);
  mesh.position.set(x, y, z);
  group.add(mesh);
  glows.push({ mesh, base: Math.random() * 10, mat });
}

interface Beam { pivot: THREE.Group; mat: THREE.MeshBasicMaterial }

function buildOutpost(isl: Island, group: THREE.Group, mat: THREE.Material, glows: { mesh: THREE.Mesh; base: number; mat: THREE.MeshBasicMaterial }[], beams: Beam[], lights: THREE.PointLight[]) {
  // Village on the south shore, facing the starting waters.
  const vx = VILLAGE.x, vz = VILLAGE.z;
  const huts = [
    [-14, 0, 0.3, '#b65a3c'], [0, -8, -0.2, '#3c6ab6'], [13, 2, 0.5, '#d8a23a'], [-6, 6, 0.1, '#5a9a6a'],
  ] as const;
  for (const [ox, oz, ry, roof] of huts) {
    const x = vx + ox, z = vz + oz;
    const y = terrainHeight(x, z);
    const hut = new THREE.Group();
    hut.position.set(x, y, z);
    hut.rotation.y = ry;
    addBox(hut, mat, 6, 4, 5, 0, 2, 0, '#c9a77a');
    const roofG = colorize(new THREE.ConeGeometry(5, 3, 4), roof);
    roofG.rotateY(Math.PI / 4);
    const r = new THREE.Mesh(roofG, mat);
    r.position.y = 5.5;
    r.scale.set(1.15, 1, 1);
    hut.add(r);
    addBox(hut, mat, 1.4, 2.4, 0.2, 0, 1.2, 2.55, '#5a3a22');
    group.add(hut);
    addBoxSolid(x, z, 6, 5, ry, y - 1, y + 7);
    addLantern(group, glows, x + Math.cos(ry) * 2.5, y + 3, z + 3.2, 0.35);
  }
  // Dock reaching south from the beach into the sea.
  const dockX = vx + 2;
  let dockZ0 = vz;
  while (terrainHeight(dockX, dockZ0) > 1.2 && dockZ0 < vz + 40) dockZ0 += 0.5;
  const DOCK_N = 18;
  for (let k = 0; k < DOCK_N; k++) {
    const z = dockZ0 + k * 3;
    addBox(group, mat, 4, 0.35, 3.1, dockX, 1.6, z, k % 2 ? '#8a6a48' : '#7a5c3c');
    if (k % 3 === 0) {
      addBox(group, mat, 0.5, 8, 0.5, dockX - 2, -2.2, z, '#5a4430');
      addBox(group, mat, 0.5, 8, 0.5, dockX + 2, -2.2, z, '#5a4430');
    }
  }
  const dockEnd = dockZ0 + (DOCK_N - 1) * 3;
  addLantern(group, glows, dockX - 2, 3.6, dockEnd, 0.45);
  {
    const z0 = dockZ0 - 1.55, z1 = dockEnd + 1.55;
    addPlatform(dockX, (z0 + z1) / 2, 4, z1 - z0, 0, 1.775);
  }
  addBox(group, mat, 0.3, 2.2, 0.3, dockX - 2, 2.4, dockEnd, '#5a4430');

  // Lighthouse on the island's crown, its beam sweeping the night.
  const lx = isl.x - 18, lz = isl.z - 10;
  const ly = terrainHeight(lx, lz);
  const tower = new THREE.Group();
  tower.position.set(lx, ly - 1, lz);
  addCircle(lx, lz, 3.7, ly - 2, ly + 25);
  for (let s = 0; s < 6; s++) {
    const g = colorize(new THREE.CylinderGeometry(3.2 - s * 0.32, 3.5 - s * 0.32, 3.2, 8), s % 2 ? '#c84a3a' : '#f2ece0');
    const m = new THREE.Mesh(g, mat);
    m.position.y = 1.6 + s * 3.2;
    tower.add(m);
  }
  addBox(tower, mat, 4.6, 0.5, 4.6, 0, 19.5, 0, '#3a3a44');
  const lampMat = glowMaterial('#fff2c0');
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 2.4, 8), lampMat);
  lamp.position.y = 21;
  tower.add(lamp);
  glows.push({ mesh: lamp, base: 3.3, mat: lampMat });
  const cap = new THREE.Mesh(colorize(new THREE.ConeGeometry(2.4, 2.4, 8), '#3a3a44'), mat);
  cap.position.y = 23.4;
  tower.add(cap);
  const beamGeo = new THREE.ConeGeometry(5, 110, 12, 6, true);
  beamGeo.translate(0, -55, 0);
  beamGeo.rotateZ(Math.PI / 2);
  {
    // Fade the beam out along its length.
    const p = beamGeo.getAttribute('position');
    const cols = new Float32Array(p.count * 3);
    for (let k = 0; k < p.count; k++) {
      const f = Math.pow(Math.max(0, 1 - p.getX(k) / 110), 1.6);
      cols[k * 3] = f; cols[k * 3 + 1] = f * 0.95; cols[k * 3 + 2] = f * 0.8;
    }
    beamGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  }
  const beamMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const beam = new THREE.Mesh(beamGeo, beamMat);
  const beamPivot = new THREE.Group();
  beamPivot.position.y = 21;
  const beam2 = beam.clone();
  beam2.rotation.y = Math.PI;
  beamPivot.add(beam, beam2);
  tower.add(beamPivot);
  beams.push({ pivot: beamPivot, mat: beamMat });
  group.add(tower);

  const light = new THREE.PointLight('#ffb766', 0, 60, 1.6);
  light.position.set(vx, terrainHeight(vx, vz) + 6, vz + 4);
  group.add(light);
  lights.push(light);
}

function buildRuins(isl: Island, group: THREE.Group, mat: THREE.Material, glows: { mesh: THREE.Mesh; base: number; mat: THREE.MeshBasicMaterial }[], spinners: { obj: THREE.Object3D; speed: number; bob?: number; baseY?: number }[]) {
  const stone = '#efe6cf';
  const gold = '#d9b25a';
  const cx = isl.x + 10, cz = isl.z + 6;
  const cy = terrainHeight(cx, cz);
  // Great tilted rings, half buried.
  const ringData = [[0, 0, 22, 0.6, 0.3], [18, -14, 14, -0.4, 1.2], [-20, 10, 11, 0.9, -0.6]];
  for (const [ox, oz, r, tx, ty] of ringData) {
    const g = colorize(new THREE.TorusGeometry(r, 1.4, 5, 28), gold);
    const m = new THREE.Mesh(g, mat);
    m.position.set(cx + ox, cy + r * 0.45, cz + oz);
    m.rotation.set(tx, ty, 0.2);
    group.add(m);
    solidAlongCurve(m, (k) => new THREE.Vector3(Math.cos(k * Math.PI * 2) * r, Math.sin(k * Math.PI * 2) * r, 0), 1.7, 72);
  }
  // Broken columns.
  const rand = rng(isl.seed);
  for (let k = 0; k < 14; k++) {
    const a = (k / 14) * Math.PI * 2;
    const x = cx + Math.cos(a) * 30, z = cz + Math.sin(a) * 30;
    const y = terrainHeight(x, z);
    const h = 3 + rand() * 9;
    const col = new THREE.Mesh(colorize(new THREE.CylinderGeometry(1.1, 1.3, h, 6), stone), mat);
    col.position.set(x, y + h / 2 - 0.5, z);
    col.rotation.set((rand() - 0.5) * 0.3, 0, (rand() - 0.5) * 0.3);
    group.add(col);
    addCircle(x, z, 1.4, y - 1, y + h);
  }
  // A fallen tower lying sideways.
  const tower = new THREE.Mesh(colorize(new THREE.CylinderGeometry(4, 4.6, 34, 8), stone), mat);
  tower.position.set(cx - 34, cy + 2, cz - 22);
  tower.rotation.set(0.15, 0.6, Math.PI / 2 - 0.25);
  group.add(tower);
  solidAlongCurve(tower, (k) => new THREE.Vector3(0, -17 + 34 * k, 0), 4.6, 12);
  const dome = new THREE.Mesh(colorize(new THREE.SphereGeometry(5, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), gold), mat);
  dome.position.set(cx - 50, cy + 6, cz - 30);
  dome.rotation.z = Math.PI / 2 + 0.3;
  group.add(dome);
  addCircle(cx - 50, cz - 30, 5, cy - 2, cy + 12);

  // The shard: a floating relic crystal.
  const crystalMat = glowMaterial('#8ff6e6');
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(3, 0), crystalMat);
  crystal.scale.set(0.8, 1.6, 0.8);
  const baseY = cy + 16;
  crystal.position.set(cx, baseY, cz);
  group.add(crystal);
  spinners.push({ obj: crystal, speed: 0.4, bob: 1.2, baseY });
  glows.push({ mesh: crystal, base: 101, mat: crystalMat });
  for (let k = 0; k < 3; k++) {
    const shardMat = glowMaterial('#ffe9a8');
    const shard = new THREE.Mesh(new THREE.TetrahedronGeometry(0.8, 0), shardMat);
    const pivot = new THREE.Group();
    pivot.position.set(cx, baseY, cz);
    shard.position.set(6, (k - 1) * 2, 0);
    pivot.rotation.y = (k / 3) * Math.PI * 2;
    pivot.add(shard);
    group.add(pivot);
    spinners.push({ obj: pivot, speed: 0.9 + k * 0.2 });
  }
}

function buildShrine(isl: Island, group: THREE.Group, mat: THREE.Material, glows: { mesh: THREE.Mesh; base: number; mat: THREE.MeshBasicMaterial }[]) {
  const cx = isl.x, cz = isl.z;
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2;
    const x = cx + Math.cos(a) * 14, z = cz + Math.sin(a) * 14;
    const y = terrainHeight(x, z);
    addBox(group, mat, 0.9, 4, 0.9, x, y + 1.8, z, '#a89a86');
    addCircle(x, z, 0.65, y - 1, y + 4);
    addLantern(group, glows, x, y + 4.4, z, 0.55);
  }
  const y = terrainHeight(cx, cz);
  addBox(group, mat, 5, 1, 5, cx, y + 0.3, cz, '#b8aa94');
  addBox(group, mat, 3, 1, 3, cx, y + 1.3, cz, '#c8baa4');
  addPlatform(cx, cz, 5, 5, 0, y + 0.8);
  addPlatform(cx, cz, 3, 3, 0, y + 1.8);
  addLantern(group, glows, cx, y + 3.2, cz, 0.9);
}

/** A ring of surf around each island that rides the waves. */
function buildShoreFoam() {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let base = 0;
  for (const isl of ISLANDS) {
    const N = 120;
    const coast: number[] = [];
    for (let k = 0; k < N; k++) {
      const a = (k / N) * Math.PI * 2;
      let d = isl.r * 1.8;
      while (d > 0 && terrainHeight(isl.x + Math.cos(a) * d, isl.z + Math.sin(a) * d) < -0.4) d -= 0.75;
      coast.push(d);
    }
    for (let k = 0; k <= N; k++) {
      const a = (k / N) * Math.PI * 2;
      const d = coast[k % N];
      for (const [off, v] of [[-1.5, 0], [4.5, 1]] as const) {
        pos.push(isl.x + Math.cos(a) * (d + off), 0, isl.z + Math.sin(a) * (d + off));
        uv.push(k / N * isl.r * 0.4, v);
      }
    }
    for (let k = 0; k < N; k++) {
      const i0 = base + k * 2;
      idx.push(i0, i0 + 1, i0 + 2, i0 + 1, i0 + 3, i0 + 2);
    }
    base += (N + 1) * 2;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const w = waveUniforms();
  const uniforms = {
    uTime: { value: 0 },
    uSeaScale: { value: 1 },
    uWaveA: { value: chunk4(w.a) },
    uWaveB: { value: chunk2(w.b) },
    uIslands: { value: chunk4(islandUniform()) },
    uFoam: { value: new THREE.Color('#ffffff') },
    uFogColor: { value: new THREE.Color() },
    uFogDensity: { value: 0.002 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      ${WAVE_GLSL}
      varying vec2 vUv;
      varying float vDist;
      void main() {
        vUv = uv;
        vec3 p = position;
        p += gerstner(p.xz) * vec3(0.0, 1.0, 0.0);
        p.y += 0.12;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uFoam;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec2 vUv;
      varying float vDist;
      void main() {
        float wave = fract(vUv.y * 1.6 - uTime * 0.22 + sin(vUv.x * 0.9) * 0.15);
        float band = step(0.55, wave) * (1.0 - vUv.y);
        float edge = step(vUv.y, 0.22 + 0.06 * sin(vUv.x * 2.3 + uTime * 1.3));
        float a = max(band * 0.7, edge * 0.9);
        if (a < 0.05) discard;
        float fog = 1.0 - exp(-uFogDensity * uFogDensity * vDist * vDist);
        gl_FragColor = vec4(mix(uFoam, uFogColor, fog), a * (1.0 - fog));
      }`,
  });
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  return { mesh, uniforms };
}

export function chunk4(a: number[]): THREE.Vector4[] {
  const out: THREE.Vector4[] = [];
  for (let k = 0; k < a.length; k += 4) out.push(new THREE.Vector4(a[k], a[k + 1], a[k + 2], a[k + 3]));
  return out;
}
export function chunk2(a: number[]): THREE.Vector2[] {
  const out: THREE.Vector2[] = [];
  for (let k = 0; k < a.length; k += 2) out.push(new THREE.Vector2(a[k], a[k + 1]));
  return out;
}

function nearestIndex(x: number, z: number): number {
  let best = 0, bd = Infinity;
  ISLANDS.forEach((i, k) => { const d = Math.hypot(x - i.x, z - i.z) - i.r; if (d < bd) { bd = d; best = k; } });
  return best;
}

const GRASS_TINTS = ['#6fae4e', '#82bc56', '#5a9a44', '#94c45e', '#6aa64a'].map((h) => new THREE.Color(h));
const FERN_TINTS = ['#3f8a3e', '#4f9a44', '#36773a'].map((h) => new THREE.Color(h));
const BUSH_TINTS = ['#4a8a3c', '#3d7a3a', '#5a9a46', '#6a9a3e'].map((h) => new THREE.Color(h));
const ROCK_TINTS = ['#8a7f70', '#7a7266', '#9a9080', '#857a6c'].map((h) => new THREE.Color(h));
const FLOWERS = ['flowerW', 'flowerY', 'flowerP', 'flowerR', 'flowerB'];

/** Scatter plants and clutter over one island, by height band and slope. */
function scatterFlora(isl: Island, put: (key: string, m: THREE.Matrix4, c?: THREE.Color) => void) {
  const rand = rng(isl.seed * 977);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const v = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];
  const haven = isl.kind === 'haven';
  const village = (x: number, z: number) => isl.kind === 'outpost' && Math.hypot(x - VILLAGE.x, z - VILLAGE.z) < 24;
  const place = (key: string, x: number, y: number, z: number, s: number, c?: THREE.Color, sy = s) => {
    if (key.startsWith('palm') || key.startsWith('tree')) addCircle(x, z, 0.45 * s, y - 1, y + 9 * s);
    else if (key === 'rock' || key === 'mossRock') addCircle(x, z, 1.35 * s, y - 1, y + 0.4 + 1.2 * s);
    q.setFromAxisAngle(up, rand() * Math.PI * 2);
    m4.compose(v.set(x, y, z), q, sc.set(s, sy, s));
    put(key, m4, c);
  };
  const sample = (spread: number) => {
    const ang = rand() * Math.PI * 2;
    const rad = Math.sqrt(rand()) * isl.r * spread;
    const x = isl.x + Math.cos(ang) * rad, z = isl.z + Math.sin(ang) * rad;
    const h = terrainHeight(x, z);
    const slope = Math.abs(terrainHeight(x + 1.5, z) - h) + Math.abs(terrainHeight(x, z + 1.5) - h);
    return { x, z, h, slope };
  };
  // Tidehaven sprawls past its nominal radius: the hill to the north, the headland, the spit.
  const reach = haven ? 1.25 : 1;
  const area = isl.r * isl.r * reach * reach;
  const rocky = isl.kind === 'rocky';
  const grassy = (h: number) => h > 1.7 && (isl.kind === 'ruins' || haven || h < isl.h * 0.82);

  // Big things: trees, palms, bushes, rocks.
  const big = Math.floor(area * (haven ? 0.06 : 0.035));
  for (let t = 0; t < big; t++) {
    const { x, z, h, slope } = sample(1.05 * reach);
    if (h < 1.4 || slope > 1.6 || village(x, z)) continue;
    const roll = rand();
    const s = 0.8 + rand() * 0.5;
    const y = h - 0.2;
    if (haven) {
      // Trees on the hill and behind the houses, palms down by the sand, rocks on the
      // headlands; nothing on the paving, against a wall or in a doorway.
      const g = havenSurface(x, z);
      if (g.clear < 3.2 || (g.town > 0.6 && rand() < 0.45)) continue;
      if (g.rock > 0.5 && roll < 0.45) place(rand() < 0.55 ? 'mossRock' : 'rock', x, y, z, s * (0.7 + g.rock * 0.5), pick(ROCK_TINTS));
      else if (roll < 0.4) {
        if (h < 2.7 && g.rock < 0.6) place(rand() < 0.5 ? 'palm' : 'palm2', x, y, z, s);
        else if (h > 2.4) place(rand() < 0.5 ? 'tree' : 'tree2', x, y, z, s * (h > 5 ? 1.15 : 1.0));
      } else if (roll < 0.66) place(pick(['bush', 'bush2', 'bush', 'berry']), x, y, z, s * 0.85, pick(BUSH_TINTS));
      else if (roll < 0.72) place(rand() < 0.6 ? 'mossRock' : 'rock', x, y, z, s * 0.7, pick(ROCK_TINTS));
      continue;
    }
    if (rocky) {
      if (roll < 0.25) place(rand() < 0.5 ? 'mossRock' : 'rock', x, y, z, s, pick(ROCK_TINTS));
      else if (roll < 0.35) place('bush', x, y, z, s * 0.8, pick(BUSH_TINTS));
      continue;
    }
    const treeIsle = isl.kind === 'outpost' || isl.kind === 'ruins' || isl.kind === 'shrine';
    const palmZone = h < isl.h * 0.55 || !treeIsle;
    if (roll < (isl.kind === 'ruins' ? 0.14 : 0.32) && h < isl.h * 0.85) {
      if (palmZone && rand() < (treeIsle ? 0.4 : 0.85)) place(rand() < 0.5 ? 'palm' : 'palm2', x, y, z, s);
      else place(rand() < 0.5 ? 'tree' : 'tree2', x, y, z, s * 1.05);
    } else if (roll < 0.5) place(pick(['bush', 'bush2', 'bush', 'berry']), x, y, z, s * 0.85, pick(BUSH_TINTS));
    else if (roll < 0.58) place(rand() < 0.6 ? 'mossRock' : 'rock', x, y, z, s * 0.8, pick(ROCK_TINTS));
  }

  // Ground cover: grass everywhere it is green, ferns in clumps, flowers in patches.
  const cover = Math.floor(area * (rocky ? 0.12 : 0.55));
  for (let t = 0; t < cover; t++) {
    const { x, z, h, slope } = sample(reach);
    if (slope > 2.2 || village(x, z) && rand() < 0.7) continue;
    if (haven && havenSurface(x, z).clear < 0.7) continue;
    if (!grassy(h) && !(rocky && h > 1.5 && slope < 1.2)) continue;
    const n = fbm(x * 0.05, z * 0.05, isl.seed + 3, 2);
    const y = h - 0.05;
    const roll = rand();
    if (roll < 0.1 && n > 0.45) place(pick(FLOWERS.slice(0, isl.kind === 'ruins' ? 2 : 5)), x, y, z, 1.4 + rand() * 0.8);
    else if (roll < 0.13 && n < 0.45) place('fern', x, y, z, 0.8 + rand() * 0.6, pick(FERN_TINTS));
    else {
      const tint = pick(GRASS_TINTS).clone();
      if (isl.kind === 'ruins') tint.lerp(new THREE.Color('#b4c470'), 0.4);
      place('grass', x, y, z, 1.0 + rand() * 0.9, tint, 0.8 + rand() * 0.9);
    }
  }

  // Beach: pebbles, shells, starfish and the odd log.
  const beach = Math.floor(area * 0.04);
  for (let t = 0; t < beach; t++) {
    const { x, z, h, slope } = sample(1.25 * (haven ? 1.1 : 1));
    if (h < 0.15 || h > 1.6 || slope > 1.2) continue;
    if (haven && havenSurface(x, z).clear < 1.5) continue;
    const roll = rand();
    if (roll < 0.4) place('pebbles', x, h, z, 0.8 + rand() * 0.8, pick(ROCK_TINTS));
    else if (roll < 0.75 && !rocky) place('shell', x, h, z, 0.9 + rand() * 0.5);
    else if (roll < 0.88 && !rocky) place('starfish', x, h, z, 0.9 + rand() * 0.5);
    else if (roll < 0.94) place('driftwood', x, h, z, 0.7 + rand() * 0.6);
    else place('rock', x, h - 0.4, z, 0.5 + rand() * 0.4, pick(ROCK_TINTS));
  }
}

/** Colliders along a mesh's local curve (ring tubes, fallen towers), where it meets the ground. */
function solidAlongCurve(mesh: THREE.Mesh, at: (k: number) => THREE.Vector3, r: number, steps: number) {
  mesh.updateMatrixWorld(true);
  for (let s = 0; s <= steps; s++) {
    const p = at(s / steps).applyMatrix4(mesh.matrixWorld);
    const g = terrainHeight(p.x, p.z);
    if (p.y - r < g + 2.5) addCircle(p.x, p.z, r, p.y - r, p.y + r);
  }
}
