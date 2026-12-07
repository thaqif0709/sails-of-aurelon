import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ISLANDS, TRENCHES, terrainHeight, seabedHeight, type Island } from './islands';
import { fbm, rng } from './noise';
import { toonMaterial } from '../render/materials';
import { floraMaterial } from './flora';
import { addBoxSolid, addCircle } from './collide';
import { Ship } from '../entities/ship';
import type { Look } from './daycycle';

/**
 * Everything under the waves: the seabed around the camera, coral reefs and kelp on the
 * island shelves, clams with pearls, sunken wrecks with chests, light shafts and
 * drifting motes.
 */

export interface Interactable {
  pos: THREE.Vector3;
  reach: number;
  label: () => string;
  ready: () => boolean;
  use: () => void;
}

export interface WreckSite {
  name: string;
  pos: THREE.Vector3;
  depth: number;
  tier: number;
}

export interface LootEvents {
  pearl(): void;
  chest(site: WreckSite): void;
}

// ───────────────────────── geometry ─────────────────────────

function paint(g: THREE.BufferGeometry, color: THREE.Color | ((y: number, ny: number) => THREE.Color)): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  geo.deleteAttribute('uv');
  geo.computeVertexNormals();
  const pos = geo.getAttribute('position');
  const nrm = geo.getAttribute('normal');
  const arr = new Float32Array(pos.count * 3);
  for (let k = 0; k < pos.count; k++) {
    const c = typeof color === 'function' ? color(pos.getY(k), nrm.getY(k)) : color;
    arr[k * 3] = c.r; arr[k * 3 + 1] = c.g; arr[k * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}
const grey = (v: number) => new THREE.Color(v, v, v);

function branchCoral(seed: number): THREE.BufferGeometry {
  const r = rng(seed);
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 6; k++) {
    const h = 0.8 + r() * 1.2;
    const g = new THREE.CylinderGeometry(0.06, 0.14, h, 4, 1);
    const rz = (r() - 0.5) * 1.1, ry = r() * Math.PI * 2;
    g.translate(0, h / 2, 0);
    g.rotateZ(rz);
    g.rotateY(ry);
    parts.push(paint(g, (y) => grey(0.8 + Math.min(1, y / 1.6) * 0.35)));
    const tip = new THREE.OctahedronGeometry(0.12, 0);
    tip.translate(0, h, 0);
    tip.rotateZ(rz);
    tip.rotateY(ry);
    parts.push(paint(tip, grey(1.2)));
  }
  return mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!;
}

function brainCoral(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(0.9, 1);
  g.scale(1, 0.6, 1);
  g.translate(0, 0.3, 0);
  return paint(g, (_y, ny) => grey(ny > 0.6 ? 1.15 : 0.85));
}

function fanCoral(): THREE.BufferGeometry {
  const g = new THREE.CircleGeometry(1.1, 7, 0, Math.PI);
  g.translate(0, 0.15, 0);
  return paint(g, (y) => grey(0.8 + y * 0.3));
}

function tubeSponge(seed: number): THREE.BufferGeometry {
  const r = rng(seed);
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 4; k++) {
    const h = 0.6 + r() * 1.1;
    const g = new THREE.CylinderGeometry(0.22, 0.18, h, 6, 1, true);
    g.translate((r() - 0.5) * 0.7, h / 2, (r() - 0.5) * 0.7);
    parts.push(paint(g, grey(0.9 + r() * 0.2)));
  }
  return mergeGeometries(parts)!;
}

