import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm, rng } from './noise';
import { calmZones, WAVE_GLSL, waveUniforms, islandUniform, sea } from './waves';
import type { Look } from './daycycle';
import { toonMaterial } from '../render/materials';

export type IslandKind = 'outpost' | 'palms' | 'rocky' | 'ruins' | 'atoll' | 'shrine';

export interface Island {
  name: string;
  x: number;
  z: number;
  r: number;
  h: number;
  kind: IslandKind;
  seed: number;
}

/** The starting waters of the Shallows. Deterministic so every client builds the same sea. */
export const ISLANDS: Island[] = [
  { name: 'Dawnwatch', x: 0, z: -170, r: 72, h: 14, kind: 'outpost', seed: 11 },
  { name: 'Palm Key', x: 270, z: -390, r: 46, h: 9, kind: 'palms', seed: 23 },
  { name: 'Gull Rock', x: -290, z: -310, r: 42, h: 30, kind: 'rocky', seed: 37 },
  { name: 'Shard of Aurelon', x: 140, z: -780, r: 84, h: 24, kind: 'ruins', seed: 41 },
  { name: 'Twin Sisters', x: -530, z: -660, r: 56, h: 18, kind: 'palms', seed: 53 },
  { name: 'Little Sister', x: -430, z: -760, r: 34, h: 12, kind: 'palms', seed: 59 },
  { name: 'Lantern Cay', x: 540, z: -110, r: 40, h: 10, kind: 'shrine', seed: 67 },
  { name: 'Old Spire', x: -140, z: -1180, r: 62, h: 34, kind: 'rocky', seed: 71 },
  { name: 'Driftwood Atoll', x: 680, z: -920, r: 96, h: 5, kind: 'atoll', seed: 83 },
  { name: 'Far Palms', x: -920, z: -260, r: 70, h: 20, kind: 'palms', seed: 97 },
  { name: 'Saltglass Isle', x: 980, z: -480, r: 50, h: 16, kind: 'palms', seed: 101 },
];

for (const i of ISLANDS) calmZones.push({ x: i.x, z: i.z, r: i.r });

const SEABED = -30;

function islandHeight(i: Island, x: number, z: number): number {
  const dx = x - i.x, dz = z - i.z;
  const d = Math.hypot(dx, dz);
  if (d > i.r * 1.7) return SEABED;
  const warp = 0.72 + 0.56 * fbm(dx * 0.018 + i.seed, dz * 0.018 - i.seed, i.seed, 3);
  const dn = d / (i.r * warp);
  const detail = fbm(dx * 0.06, dz * 0.06, i.seed + 5, 3) - 0.5;

  if (i.kind === 'atoll') {
    const lagoon = dn < 0.72 ? -2.6 + detail * 1.2 : SEABED;
    const ring = Math.max(0, 1 - Math.abs(dn - 0.8) / 0.2);
    const r = -6 + (i.h + 6) * Math.pow(ring, 0.8) + detail * 2 * ring;
    const outer = dn < 1.25 ? -10 + 10 * (1.25 - dn) : SEABED;
    return Math.max(lagoon, r, outer, SEABED);
  }

  const s = Math.max(0, 1 - dn);
  let shape: number;
  if (i.kind === 'rocky') shape = Math.pow(s, 0.55);
  else shape = s * s * (3 - 2 * s);
  let h = -12 + (i.h + 12) * shape + detail * i.h * 0.45 * s;
  // A soft beach shelf around sea level.
  if (h > -1.5 && h < 2.2 && i.kind !== 'rocky') h = -1.5 + (h + 1.5) * 0.55;
  if (i.kind === 'rocky') {
    // Sea stacks and a spire.
    const stack = Math.max(0, 1 - Math.hypot(dx - i.r * 0.35, dz + i.r * 0.2) / (i.r * 0.18));
    h = Math.max(h, -12 + (i.h * 1.6) * Math.pow(stack, 0.4));
  }
  // Fade to the seabed at the edge of the island's footprint.
  const edge = Math.max(0, Math.min(1, (dn - 1.1) / 0.5));
  return h * (1 - edge) + Math.max(SEABED, -14) * edge;
}