function kelpGeometry(seed: number): THREE.BufferGeometry {
  const r = rng(seed);
  const pts: number[] = [];
  const cols: number[] = [];
  const strands = 3;
  for (let s = 0; s < strands; s++) {
    const ox = (r() - 0.5) * 0.8, oz = (r() - 0.5) * 0.8;
    const h = 5 + r() * 5;
    const segs = 8;
    for (let k = 0; k < segs; k++) {
      const y0 = (k / segs) * h, y1 = ((k + 1) / segs) * h;
      const w0 = 0.18 + Math.sin((k / segs) * Math.PI) * 0.25, w1 = 0.18 + Math.sin(((k + 1) / segs) * Math.PI) * 0.25;
      const a = (k % 2) * 0.6;
      const dx0 = Math.cos(a) * w0, dz0 = Math.sin(a) * w0, dx1 = Math.cos(a) * w1, dz1 = Math.sin(a) * w1;
      pts.push(ox - dx0, y0, oz - dz0, ox + dx0, y0, oz + dz0, ox + dx1, y1, oz + dz1);
      pts.push(ox - dx0, y0, oz - dz0, ox + dx1, y1, oz + dz1, ox - dx1, y1, oz - dz1);
      for (let v = 0; v < 6; v++) { const c = 0.75 + (k / segs) * 0.45; cols.push(c, c, c * 0.8); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  const n = new Float32Array(pts.length);
  for (let k = 0; k < n.length; k += 3) { n[k] = 0; n[k + 1] = 1; n[k + 2] = 0; }
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
  return g;
}

function seaGrass(): THREE.BufferGeometry {
  const r = rng(12);
  const pts: number[] = [];
  for (let b = 0; b < 6; b++) {
    const a = r() * Math.PI * 2, rad = r() * 0.4;
    const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
    const h = 0.8 + r() * 0.9;
    pts.push(x - 0.07, 0, z, x + 0.07, 0, z, x + (r() - 0.5) * 0.3, h, z + (r() - 0.5) * 0.3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const cols = new Float32Array(pts.length);
  for (let k = 0; k < cols.length; k += 3) { const t = pts[k + 1] / 1.7; cols[k] = 0.7 + t * 0.4; cols[k + 1] = 0.7 + t * 0.4; cols[k + 2] = 0.7 + t * 0.3; }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const n = new Float32Array(pts.length);
  for (let k = 0; k < n.length; k += 3) n[k + 1] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
  return g;
}

const CORAL_TINTS = ['#ff7a8a', '#ff9a4a', '#c77dff', '#ffd25a', '#4fd6c8', '#ff5fa2', '#ffb39a'].map((h) => new THREE.Color(h));
const KELP_TINTS = ['#4e8a3a', '#6a8f32', '#3f7a48'].map((h) => new THREE.Color(h));

// ───────────────────────── the module ─────────────────────────

export class Underwater {
  readonly group = new THREE.Group();
  readonly interactables: Interactable[] = [];
  readonly wrecks: WreckSite[] = [];
  private seabed: THREE.Mesh;
  private seabedCenter = new THREE.Vector2(1e9, 1e9);
  private shafts: THREE.Mesh[] = [];
  private shaftMat: THREE.MeshBasicMaterial;
  private motes: THREE.Points;
  private clams: { top: THREE.Object3D; pearl: THREE.Mesh; open: number; respawn: number; phase: number }[] = [];
  private chests: { lid: THREE.Object3D; glow: THREE.Mesh; respawn: number; open: number }[] = [];
  readonly sharkHomes: THREE.Vector3[] = [];
  readonly reefSpots: THREE.Vector3[] = [];

  constructor(private events: LootEvents, looted: Record<string, number>) {
    this.group.name = 'underwater';
    // Seabed patch that follows the camera.
    const SIZE = 220, SEG = 55;
    const g = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG).toNonIndexed();
    g.rotateX(-Math.PI / 2);
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3), 3));
    this.seabed = new THREE.Mesh(g, toonMaterial({ vertexColors: true }));
    this.seabed.frustumCulled = false;
    this.seabed.receiveShadow = false;
    this.group.add(this.seabed);
    this.basePositions = (g.getAttribute('position').array as Float32Array).slice();

    this.buildReefs();
    this.buildWrecks(looted);

    // Light shafts: tall additive slabs leaning along the sun.
    this.shaftMat = new THREE.MeshBasicMaterial({ color: '#bff6ff', transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, vertexColors: true });
    const shaftGeo = new THREE.PlaneGeometry(3, 40, 1, 4);
    shaftGeo.translate(0, -20, 0);
    {
      const p = shaftGeo.getAttribute('position');
      const c = new Float32Array(p.count * 3);
      for (let k = 0; k < p.count; k++) { const f = Math.pow(1 + p.getY(k) / 40, 1.5); c[k * 3] = f; c[k * 3 + 1] = f; c[k * 3 + 2] = f; }
      shaftGeo.setAttribute('color', new THREE.BufferAttribute(c, 3));
    }
    const sr = rng(3);
    for (let k = 0; k < 16; k++) {
      const m = new THREE.Mesh(shaftGeo, this.shaftMat);
      m.userData = { ox: (sr() - 0.5) * 60, oz: (sr() - 0.5) * 60, w: 0.6 + sr() * 1.8, ph: sr() * 10 };
      m.scale.x = m.userData.w;
      m.frustumCulled = false;
      this.shafts.push(m);
      this.group.add(m);
    }

    // Drifting motes.
    const N = 700;
    const mp = new Float32Array(N * 3);
    for (let k = 0; k < N; k++) { mp[k * 3] = (sr() - 0.5) * 40; mp[k * 3 + 1] = (sr() - 0.5) * 24; mp[k * 3 + 2] = (sr() - 0.5) * 40; }
    const mg = new THREE.BufferGeometry();
    mg.setAttribute('position', new THREE.BufferAttribute(mp, 3));
    this.motes = new THREE.Points(mg, new THREE.PointsMaterial({ color: '#cfefff', size: 0.09, transparent: true, opacity: 0.6, depthWrite: false }));
    this.motes.frustumCulled = false;
    this.group.add(this.motes);
  }
  private basePositions: Float32Array;

  // ───────────── reefs ─────────────

  private buildReefs() {
    const lists: Record<string, { m: THREE.Matrix4; c: THREE.Color }[]> = {};
    const put = (k: string, m: THREE.Matrix4, c: THREE.Color) => (lists[k] ??= []).push({ m: m.clone(), c });
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const clamMat = toonMaterial({ color: '#b89a7a' });
    const clamInner = toonMaterial({ color: '#f4d8d0' });
    const pearlMat = new THREE.MeshBasicMaterial({ color: '#fff8ee' });

    for (const isl of ISLANDS) {
      const r = rng(isl.seed * 131);
      const tries = Math.floor(isl.r * isl.r * 0.06);
      let clams = 0;
      for (let t = 0; t < tries; t++) {
        const a = r() * Math.PI * 2;
        const rad = isl.r * (0.6 + r() * 1.15);
        const x = isl.x + Math.cos(a) * rad, z = isl.z + Math.sin(a) * rad;
        const h = terrainHeight(x, z);
        if (h > -1.8 || h < -16) continue;
        const n = fbm(x * 0.04, z * 0.04, isl.seed + 77, 2);
        const roll = r();
        const s = 0.7 + r() * 0.8;
        q.setFromAxisAngle(up, r() * Math.PI * 2);
        m4.compose(v.set(x, h - 0.1, z), q, sc.set(s, s, s));
        const tint = CORAL_TINTS[Math.floor(r() * CORAL_TINTS.length)];
        if (n > 0.52) {
          // Coral gardens.
          if (roll < 0.3) put('branch', m4, tint);
          else if (roll < 0.5) put('brain', m4, tint);
          else if (roll < 0.65) put('fan', m4, tint);
          else if (roll < 0.8) put('tube', m4, tint);
          else put('grass', m4, KELP_TINTS[Math.floor(r() * 3)]);
        } else if (n < 0.42 && h < -4) {
          // Kelp forests in the deeper, darker patches.
          m4.compose(v.set(x, h - 0.1, z), q, sc.set(s, Math.min(s, (-h - 1) / 8), s));
          put('kelp', m4, KELP_TINTS[Math.floor(r() * 3)]);
        } else if (roll < 0.5) put('grass', m4, KELP_TINTS[Math.floor(r() * 3)]);
        if (roll > 0.985 && clams < 9) {
          clams++;
          this.addClam(x, h, z, r() * Math.PI * 2, clamMat, clamInner, pearlMat);
        }
        if (roll > 0.97 && n > 0.5) this.reefSpots.push(new THREE.Vector3(x, h + 2, z));
      }
    }
    const kinds: Record<string, THREE.BufferGeometry> = {
      branch: branchCoral(1), brain: brainCoral(), fan: fanCoral(), tube: tubeSponge(4), kelp: kelpGeometry(7), grass: seaGrass(),
    };
    const mats: Record<string, THREE.Material> = {
      branch: floraMaterial({ sway: 0.02, fade: [60, 90] }),
      brain: floraMaterial({ sway: 0, fade: [70, 100] }),
      fan: floraMaterial({ sway: 0.08, fade: [60, 90], doubleSide: true }),
      tube: floraMaterial({ sway: 0.02, fade: [60, 90], doubleSide: true }),
      kelp: floraMaterial({ sway: 0.09, stiff: 1.3, fade: [80, 110], doubleSide: true }),
      grass: floraMaterial({ sway: 0.25, stiff: 1.4, fade: [45, 70], doubleSide: true }),
    };
    for (const [k, list] of Object.entries(lists)) {
      // Split per island so off-screen reefs are culled.
      const groups = new Map<Island, typeof list>();
      for (const it of list) {
        const e = it.m.elements;
        let best = ISLANDS[0], bd = Infinity;
        for (const i of ISLANDS) { const d = Math.hypot(e[12] - i.x, e[14] - i.z); if (d < bd) { bd = d; best = i; } }
        (groups.get(best) ?? groups.set(best, []).get(best)!).push(it);
      }
      for (const part of groups.values()) {
        const im = new THREE.InstancedMesh(kinds[k], mats[k], part.length);
        part.forEach((it, n) => { im.setMatrixAt(n, it.m); im.setColorAt(n, it.c); });
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
        im.computeBoundingSphere();
        this.group.add(im);
      }
    }
  }

  private addClam(x: number, y: number, z: number, rot: number, shell: THREE.Material, inner: THREE.Material, pearlMat: THREE.Material) {
    const root = new THREE.Group();
    root.position.set(x, y + 0.05, z);
    root.rotation.y = rot;
    const half = (top: boolean) => {
      const g = new THREE.SphereGeometry(0.55, 7, 3, 0, Math.PI * 2, 0, Math.PI / 2);
      g.scale(1, 0.45, 0.9);
      if (!top) g.rotateX(Math.PI);
      return new THREE.Mesh(g, shell);
    };
    const bottom = half(false);
    bottom.position.y = 0.25;
    root.add(bottom);
    const innerM = new THREE.Mesh(new THREE.CircleGeometry(0.48, 7), inner);
    innerM.rotation.x = -Math.PI / 2;
    innerM.position.y = 0.27;
    root.add(innerM);
    const hinge = new THREE.Group();
    hinge.position.set(0, 0.25, -0.48);
    const top = half(true);
    top.position.z = 0.48;
    hinge.add(top);
    root.add(hinge);
    const pearl = new THREE.Mesh(new THREE.IcosahedronGeometry(0.14, 1), pearlMat);
    pearl.position.y = 0.38;
    root.add(pearl);
    this.group.add(root);
    const clam = { top: hinge, pearl, open: 0, respawn: 0, phase: Math.random() * 10 };
    this.clams.push(clam);
    this.interactables.push({
      pos: new THREE.Vector3(x, y + 0.4, z),
      reach: 2.4,
      label: () => 'E  pry the pearl loose',
      ready: () => clam.respawn <= 0 && clam.open > 0.5,
      use: () => { clam.respawn = 300; this.events.pearl(); },
    });
  }

  // ───────────── wrecks ─────────────

  private buildWrecks(looted: Record<string, number>) {
    const find = (isl: Island, ang: number, target: number, from = 0.8): THREE.Vector3 => {
      for (let f = from; f < 3; f += 0.02) {
        const x = isl.x + Math.cos(ang) * isl.r * f, z = isl.z + Math.sin(ang) * isl.r * f;
        if (terrainHeight(x, z) <= target) return new THREE.Vector3(x, terrainHeight(x, z), z);
      }
      const x = isl.x + Math.cos(ang) * isl.r * 3, z = isl.z + Math.sin(ang) * isl.r * 3;
      return new THREE.Vector3(x, seabedHeight(x, z), z);
    };
    const byName = (n: string) => ISLANDS.find((i) => i.name === n)!;
    const defs: [string, Island, number, number, number][] = [
      ['The Gullwing', byName('Dawnwatch'), 0.15, -8.5, 1],
      ['The Lantern Barge', byName('Lantern Cay'), 2.2, -9, 1],
      ['The Merry Widow', byName('Twin Sisters'), 0.6, -22, 2],
      ['The Sorrowmere', byName('Shard of Aurelon'), 2.8, -22, 2],
      ['The Saltglass Galleon', byName('Saltglass Isle'), 3.6, -27, 3],
      ['The Drowned Crown', byName('Old Spire'), 1.4, -27, 3],
    ];
    const style = [{ hull: 3, sail: 2, trim: 1 }, { hull: 1, sail: 4, trim: 3 }, { hull: 4, sail: 1, trim: 0 }];
    const lidMat = toonMaterial({ color: '#7a4e2a' });
    const bodyMat = toonMaterial({ color: '#6a4224' });
    const bandMat = toonMaterial({ color: '#d9b25a' });
    defs.forEach(([name, isl, ang, target, tier], k) => {
      const trench = tier === 3 ? TRENCHES[k % TRENCHES.length] : null;
      const p = trench ? new THREE.Vector3(trench.x + 6, terrainHeight(trench.x + 6, trench.z), trench.z) : find(isl, ang, target, 0.8);
      const site: WreckSite = { name, pos: p, depth: -p.y, tier };
      this.wrecks.push(site);
      // The hull of a ship, heeled over and settled into the sand.
      const ship = new Ship(style[k % 3], false);
      const hull = ship.hull;
      hull.removeFromParent();
      const holder = new THREE.Group();
      const heading = ang + 1.2 + k;
      holder.position.set(p.x, p.y - 0.4, p.z);
      holder.rotation.set(0.08 * (k % 2 ? 1 : -1), heading, 0.55 * (k % 2 ? 1 : -1));
      holder.add(hull);
      hull.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        // Weathered: darker, greener.
        const mat = (m.material as THREE.MeshToonMaterial).clone();
        if (mat.color) mat.color.multiply(new THREE.Color(0.55, 0.68, 0.62));
        m.material = mat;
      });
      this.group.add(holder);
      addBoxSolid(p.x, p.z, 5, 16, heading, p.y - 2, p.y + 4);
      // Barnacled debris and a chest at the bow.
      const fx = -Math.sin(heading), fz = -Math.cos(heading);
      const rx = Math.cos(heading), rz = -Math.sin(heading);
      const cx = p.x + fx * 10 + rx * 3, cz = p.z + fz * 10 + rz * 3;
      const cy = terrainHeight(cx, cz);
      const chest = new THREE.Group();
      chest.position.set(cx, cy, cz);
      chest.rotation.set(0.1, heading + 0.4, -0.08);
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.8, 0.9), bodyMat);
      body.position.y = 0.4;
      const band = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.12, 0.95), bandMat);
      band.position.y = 0.55;
      const lidPivot = new THREE.Group();
      lidPivot.position.set(0, 0.8, -0.45);
      const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 1.4, 6, 1, false, 0, Math.PI), lidMat);
      lid.rotation.z = Math.PI / 2;
      lid.position.z = 0.45;
      lidPivot.add(lid);
      const glowMat = new THREE.MeshBasicMaterial({ color: '#ffd76a', transparent: true, opacity: 0.85 });
      const glow = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.1, 0.7), glowMat);
      glow.position.y = 0.78;
      chest.add(body, band, lidPivot, glow);
      this.group.add(chest);
      addCircle(cx, cz, 0.8, cy - 1, cy + 1);
      const since = (Date.now() - (looted[name] ?? 0)) / 1000;
      const state = { lid: lidPivot, glow, respawn: Math.max(0, 600 - since), open: 0 };
      this.chests.push(state);
      this.interactables.push({
        pos: new THREE.Vector3(cx, cy + 0.6, cz),
        reach: 2.6,
        label: () => `E  open the chest of ${name}`,
        ready: () => state.respawn <= 0,
        use: () => { state.respawn = 600; this.events.chest(site); },
      });
      this.sharkHomes.push(new THREE.Vector3(p.x, p.y + 5, p.z));
      // Scattered planks.
      const r = rng(k * 7 + 1);
      for (let d = 0; d < 6; d++) {
        const px = p.x + (r() - 0.5) * 22, pz = p.z + (r() - 0.5) * 22;
        const plank = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 2.5 + r() * 2), bodyMat);
        plank.position.set(px, terrainHeight(px, pz) + 0.06, pz);
        plank.rotation.set(0, r() * 3, (r() - 0.5) * 0.3);
        this.group.add(plank);
      }
    });
  }

  // ───────────── per frame ─────────────

  update(dt: number, time: number, cam: THREE.Vector3, underwater: boolean, look: Look, sunDir: THREE.Vector3) {
    // The world under the sea only matters when you can see it.
    const show = underwater || cam.y < 1.5;
    this.seabed.visible = show;
    for (const s of this.shafts) s.visible = underwater && sunDir.y > 0;
    this.motes.visible = underwater;

    // Rebuild the seabed patch when the camera moves far enough.
    if (show && (Math.abs(cam.x - this.seabedCenter.x) > 20 || Math.abs(cam.z - this.seabedCenter.y) > 20)) {
      const cx = Math.round(cam.x / 4) * 4, cz = Math.round(cam.z / 4) * 4;
      this.seabedCenter.set(cx, cz);
      const pos = this.seabed.geometry.getAttribute('position') as THREE.BufferAttribute;
      const col = this.seabed.geometry.getAttribute('color') as THREE.BufferAttribute;
      const base = this.basePositions;
      const sand = new THREE.Color('#c9b48a'), dark = new THREE.Color('#8a7a5e'), weed = new THREE.Color('#6f8a5a');
      const c = new THREE.Color();
      for (let k = 0; k < pos.count; k += 3) {
        let hy = 0;
        for (let j = 0; j < 3; j++) {
          const x = base[(k + j) * 3] + cx, z = base[(k + j) * 3 + 2] + cz;
          const y = seabedHeight(x, z) - 0.05;
          pos.setXYZ(k + j, x, y, z);
          hy += y;
        }
        const x = base[k * 3] + cx, z = base[k * 3 + 2] + cz;
        const n = fbm(x * 0.05, z * 0.05, 9, 2);
        c.copy(sand).lerp(dark, Math.max(0, Math.min(1, (-hy / 3 - 28) / 6)));
        if (n > 0.6) c.lerp(weed, 0.5);
        c.multiplyScalar(0.94 + ((k * 7919) % 13) / 100);
        for (let j = 0; j < 3; j++) col.setXYZ(k + j, c.r, c.g, c.b);
      }
      pos.needsUpdate = true;
      col.needsUpdate = true;
      this.seabed.geometry.computeVertexNormals();
    }

    if (underwater) {
      // Shafts fall from the surface toward the sun.
      const lean = Math.atan2(Math.hypot(sunDir.x, sunDir.z), Math.max(0.2, sunDir.y));
      for (const s of this.shafts) {
        const u = s.userData as { ox: number; oz: number; w: number; ph: number };
        s.position.set(cam.x + u.ox + Math.sin(time * 0.05 + u.ph) * 3, 0, cam.z + u.oz);
        // Face the camera around the vertical, lean toward the sun.
        s.rotation.order = 'YXZ';
        s.rotation.set(0, Math.atan2(cam.x - s.position.x, cam.z - s.position.z), lean * 0.5);
      }
      this.shaftMat.opacity = 0.06 * Math.max(0, Math.min(1, sunDir.y * 3)) * (0.8 + 0.2 * Math.sin(time * 0.7));
      this.shaftMat.color.copy(look.sun).lerp(new THREE.Color('#bff6ff'), 0.6);
      // Motes wrap around the camera.
      const mp = this.motes.geometry.getAttribute('position') as THREE.BufferAttribute;
      const a = mp.array as Float32Array;
      for (let k = 0; k < mp.count; k++) {
        a[k * 3] += Math.sin(time * 0.3 + k) * dt * 0.05;
        a[k * 3 + 1] += dt * 0.04;
      }
      mp.needsUpdate = true;
      this.motes.position.set(Math.floor(cam.x / 40) * 40, cam.y, Math.floor(cam.z / 40) * 40);
      const pm = this.motes.material as THREE.PointsMaterial;
      pm.color.copy(look.waterLit).lerp(new THREE.Color('#ffffff'), 0.6);
      // Wrap motes into the box around the camera.
      for (let k = 0; k < mp.count; k++) {
        const wx = a[k * 3] + this.motes.position.x;
        if (wx < cam.x - 20) a[k * 3] += 40; else if (wx > cam.x + 20) a[k * 3] -= 40;
        const wz = a[k * 3 + 2] + this.motes.position.z;
        if (wz < cam.z - 20) a[k * 3 + 2] += 40; else if (wz > cam.z + 20) a[k * 3 + 2] -= 40;
        if (a[k * 3 + 1] > 12) a[k * 3 + 1] -= 24;
      }
    }

    // Clams breathe open and shut; pearls come back with time.
    for (const c of this.clams) {
      c.respawn = Math.max(0, c.respawn - dt);
      const target = 0.5 + 0.5 * Math.sin(time * 0.35 + c.phase) > 0.35 ? 1 : 0;
      c.open += (target - c.open) * Math.min(1, dt * 1.5);
      c.top.rotation.x = -c.open * 0.75;
      c.pearl.visible = c.respawn <= 0;
    }
    for (const c of this.chests) {
      c.respawn = Math.max(0, c.respawn - dt);
      const target = c.respawn > 0 ? 1 : 0;
      c.open += (target - c.open) * Math.min(1, dt * 2);
      c.lid.rotation.x = -c.open * 1.9;
      c.glow.visible = c.respawn <= 0;
      (c.glow.material as THREE.MeshBasicMaterial).opacity = 0.6 + 0.3 * Math.sin(time * 3);
    }
  }
}