/** Terrain height at world (x, z): the tallest island there, or the seabed. */
export function terrainHeight(x: number, z: number): number {
  let h = SEABED;
  for (const i of ISLANDS) {
    const dx = x - i.x, dz = z - i.z;
    if (dx * dx + dz * dz > i.r * i.r * 3) continue;
    h = Math.max(h, islandHeight(i, x, z));
  }
  return h;
}

export function nearestIsland(x: number, z: number): { island: Island; dist: number } {
  let best = ISLANDS[0];
  let bd = Infinity;
  for (const i of ISLANDS) {
    const d = Math.hypot(x - i.x, z - i.z) - i.r;
    if (d < bd) { bd = d; best = i; }
  }
  return { island: best, dist: bd };
}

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
};

function terrainColor(i: Island, h: number, slope: number, x: number, z: number): THREE.Color {
  const n = fbm(x * 0.08, z * 0.08, i.seed + 9, 2);
  if (h < -3) return PAL.deepSand.clone().lerp(PAL.wetSand, Math.max(0, (h + 10) / 7));
  if (h < 0.3) return PAL.wetSand.clone().lerp(PAL.sand, (h + 3) / 3.3);
  if (h < 1.6 && i.kind !== 'rocky') return PAL.sand;
  if (i.kind === 'rocky' || slope > 0.62) return (n > 0.5 ? PAL.rock2 : PAL.rock).clone().lerp(PAL.cliff, slope > 0.8 ? 0.5 : 0);
  if (h > i.h * 0.82 && i.kind !== 'ruins') return PAL.rock2;
  const g = i.kind === 'ruins' ? PAL.ruinGrass : n > 0.55 ? PAL.grass2 : n < 0.35 ? PAL.darkGrass : PAL.grass;
  return g.clone();
}

function buildTerrain(i: Island): THREE.BufferGeometry {
  const ext = i.r * 1.55;
  const step = Math.max(2.2, i.r / 28);
  const n = Math.ceil((ext * 2) / step);
  const pos: number[] = [];
  const col: number[] = [];
  const hAt = (gx: number, gz: number) => islandHeight(i, i.x - ext + gx * step, i.z - ext + gz * step);
  const heights: number[][] = [];
  for (let gx = 0; gx <= n; gx++) {
    heights[gx] = [];
    for (let gz = 0; gz <= n; gz++) heights[gx][gz] = hAt(gx, gz);
  }
  const v = (gx: number, gz: number) => [i.x - ext + gx * step, heights[gx][gz], i.z - ext + gz * step];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  const tri = (p: number[], q: number[], r: number[]) => {
    if (p[1] < -9 && q[1] < -9 && r[1] < -9) return;
    a.fromArray(p); b.fromArray(q); c.fromArray(r);
    nrm.subVectors(c, b).cross(a.clone().sub(b)).normalize();
    const h = (p[1] + q[1] + r[1]) / 3;
    const slope = 1 - Math.abs(nrm.y);
    const color = terrainColor(i, h, slope, (p[0] + q[0] + r[0]) / 3, (p[2] + q[2] + r[2]) / 3);
    pos.push(...p, ...q, ...r);
    for (let k = 0; k < 3; k++) col.push(color.r, color.g, color.b);
  };
  for (let gx = 0; gx < n; gx++) {
    for (let gz = 0; gz < n; gz++) {
      const p00 = v(gx, gz), p10 = v(gx + 1, gz), p01 = v(gx, gz + 1), p11 = v(gx + 1, gz + 1);
      if ((gx + gz) % 2 === 0) { tri(p00, p01, p11); tri(p00, p11, p10); }
      else { tri(p00, p01, p10); tri(p10, p01, p11); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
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

function palmGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  let x = 0, y = 0;
  const segs = 5;
  for (let s = 0; s < segs; s++) {
    const seg = new THREE.CylinderGeometry(0.32 - s * 0.035, 0.38 - s * 0.035, 1.6, 5, 1);
    const lean = s * 0.09;
    seg.rotateZ(-lean);
    seg.translate(x + Math.sin(lean) * 0.8, y + 0.8, 0);
    parts.push(colorize(seg, s % 2 ? '#8a6a44' : '#7a5c3a'));
    x += Math.sin(lean) * 1.6;
    y += Math.cos(lean) * 1.55;
  }
  for (let f = 0; f < 7; f++) {
    const frond = new THREE.ConeGeometry(0.75, 4.2, 3, 1);
    frond.scale(1, 1, 0.18);
    frond.translate(0, 2.1, 0);
    frond.rotateZ(Math.PI / 2 + 0.55 + (f % 2) * 0.25);
    frond.rotateY((f / 7) * Math.PI * 2);
    frond.translate(x, y, 0);
    parts.push(colorize(frond, f % 2 ? '#3f8a3a' : '#4fa043'));
  }
  const coco = new THREE.IcosahedronGeometry(0.35, 0);
  coco.translate(x + 0.3, y - 0.3, 0.2);
  parts.push(colorize(coco, '#5a3e22'));
  return mergeGeometries(parts)!;
}

function bushGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1.2, 0);
  g.scale(1.2, 0.8, 1.1);
  g.translate(0, 0.5, 0);
  return colorize(g, '#467f3a');
}

function rockGeometry(): THREE.BufferGeometry {
  const g = new THREE.DodecahedronGeometry(1.4, 0);
  g.scale(1.3, 0.8, 1);
  g.translate(0, 0.3, 0);
  return colorize(g, '#857a6c');
}

/** Toon-lit material for emissive glow objects (lanterns, crystals). */
function glowMaterial(hex: string) {
  return new THREE.MeshBasicMaterial({ color: hex, fog: true });
}

export interface IslandsHandle {
  group: THREE.Group;
  update(time: number, dt: number, look: Look, sunDir: THREE.Vector3): void;
  lanternLights: THREE.PointLight[];
}

export function buildIslands(): IslandsHandle {
  const group = new THREE.Group();
  group.name = 'islands';
  const mat = toonMaterial({ vertexColors: true });
  const propMat = toonMaterial({ vertexColors: true });

  const palms: THREE.Matrix4[] = [];
  const bushes: THREE.Matrix4[] = [];
  const rocks: THREE.Matrix4[] = [];
  const glows: { mesh: THREE.Mesh; base: number; mat: THREE.MeshBasicMaterial }[] = [];
  const spinners: { obj: THREE.Object3D; speed: number; bob?: number; baseY?: number }[] = [];
  const beams: Beam[] = [];
  const lanternLights: THREE.PointLight[] = [];

  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);

  for (const isl of ISLANDS) {
    const terrain = new THREE.Mesh(buildTerrain(isl), mat);
    terrain.name = isl.name;
    group.add(terrain);

    const rand = rng(isl.seed * 977);
    const tries = Math.floor(isl.r * isl.r * 0.035);
    for (let t = 0; t < tries; t++) {
      const ang = rand() * Math.PI * 2;
      const rad = Math.sqrt(rand()) * isl.r * 1.05;
      const x = isl.x + Math.cos(ang) * rad;
      const z = isl.z + Math.sin(ang) * rad;
      const h = terrainHeight(x, z);
      const slope = Math.abs(terrainHeight(x + 1.5, z) - h) + Math.abs(terrainHeight(x, z + 1.5) - h);
      if (h < 1.4 || slope > 1.6) continue;
      if (isl.kind === 'outpost' && Math.hypot(x - isl.x, z - (isl.z + 30)) < 26) continue; // keep the village clear
      const roll = rand();
      const s = 0.8 + rand() * 0.5;
      q.setFromAxisAngle(up, rand() * Math.PI * 2);
      m4.compose(new THREE.Vector3(x, h - 0.2, z), q, new THREE.Vector3(s, s, s));
      if (isl.kind === 'rocky') {
        if (roll < 0.25) rocks.push(m4.clone());
        else if (roll < 0.35) bushes.push(m4.clone());
      } else if (roll < (isl.kind === 'ruins' ? 0.1 : 0.32) && h < isl.h * 0.85) palms.push(m4.clone());
      else if (roll < 0.5) bushes.push(m4.clone());
      else if (roll < 0.58) rocks.push(m4.clone());
    }

    if (isl.kind === 'outpost') buildOutpost(isl, group, propMat, glows, beams, lanternLights);
    if (isl.kind === 'ruins') buildRuins(isl, group, propMat, glows, spinners);
    if (isl.kind === 'shrine') buildShrine(isl, group, propMat, glows);
  }

  const addInstances = (geo: THREE.BufferGeometry, list: THREE.Matrix4[]) => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(geo, propMat, list.length);
    list.forEach((m, k) => im.setMatrixAt(k, m));
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    group.add(im);
  };
  addInstances(palmGeometry(), palms);
  addInstances(bushGeometry(), bushes);
  addInstances(rockGeometry(), rocks);

  const foam = buildShoreFoam();
  group.add(foam.mesh);

  return {
    group,
    lanternLights,
    update(time, _dt, look, sunDir) {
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
  const vx = isl.x, vz = isl.z + 30;
  const huts = [
    [-14, 0, 0.3, '#b65a3c'], [0, -8, -0.2, '#3c6ab6'], [13, 2, 0.5, '#d8a23a'], [-4, 12, 0.1, '#5a9a6a'],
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
    addLantern(group, glows, x + Math.cos(ry) * 2.5, y + 3, z + 3.2, 0.35);
  }
  // Dock reaching south into the sea.
  const dockX = vx + 2;
  for (let k = 0; k < 14; k++) {
    const z = vz + 18 + k * 3;
    addBox(group, mat, 4, 0.35, 3.1, dockX, 1.6, z, k % 2 ? '#8a6a48' : '#7a5c3c');
    if (k % 3 === 0) {
      addBox(group, mat, 0.5, 8, 0.5, dockX - 2, -2.2, z, '#5a4430');
      addBox(group, mat, 0.5, 8, 0.5, dockX + 2, -2.2, z, '#5a4430');
    }
  }
  addLantern(group, glows, dockX - 2, 3.6, vz + 18 + 13 * 3, 0.45);
  addBox(group, mat, 0.3, 2.2, 0.3, dockX - 2, 2.4, vz + 18 + 13 * 3, '#5a4430');

  // Lighthouse on the island's crown, its beam sweeping the night.
  const lx = isl.x - 18, lz = isl.z - 10;
  const ly = terrainHeight(lx, lz);
  const tower = new THREE.Group();
  tower.position.set(lx, ly - 1, lz);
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
  }
  // A fallen tower lying sideways.
  const tower = new THREE.Mesh(colorize(new THREE.CylinderGeometry(4, 4.6, 34, 8), stone), mat);
  tower.position.set(cx - 34, cy + 2, cz - 22);
  tower.rotation.set(0.15, 0.6, Math.PI / 2 - 0.25);
  group.add(tower);
  const dome = new THREE.Mesh(colorize(new THREE.SphereGeometry(5, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), gold), mat);
  dome.position.set(cx - 50, cy + 6, cz - 30);
  dome.rotation.z = Math.PI / 2 + 0.3;
  group.add(dome);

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
    addLantern(group, glows, x, y + 4.4, z, 0.55);
  }
  const y = terrainHeight(cx, cz);
  addBox(group, mat, 5, 1, 5, cx, y + 0.3, cz, '#b8aa94');
  addBox(group, mat, 3, 1, 3, cx, y + 1.3, cz, '#c8baa4');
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
