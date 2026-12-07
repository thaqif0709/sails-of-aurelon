/**
 * Vesperwick, the Drowned Beacon: a trench boss that hunts by lantern-light.
 * A long armoured gulper with three bone-caged lanterns on stalks, porthole lights down its
 * flanks and two ember crops hidden behind gill shutters (the co-op weak point).
 * Faces -Z, +Y up, origin at the body's centre.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { paint } from '../creatures';
import { toonMaterial } from '../../render/materials';
import type { MonsterInfo, MonsterModule, MonsterPose, MonsterRig } from './types';

const info: MonsterInfo = {
  id: 'vesperwick',
  name: 'Vesperwick',
  title: 'the Drowned Beacon',
  blurb: 'Old hands say the lights in the trench are the stern lanterns of lost galleons. They are not. Three caged lanterns sway on stalks above a jaw wide enough to swallow a longboat, and whoever they settle on is the one it means to eat.',
  habitat: 'The floors of the Saltglass Deep and the Spire Deep, coiled among sunken galleons',
  depth: [45, 55],
  length: 18,
  hp: 48,
  party: 4,
  attacks: [
    {
      name: 'Lantern Glare',
      tell: 'All three lanterns swing onto one diver and turn from gold to red, with a rising bell-like hum',
      effect: 'That diver is Marked for 10 s: Vesperwick turns to face and follow only them, and every other attack is aimed at them.',
    },
    {
      name: 'Tidal Gulp',
      tell: 'It rears back and shudders, the gill shutters fan open, the flank lights race from tail to head and everything burns ember-red for a full second',
      effect: 'A 12 m straight lunge and snap at the Marked diver (4 damage and dragged along); anyone within 3 m of the mouth is sucked in for 2. Dodge sideways at the last beat.',
    },
    {
      name: 'Stern Lash',
      tell: 'The tail lantern flares white and the tail coils to one side for a second',
      effect: 'A sweeping tail slam across everything behind and beside the hindquarters: 2 damage and a 6 m knock-back. Punishes divers who camp on the flanks.',
    },
    {
      name: 'Snuff and Flare',
      tell: 'Every light on its body goes black and it groans for 2 s',
      effect: 'A blinding burst from all lanterns: divers with a clear line to a lantern are dazzled for 3 s (white screen, no aiming). Break line of sight behind a wreck or its own body.',
    },
  ],
  weakPoint:
    'The hide only takes 1 damage a hit. Behind the gill shutters on each side of the neck sits an ember crop that takes double damage, and the shutters only open while it winds up Tidal Gulp and for 2 s after the snap. The Marked diver must stay in front as bait and dodge late, while the others wait on the flanks and harpoon the crops. Three crop hits in one opening stagger it and snuff a lantern; with all three lanterns out it cannot Mark anyone and thrashes blind for 10 s with the shutters stuck open.',
  loot: [
    { id: 'drowned_lantern', name: 'Drowned Lantern', value: 420, blurb: 'A bone cage with a light that will not go out, even in a sack. Harbour masters pay well and ask no questions.' },
    { id: 'ember_crop', name: 'Ember Crop', value: 260, blurb: 'A warm, amber gland the size of a keg. Chandlers render it into lamp oil that burns under water.' },
    { id: 'saltglass_fang', name: 'Saltglass Fang', value: 150, blurb: 'A needle tooth as long as a cutlass and clear as bottle glass.' },
  ],
};

// ───────────────────────── palette ─────────────────────────
const C = (hex: string) => new THREE.Color(hex);
const BACK = C('#241c4a'), FLANK = C('#4a3f96'), BELLY = C('#9fb6c9'), STRIPE = C('#6a4fb0');
const BONE = C('#e9e2c8'), BONE_DARK = C('#a89a86'), FIN = C('#8a3f9a'), FIN_TIP = C('#e77fb6');
const GLASS = C('#cfeef2'), GUM = C('#5a1838');
const GLOW_COLD = C('#63f5e6'), GLOW_HOT = C('#ff5a1c');
const LURE_COLD = C('#ffe58a'), LURE_HOT = C('#ff2e14');
const CROP_COLD = C('#b8651c'), CROP_HOT = C('#ffc13a');

// extra colours for the detail pass
const WHITE = C('#ffffff'), INK = C('#151030'), LATERAL = C('#2c2562'), TEAL_SCALE = C('#3f6fa8'), BELLY_PALE = C('#cfdde4');
const LIP = C('#8a2a58'), TONGUE = C('#b8506e'), SCAR = C('#dba6bc'), WEB = C('#5e2c72');
const IRON = C('#3b4049'), RUST = C('#8c4a2a'), WOOD = C('#6b4a2c'), ROPE = C('#b59b6a');
const CANVAS = C('#d8ccaa'), CANVAS_STAIN = C('#a2977a'), CANVAS_RED = C('#a8483c');
const BRASS = C('#b98d3c'), VERDIGRIS = C('#4f9a88'), BARNACLE = C('#c9c4b0'), BARNACLE_DARK = C('#6f6a5e');
const EYE_DARK = C('#0b0a1c'), EYE_SHEEN = C('#34346a'), FISH = C('#d4e8ee'), FISH_BACK = C('#5d7f93');

// ───────────────────────── proportions ─────────────────────────
const SEG_LEN = [1.75, 1.75, 1.65, 1.55, 1.45, 1.35, 1.25, 1.15, 1.05];
/** Half-height of the body at each joint (one more than segments). */
const SEG_R = [2.05, 2.3, 2.2, 1.95, 1.65, 1.35, 1.05, 0.8, 0.58, 0.36];
const SIDE = 0.78; // bodies are a little taller than wide
const CHAIN_Z = -4.2; // where the head meets the body
const STALK_SEGS = 5;
const HEAD_W = 1.22; // the head is broader than the body, like a gulper's
const SLATS = 5;

const smooth = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
const hash = (x: number, y: number, z: number) => { const h = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453; return h - Math.floor(h); };
const TMP = new THREE.Color();
type ColorFn = (x: number, y: number, z: number) => THREE.Color;

function cone(r: number, h: number, sides: number): THREE.BufferGeometry { return new THREE.ConeGeometry(r, h, sides, 1); }

/** Like paint(), but one flat colour per triangle (sampled at its centre): crisp scales and mottling. */
function facet(g: THREE.BufferGeometry, fn: ColorFn): THREE.BufferGeometry {
  const geo = paint(g, WHITE);
  const pos = geo.getAttribute('position');
  const col = geo.getAttribute('color') as THREE.BufferAttribute;
  for (let i = 0; i + 2 < pos.count; i += 3) {
    const c = fn((pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3, (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3, (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3);
    for (let j = 0; j < 3; j++) col.setXYZ(i + j, c.r, c.g, c.b);
  }
  return geo;
}

function tris(pts: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return g;
}

function box(w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const b = new THREE.BoxGeometry(w, h, d);
  b.translate(x, y, z);
  return b;
}

/** A fan of fin rays from the origin with a frayed web between them. */
function fan(dirs: THREE.Vector3[], lens: number[], rayR: number): { rays: THREE.BufferGeometry; web: THREE.BufferGeometry } {
  const up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion();
  const rays: THREE.BufferGeometry[] = [];
  const web: number[] = [];
  let maxL = 0;
  for (let k = 0; k < dirs.length; k++) {
    const d = dirs[k].normalize(), l = lens[k];
    maxL = Math.max(maxL, l);
    const ray = cone(rayR, l, 4);
    ray.translate(0, l / 2, 0);
    ray.applyQuaternion(q.setFromUnitVectors(up, d));
    rays.push(ray);
    if (k < dirs.length - 1) {
      const e = dirs[k + 1].clone().normalize(), m = lens[k + 1];
      const f = 0.62 + hash(k, l, m) * 0.2; // how far the web has frayed back between rays
      const ax = d.x * l * 0.9, ay = d.y * l * 0.9, az = d.z * l * 0.9, bx = e.x * m * 0.9, by = e.y * m * 0.9, bz = e.z * m * 0.9;
      const mx = (ax + bx) / 2 * f, my = (ay + by) / 2 * f, mz = (az + bz) / 2 * f;
      web.push(0, 0, 0, ax, ay, az, mx, my, mz, 0, 0, 0, mx, my, mz, bx, by, bz);
    }
  }
  const tint: ColorFn = (x, y, z) => (Math.hypot(x, y, z) > maxL * 0.55 ? FIN_TIP : FIN);
  return {
    rays: paint(mergeGeometries(rays), tint),
    web: paint(tris(web), (x, y, z) => TMP.copy(WEB).lerp(FIN_TIP, Math.min(1, Math.hypot(x, y, z) / maxL) * 0.8)),
  };
}

function build(): MonsterRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.rotation.order = 'YXZ';
  root.add(body);

  // eight materials in all
  const skin = toonMaterial({ vertexColors: true });
  const cloth = toonMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const glowMat = new THREE.MeshBasicMaterial({ color: GLOW_COLD });
  const lureMat = new THREE.MeshBasicMaterial({ color: LURE_COLD });
  const cropMat = new THREE.MeshBasicMaterial({ color: CROP_HOT });
  const shellMat = new THREE.MeshBasicMaterial({ color: CROP_COLD, transparent: true, opacity: 0.55, depthWrite: false });
  const haloMat = new THREE.MeshBasicMaterial({ color: LURE_COLD, transparent: true, opacity: 0.2, depthWrite: false });
  const glassMat = new THREE.MeshBasicMaterial({ color: '#bfeee6', transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide });

  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

  /** Scaled hide: dark back, banded and mottled flank, a dark lateral line, pale belly. `z0` keeps the bands continuous. */
  const hide = (r: number, z0: number): ColorFn => (x, y, z) => {
    const yn = y / r, h = hash(Math.round(x * 3), Math.round(y * 3), Math.round((z + z0) * 3));
    if (yn > 0.5) return TMP.copy(BACK).lerp(STRIPE, h * 0.22);
    if (yn < -0.55) return TMP.copy(BELLY).lerp(BELLY_PALE, h * 0.7);
    if (yn < -0.02 && yn > -0.3) return TMP.copy(LATERAL).lerp(FLANK, h * 0.3);
    TMP.copy(Math.sin((z + z0) * 1.9) > 0.25 && yn > 0.1 ? STRIPE : FLANK);
    if (h > 0.8) TMP.lerp(TEAL_SCALE, 0.55); else if (h < 0.16) TMP.lerp(BACK, 0.5);
    return TMP;
  };
  const metal: ColorFn = (x, y, z) => TMP.copy(IRON).lerp(RUST, hash(Math.round(x * 5), Math.round(y * 5), Math.round(z * 5)) > 0.55 ? 0.8 : 0.05);
  const brass: ColorFn = (x, y, z) => TMP.copy(BRASS).lerp(VERDIGRIS, hash(Math.round(x * 9), Math.round(y * 9), Math.round(z * 9)) > 0.5 ? 0.85 : 0.1);

  /** A barnacle whose mouth points along +X (flip with side). */
  const barnacle = (out: number, s: number, x: number, y: number, z: number, vertical = false): THREE.BufferGeometry => {
    const b = new THREE.CylinderGeometry(s * 0.45, s, s * 0.9, 5, 1);
    if (!vertical) b.rotateZ(-out * Math.PI / 2); else if (out < 0) b.rotateZ(Math.PI);
    b.translate(x, y, z);
    const lim = s * 0.3;
    return facet(b, vertical ? (_x, yy) => ((yy - y) * out > lim ? BARNACLE_DARK : BARNACLE) : (xx) => ((xx - x) * out > lim ? BARNACLE_DARK : BARNACLE));
  };

  // ── body chain ──
  const segs: THREE.Group[] = [];
  const lights: THREE.Mesh[] = [];
  let parent: THREE.Object3D = body;
  let z0 = 0;
  for (let i = 0; i < SEG_LEN.length; i++) {
    const g = new THREE.Group();
    g.position.z = i === 0 ? CHAIN_Z : SEG_LEN[i - 1];
    parent.add(g);
    parent = g;
    segs.push(g);
    const L = SEG_LEN[i], r0 = SEG_R[i], r1 = SEG_R[i + 1], rm = (r0 + r1) / 2;
    const parts: THREE.BufferGeometry[] = [];
    const webs: number[] = [];
    const tube = new THREE.CylinderGeometry(r1, r0, L + 0.5, 10, 3);
    tube.rotateY(Math.PI / 10);
    tube.rotateX(Math.PI / 2);
    tube.scale(SIDE, 1, 1);
    tube.translate(0, 0, L / 2);
    parts.push(facet(tube, hide(rm, z0)));
    // a skin fold where each segment meets the next
    const fold = new THREE.CylinderGeometry(r0 * 1.05, r0 * 1.07, 0.3, 10, 1, true);
    fold.rotateY(Math.PI / 10);
    fold.rotateX(Math.PI / 2);
    fold.scale(SIDE, 1, 1);
    fold.translate(0, 0, 0.02);
    parts.push(facet(fold, (_x, y) => (y < -r0 * 0.55 ? BELLY : y > r0 * 0.5 ? INK : LATERAL)));
    // a ridged, notched bone plate over the spine
    const plate = new THREE.BoxGeometry(rm * 0.9, rm * 0.3, L * 0.72);
    plate.rotateX(-0.12);
    plate.translate(0, rm * 0.93, L * 0.5);
    parts.push(paint(plate, (_x, y) => (y > rm * 1.0 ? BONE_DARK : BACK)));
    for (const side of [-1, 1]) {
      const ridge = box(rm * 0.14, rm * 0.2, L * 0.6, side * rm * 0.3, rm * 1.1, L * 0.52);
      parts.push(paint(ridge, BONE));
      const notch = box(rm * 0.22, rm * 0.24, L * 0.16, side * rm * 0.47, rm * 0.98, L * 0.84);
      parts.push(paint(notch, BONE));
      // bone scutes along the upper flank
      for (const k of [0.5]) {
        const rr = r0 + (r1 - r0) * k;
        const sc = new THREE.OctahedronGeometry(0.12 + rr * 0.07, 0);
        sc.scale(0.5, 0.8, 1.5);
        sc.translate(side * rr * SIDE * 0.84, rr * 0.52, L * k);
        parts.push(paint(sc, BONE_DARK));
      }
    }
    // the sail: a main spine, a lesser one, and web down to the next segment
    const spineH = rm * (i < 2 ? 1.5 : 1.25) + 0.3;
    const spine = cone(0.3 + rm * 0.09, spineH, 4);
    spine.scale(0.3, 1, 1.2);
    spine.translate(0, spineH / 2, 0);
    spine.rotateX(0.75);
    spine.translate(0, rm * 0.95, L * 0.35);
    parts.push(paint(spine, (_x, y) => (y > rm * 0.95 + spineH * 0.42 ? FIN_TIP : FIN)));
    const by = rm * 0.95, bz = L * 0.35, ty = by + spineH * Math.cos(0.75), tz = bz + spineH * Math.sin(0.75);
    const h2 = spineH * 0.55;
    const minor = cone(0.12, h2, 3);
    minor.translate(0, h2 / 2, 0);
    minor.rotateX(1.0);
    minor.translate(0, r1 * 0.95, L * 0.92);
    parts.push(paint(minor, FIN_TIP));
    const my = r1 * 0.95 + h2 * Math.cos(1.0) * 0.9, mz = L * 0.92 + h2 * Math.sin(1.0) * 0.9;
    const fy = by + (ty - by) * 0.9, fz = bz + (tz - bz) * 0.9;
    // frayed: the web sags between the two spines
    const sy = (fy + my) / 2 - spineH * 0.22, sz = (fz + mz) / 2 - 0.1;
    webs.push(0, by - 0.1, bz, 0, fy, fz, 0, sy, sz, 0, by - 0.1, bz, 0, sy, sz, 0, r1 * 0.9, L * 0.92, 0, r1 * 0.9, L * 0.92, 0, sy, sz, 0, my, mz);
    if (i > 1) {
      const keel = cone(0.3 + rm * 0.1, rm * 0.8, 3);
      keel.scale(0.25, 1, 1.4);
      keel.rotateX(Math.PI - 0.6);
      keel.translate(0, -rm * 1.15, L * 0.6);
      parts.push(paint(keel, FIN));
    }
    // ── things the deep has left on it ──
    if (i === 1 || i === 3 || i === 5 || i === 6) {
      const side = i % 4 === 1 ? 1 : -1;
      for (let k = 0; k < 5; k++) {
        const zz = L * (0.25 + rnd() * 0.6), rr = r0 + (r1 - r0) * (zz / L);
        const yy = -rr * (0.45 + rnd() * 0.3);
        const xx = side * rr * SIDE * Math.sqrt(1 - (yy / rr) * (yy / rr)) * 0.96;
        parts.push(barnacle(side, 0.13 + rnd() * 0.14, xx, yy, zz));
      }
    }
    if (i === 2) {
      // three old claw scars on the port flank
      for (let k = 0; k < 3; k++) {
        const sc = new THREE.BoxGeometry(0.1, 1.25 - k * 0.15, 0.1);
        sc.rotateX(0.6);
        sc.translate(-rm * SIDE * 0.97, rm * 0.16, L * (0.3 + k * 0.2));
        parts.push(paint(sc, SCAR));
      }
      // and two harpoons from divers who did not come back
      for (const [hx, lean, hz] of [[0.55, 0.5, 0.3], [-0.5, -0.75, 0.75]]) {
        const shaft = new THREE.CylinderGeometry(0.045, 0.045, 1.9, 4, 1);
        shaft.translate(0, 0.8, 0);
        shaft.rotateX(0.5);
        shaft.rotateZ(-lean);
        shaft.translate(hx * rm, rm * 0.86, L * hz);
        parts.push(paint(shaft, (_x, y) => (y > rm * 0.86 + 1.1 ? IRON : WOOD)));
        const rope = new THREE.BoxGeometry(0.05, 0.05, 1.7);
        rope.rotateX(0.5);
        rope.translate(hx * rm + lean * 0.9, rm * 0.86 + 0.95, L * hz + 1.55);
        parts.push(paint(rope, ROPE));
      }
    }
    if (i === 3) {
      // an anchor chain wound once round the body
      const n = 14;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2;
        const link = k % 2 ? new THREE.BoxGeometry(0.42, 0.12, 0.24) : new THREE.BoxGeometry(0.42, 0.24, 0.12);
        link.rotateZ(a + Math.PI / 2);
        link.translate(Math.cos(a) * r0 * SIDE * 1.07, Math.sin(a) * r0 * 1.07, 0.55 + Math.sin(a * 2) * 0.08);
        parts.push(facet(link, metal));
      }
    }
    g.add(new THREE.Mesh(mergeGeometries(parts), skin));
    g.add(new THREE.Mesh(paint(tris(webs), (_x, y) => TMP.copy(WEB).lerp(FIN_TIP, Math.min(1, Math.max(0, (y - by) / spineH)) * 0.75)), cloth));

    // porthole lights: three a side with a bone rim, sunk into the flank when dark
    const ports: THREE.BufferGeometry[] = [];
    const pr = 0.13 + rm * 0.08;
    for (const side of [-1, 1]) for (const k of [0.2, 0.5, 0.8]) {
      if (i === 0 && k < 0.7) continue; // the gill shutters sit here
      const o = new THREE.OctahedronGeometry(k === 0.5 ? pr * 0.65 : pr, 0);
      o.scale(0.7, 1, 1);
      const rr = r0 + (r1 - r0) * k;
      o.translate(side * rr * SIDE * 0.92, -rr * 0.14, L * k);
      ports.push(paint(o, GLOW_COLD));
    }
    const lm = new THREE.Mesh(mergeGeometries(ports), glowMat);
    g.add(lm);
    lights.push(lm);
    z0 += L;
  }

  // the broken anchor swings from the chain
  const anchor = new THREE.Group();
  anchor.position.set(-SEG_R[3] * SIDE * 0.55, -SEG_R[3] * 0.95, 0.55);
  segs[3].add(anchor);
  {
    const parts: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 4; k++) parts.push(k % 2 ? box(0.12, 0.4, 0.24, 0, -0.2 - k * 0.32, 0) : box(0.24, 0.4, 0.12, 0, -0.2 - k * 0.32, 0));
    const ring = new THREE.TorusGeometry(0.2, 0.05, 4, 6);
    ring.translate(0, -1.55, 0);
    parts.push(ring);
    parts.push(box(0.18, 1.8, 0.18, 0, -2.6, 0)); // shank
    parts.push(box(1.1, 0.14, 0.14, 0, -1.95, 0)); // stock
    const arm = new THREE.BoxGeometry(0.16, 0.95, 0.2);
    arm.translate(0, 0.42, 0);
    arm.rotateX(0.95);
    arm.translate(0, -3.5, 0);
    parts.push(arm);
    const fluke = cone(0.28, 0.5, 4);
    fluke.scale(1, 1, 0.5);
    fluke.rotateX(0.95);
    fluke.translate(0, -2.92, 0.85);
    parts.push(fluke);
    const stub = new THREE.BoxGeometry(0.16, 0.4, 0.2); // the other arm snapped off
    stub.translate(0, 0.18, 0);
    stub.rotateX(-0.95);
    stub.translate(0, -3.5, 0);
    parts.push(stub);
    const geo = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
    anchor.add(new THREE.Mesh(facet(geo, metal), skin));
  }

  // a yard and a rag of sail snagged on the tallest spine
  const sail = new THREE.Group();
  sail.position.set(0, SEG_R[1] + 1.55, 1.5);
  sail.rotation.set(0.25, 0.2, 0.3);
  segs[1].add(sail);
  {
    const yard = new THREE.CylinderGeometry(0.09, 0.11, 3.4, 5, 1);
    yard.rotateX(Math.PI / 2);
    yard.translate(0, 0, 0.9);
    const lash = box(0.3, 0.3, 0.25, 0, 0, 0);
    sail.add(new THREE.Mesh(mergeGeometries([paint(yard, WOOD), paint(lash, ROPE)]), skin));
    const rag = new THREE.PlaneGeometry(2.7, 2.3, 5, 4);
    rag.rotateY(Math.PI / 2);
    rag.translate(0, -1.15, 1.1);
    const p = rag.getAttribute('position');
    for (let k = 0; k < p.count; k++) {
      const y = p.getY(k);
      if (y < -0.1) p.setX(k, (rnd() - 0.5) * 0.5 * -y);
      if (y < -2.2) p.setY(k, y + rnd() * 1.5); // torn hem
    }
    sail.add(new THREE.Mesh(facet(rag, (x, y, z) => {
      if (y < -0.75 && y > -1.2) return CANVAS_RED;
      return hash(Math.round(y * 2), Math.round(z * 2), 3) > 0.6 ? CANVAS_STAIN : CANVAS;
    }), cloth));
  }

  // ── gill shutters and ember crops on the shoulder ──
  const shoulder = segs[0];
  const crops: THREE.Mesh[] = [];
  const cores: THREE.Mesh[] = [];
  const shutters: THREE.Group[] = [];
  const shutterSide: number[] = [];
  const cropG = new THREE.IcosahedronGeometry(1, 1);
  cropG.scale(0.5, 1.15, 0.85);
  const coreG = new THREE.IcosahedronGeometry(0.55, 0);
  coreG.scale(0.6, 1.3, 0.9);
  const slatOf = (side: number) => {
    const parts: THREE.BufferGeometry[] = [];
    parts.push(paint(box(0.12, 2.5, 0.42, 0.02, 0, 0.2), (x) => (x * side > 0.02 ? BONE_DARK : LATERAL)));
    parts.push(paint(box(0.16, 2.6, 0.08, 0.03, 0, 0.4), BONE)); // a soft trailing lip
    for (const y of [-0.95, -0.3, 0.35, 1.0]) {
      const nub = new THREE.OctahedronGeometry(0.085, 0);
      nub.translate(side * 0.09, y, 0.16);
      parts.push(paint(nub, BONE));
    }
    return mergeGeometries(parts);
  };
  for (const side of [-1, 1]) {
    const crop = new THREE.Mesh(cropG, shellMat);
    crop.position.set(side * 1.42, 0.05, 0.75);
    crop.renderOrder = 2;
    shoulder.add(crop);
    crops.push(crop);
    const core = new THREE.Mesh(coreG, cropMat);
    core.position.copy(crop.position);
    shoulder.add(core);
    cores.push(core);
    const slat = slatOf(side);
    // a bone frame round the gill opening
    const frame = mergeGeometries([paint(box(0.22, 0.2, 1.75, side * 1.7, 1.38, 0.8), BONE_DARK), paint(box(0.22, 0.2, 1.75, side * 1.7, -1.28, 0.8), BONE_DARK)]);
    shoulder.add(new THREE.Mesh(frame, skin));
    for (let k = 0; k < SLATS; k++) {
      const s = new THREE.Group();
      s.position.set(side * (1.66 + k * 0.035), 0.05, 0.02 + k * 0.31);
      s.add(new THREE.Mesh(slat, skin));
      shoulder.add(s);
      shutters.push(s);
      shutterSide.push(side);
    }
  }

  // ── fins: rays with frayed web ──
  const fins: THREE.Group[] = [];
  const finSide: number[] = [];
  const addFin = (seg: number, len: number, y: number, z: number) => {
    const dirs: THREE.Vector3[] = [], lens: number[] = [];
    for (let k = 0; k < 6; k++) {
      const a = 0.15 + k * 0.3;
      dirs.push(new THREE.Vector3(Math.cos(a), -0.05 - k * 0.04, Math.sin(a)));
      lens.push(len * (1 - k * 0.13));
    }
    const f0 = fan(dirs, lens, 0.13);
    for (const side of [-1, 1]) {
      const f = new THREE.Group();
      f.position.set(side * SEG_R[seg] * SIDE * 0.85, y, z);
      const m = new THREE.Mesh(f0.rays, skin), w = new THREE.Mesh(f0.web, cloth);
      if (side < 0) { m.scale.x = -1; w.scale.x = -1; }
      f.add(m, w);
      segs[seg].add(f);
      fins.push(f);
      finSide.push(side);
    }
  };
  addFin(1, 3.6, -1.0, 0.5);
  addFin(4, 1.9, -0.8, 0.5);

  // ── tail: a frayed, forked fan and a caged stern light ──
  const last = segs[segs.length - 1];
  const tailEnd = SEG_LEN[SEG_LEN.length - 1];
  const tailFan = new THREE.Group();
  tailFan.position.z = tailEnd - 0.25;
  last.add(tailFan);
  {
    const dirs: THREE.Vector3[] = [], lens: number[] = [];
    for (let k = 0; k < 9; k++) {
      const a = -1.1 + k * 0.275;
      dirs.push(new THREE.Vector3(0, Math.sin(a), Math.cos(a)));
      lens.push(1.25 + 2.1 * Math.pow(Math.abs(a) / 1.1, 1.4));
    }
    const f0 = fan(dirs, lens, 0.1);
    tailFan.add(new THREE.Mesh(f0.rays, skin), new THREE.Mesh(f0.web, cloth));
  }
  const cageGeo = (r: number) => {
    const parts: THREE.BufferGeometry[] = [];
    const cap = cone(r * 0.6, r * 0.7, 5);
    cap.translate(0, r * 1.25, 0);
    parts.push(cap);
    const foot = cone(r * 0.45, r * 0.9, 5);
    foot.rotateX(Math.PI);
    foot.translate(0, -r * 1.3, 0);
    parts.push(foot);
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      const rib = new THREE.BoxGeometry(r * 0.14, r * 2.0, r * 0.14);
      rib.translate(Math.cos(a) * r * 0.86, 0, Math.sin(a) * r * 0.86);
      parts.push(rib);
    }
    return paint(mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p))), (_x, y) => (Math.abs(y) > r * 1.3 ? BONE_DARK : BONE));
  };
  const sternCage = cageGeo(0.5);
  sternCage.rotateX(Math.PI / 2);
  const sternHolder = new THREE.Mesh(sternCage, skin);
  sternHolder.position.set(0, 0, tailEnd + 0.75);
  last.add(sternHolder);
  const stern = new THREE.Mesh(new THREE.OctahedronGeometry(0.34, 0), glowMat);
  stern.position.copy(sternHolder.position);
  last.add(stern);

  // ── head ──
  const head = new THREE.Group();
  head.position.z = CHAIN_Z + 0.2;
  body.add(head);
  const headGlow: THREE.BufferGeometry[] = [];
  {
    const parts: THREE.BufferGeometry[] = [];
    const skull = new THREE.IcosahedronGeometry(1, 2);
    skull.scale(1.75, 1.45, 2.3);
    skull.translate(0, 0.75, -1.5);
    parts.push(facet(skull, (x, y, z) => {
      const h = hash(Math.round(x * 3), Math.round(y * 3), Math.round(z * 3));
      if (y > 1.25) return TMP.copy(BACK).lerp(STRIPE, h * 0.25);
      if (y < 0.1) return GUM;
      TMP.copy(FLANK);
      if (h > 0.78) TMP.lerp(TEAL_SCALE, 0.5); else if (h < 0.2) TMP.lerp(BACK, 0.45);
      return TMP;
    }));
    const snout = new THREE.ConeGeometry(1.5, 3.0, 8, 2);
    snout.rotateX(-Math.PI / 2);
    snout.scale(1.02, 0.5, 1);
    snout.translate(0, 0.72, -3.7);
    parts.push(facet(snout, (x, y, z) => (y > 0.85 ? TMP.copy(BACK).lerp(STRIPE, hash(Math.round(x * 3), 1, Math.round(z * 3)) * 0.3) : y < 0.5 ? GUM : FLANK)));
    // a bone nose-ridge running down the snout
    for (let k = 0; k < 4; k++) {
      const n = new THREE.OctahedronGeometry(0.22 - k * 0.03, 0);
      n.scale(1, 0.8, 1.8);
      n.translate(0, 1.38 - k * 0.2, -2.9 - k * 0.55);
      parts.push(paint(n, BONE_DARK));
    }
    for (const side of [-1, 1]) {
      const brow = new THREE.BoxGeometry(0.5, 0.3, 1.5);
      brow.rotateY(side * 0.25);
      brow.rotateZ(-side * 0.5);
      brow.translate(side * 1.3, 1.52, -2.5);
      parts.push(paint(brow, BONE_DARK));
      for (let k = 0; k < 3; k++) {
        const h = cone(0.24, 1.5 + k * 0.5, 4);
        h.translate(0, (1.5 + k * 0.5) / 2, 0);
        h.rotateX(1.15);
        h.rotateY(side * (0.5 - k * 0.12));
        h.translate(side * (1.45 - k * 0.3), 1.2 + k * 0.38, -0.9 + k * 0.15);
        parts.push(paint(h, (_x, _y, z) => (z > 0.2 ? BONE : BONE_DARK)));
      }
      // cheek spines behind the eye, and a nostril pit
      for (let k = 0; k < 4; k++) {
        const c = cone(0.13, 0.75 - k * 0.08, 3);
        c.rotateZ(-side * 1.2);
        c.rotateY(-side * 0.7);
        c.translate(side * (1.72 - k * 0.03), 0.95 - k * 0.3, -1.75 + k * 0.12);
        parts.push(paint(c, BONE));
      }
      parts.push(paint(box(0.16, 0.12, 0.3, side * 0.42, 1.05, -4.3), INK));
      // the eye: a bone socket ring, a big glossy ball and a glint
      const ex = side * 1.4, ey = 1.05, ez = -2.75;
      const ring = new THREE.CylinderGeometry(0.56, 0.64, 0.16, 8, 1);
      ring.rotateZ(Math.PI / 2);
      ring.translate(ex - side * 0.04, ey, ez);
      parts.push(paint(ring, BONE));
      const ball = new THREE.IcosahedronGeometry(0.47, 1);
      ball.scale(0.55, 1, 1);
      ball.translate(ex + side * 0.06, ey, ez);
      parts.push(facet(ball, (_x, y, z) => (y > ey + 0.14 && z < ez + 0.1 ? EYE_SHEEN : EYE_DARK)));
      parts.push(paint(box(0.08, 0.13, 0.13, ex + side * 0.3, ey + 0.2, ez - 0.17), WHITE));
      const pupil = new THREE.OctahedronGeometry(0.2, 0);
      pupil.scale(0.5, 1.5, 0.45);
      pupil.translate(ex + side * 0.24, ey - 0.02, ez + 0.03);
      headGlow.push(paint(pupil, GLOW_COLD));
      // upper lip folds
      for (let k = 0; k < 6; k++) {
        const t = (k + 0.5) / 6;
        const lip = new THREE.BoxGeometry(0.26, 0.24 + (k % 2) * 0.06, 0.5);
        lip.rotateY(side * 0.41);
        lip.translate(side * (1.38 * (1 - t * 0.82) + 0.13), 0.56, -2.25 - t * 2.6);
        parts.push(paint(lip, LIP));
      }
      // upper needle teeth, clear as saltglass; some snapped, with a row of small ones behind
      for (let k = 0; k < 8; k++) {
        const t = k / 7;
        const broken = (side > 0 && k === 2) || (side < 0 && k === 5);
        const len = broken ? 0.45 : 1.25 - t * 0.5 + (k % 2) * 0.3;
        const tooth: THREE.BufferGeometry = broken ? new THREE.CylinderGeometry(0.13, 0.07, len, 4, 1) : cone(0.13, len, 4);
        if (!broken) tooth.rotateX(Math.PI);
        tooth.rotateZ(side * (hash(k, side, 1) - 0.5) * 0.3);
        tooth.translate(side * (1.38 * (1 - t * 0.82) + 0.05), 0.52 - len / 2, -2.25 - t * 2.6);
        parts.push(paint(tooth, (_x, y) => (y < 0.0 ? GLASS : BONE)));
        if (k < 7) {
          const small = cone(0.07, 0.5, 3);
          small.rotateX(Math.PI);
          small.translate(side * (1.38 * (1 - (t + 0.07) * 0.82) - 0.14), 0.3, -2.25 - (t + 0.07) * 2.6);
          parts.push(paint(small, BONE));
        }
      }
    }
    const hg = mergeGeometries(parts);
    hg.scale(HEAD_W, 1, 1);
    head.add(new THREE.Mesh(hg, skin));
    const eg = mergeGeometries(headGlow);
    eg.scale(HEAD_W, 1, 1);
    head.add(new THREE.Mesh(eg, glowMat));
  }
  // the gullet glows like a furnace door when the mouth opens
  const gullet = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 0), cropMat);
  gullet.scale.set(1.0, 0.5, 1.0);
  gullet.position.set(0, 0.15, -1.3);
  head.add(gullet);

  const jaw = new THREE.Group();
  jaw.position.set(0, 0.05, -0.35);
  head.add(jaw);
  {
    const parts: THREE.BufferGeometry[] = [];
    const glow: THREE.BufferGeometry[] = [];
    const scoop = new THREE.IcosahedronGeometry(1, 1);
    scoop.scale(1.8, 0.8, 2.2);
    scoop.translate(0, -0.55, -1.6);
    parts.push(facet(scoop, (x, y, z) => (y > -0.25 ? GUM : y < -0.85 ? TMP.copy(BELLY).lerp(BELLY_PALE, hash(Math.round(x * 3), 2, Math.round(z * 3)) * 0.7) : FLANK)));
    const chin = new THREE.ConeGeometry(1.62, 3.6, 8, 2);
    chin.rotateX(-Math.PI / 2);
    chin.scale(1.04, 0.42, 1);
    chin.translate(0, -0.45, -4.1);
    parts.push(facet(chin, (x, y, z) => (y > -0.35 ? GUM : y < -0.6 ? TMP.copy(BELLY).lerp(BELLY_PALE, hash(Math.round(x * 3), 2, Math.round(z * 3)) * 0.7) : FLANK)));
    // tongue
    const tongue = new THREE.IcosahedronGeometry(1, 0);
    tongue.scale(0.75, 0.22, 1.7);
    tongue.translate(0, -0.12, -2.5);
    parts.push(facet(tongue, (x, _y, z) => (hash(Math.round(x * 4), 5, Math.round(z * 4)) > 0.6 ? LIP : TONGUE)));
    // throat pleats under the chin, like a gulper's pouch
    for (let k = 0; k < 4; k++) {
      const pl = new THREE.BoxGeometry(2.6 - k * 0.45, 0.14, 0.2);
      pl.translate(0, -1.3 + k * 0.1, -1.3 - k * 0.6);
      parts.push(paint(pl, BELLY_PALE));
    }
    for (const side of [-1, 1]) {
      for (let k = 0; k < 6; k++) {
        const t = (k + 0.5) / 6;
        const lip = new THREE.BoxGeometry(0.28, 0.26 + (k % 2) * 0.06, 0.62);
        lip.rotateY(side * 0.39);
        lip.translate(side * (1.5 * (1 - t * 0.86) + 0.15), -0.3, -2.2 - t * 3.3);
        parts.push(paint(lip, LIP));
      }
      for (let k = 0; k < 9; k++) {
        const t = k / 8;
        const broken = side < 0 && k === 3;
        const len = broken ? 0.5 : (k === 7 ? 2.1 : 1.35 - t * 0.3) + (k % 2) * 0.3;
        const tooth: THREE.BufferGeometry = broken ? new THREE.CylinderGeometry(0.08, 0.15, len, 4, 1) : cone(0.15, len, 4);
        tooth.rotateZ(side * 0.12 + (hash(k, side, 4) - 0.5) * 0.25);
        tooth.rotateX((hash(k, side, 9) - 0.5) * 0.25);
        tooth.translate(side * (1.5 * (1 - t * 0.86) + 0.06), -0.25 + len / 2, -2.2 - t * 3.3);
        parts.push(paint(tooth, (_x, y) => (y > 0.25 ? GLASS : BONE)));
        if (k < 8) {
          const small = cone(0.08, 0.55, 3);
          small.translate(side * (1.5 * (1 - (t + 0.06) * 0.86) - 0.16), 0.05, -2.2 - (t + 0.06) * 3.3);
          parts.push(paint(small, BONE));
        }
      }
      // chin barbels, each tipped with a tiny light
      for (let k = 0; k < 3; k++) {
        const len = 1.1 + k * 0.55;
        const barb = cone(0.09, len, 3);
        barb.rotateX(Math.PI - 0.3);
        const bx = side * (0.35 + k * 0.4), bz = -3.6 + k * 0.85;
        barb.translate(bx, -0.95 - len / 2, bz + len * 0.15);
        parts.push(paint(barb, FIN_TIP));
        const tip = new THREE.OctahedronGeometry(0.11, 0);
        tip.translate(bx, -0.95 - len * 0.98, bz + len * 0.3);
        glow.push(paint(tip, GLOW_COLD));
      }
      for (let k = 0; k < 3; k++) parts.push(barnacle(-1, 0.14 + k * 0.04, side * (0.9 - k * 0.2), -1.28, -1.9 - k * 0.3 * side, true));
    }
    const jg = mergeGeometries(parts);
    jg.scale(HEAD_W, 1, 1);
    jaw.add(new THREE.Mesh(jg, skin));
    const gg = mergeGeometries(glow);
    gg.scale(HEAD_W, 1, 1);
    jaw.add(new THREE.Mesh(gg, glowMat));
  }

  // ── three lantern stalks, each carrying a drowned ship's lantern ──
  interface Stalk { base: THREE.Group; joints: THREE.Group[]; tip: THREE.Group; lantern: THREE.Group; flame: THREE.Mesh; halo: THREE.Mesh; motes: THREE.Mesh; side: number; phase: number; r: number }
  interface Fish { mesh: THREE.Mesh; stalk: number; phase: number; radius: number; height: number; speed: number }
  const stalks: Stalk[] = [];
  const shoal: Fish[] = [];
  const fishGeo = (() => {
    const b = new THREE.OctahedronGeometry(1, 0);
    b.scale(0.07, 0.13, 0.3);
    const t = cone(0.12, 0.2, 3);
    t.scale(0.3, 1, 1);
    t.rotateX(-Math.PI / 2);
    t.translate(0, 0, 0.36);
    return mergeGeometries([paint(b, (_x, y) => (y > 0.02 ? FISH_BACK : FISH)), paint(t, FISH_BACK)]);
  })();
  /** A hexagonal ship's lantern hanging from the origin by its ring. `r` is the body radius. */
  const lanternGeo = (r: number) => {
    const parts: THREE.BufferGeometry[] = [];
    const H = r * 2.0, top = -r * 1.5, mid = top - H / 2, bottom = top - H;
    parts.push(box(r * 0.1, r * 0.3, r * 0.2, 0, -r * 0.15, 0), box(r * 0.2, r * 0.3, r * 0.1, 0, -r * 0.4, 0)); // two links
    const ring = new THREE.TorusGeometry(r * 0.26, r * 0.06, 4, 6);
    ring.translate(0, -r * 0.72, 0);
    parts.push(ring);
    const cap = cone(r * 1.02, r * 0.6, 6);
    cap.translate(0, top + r * 0.22, 0);
    parts.push(cap);
    const vent = new THREE.CylinderGeometry(r * 0.22, r * 0.3, r * 0.28, 6, 1);
    vent.translate(0, top + r * 0.55, 0);
    parts.push(vent);
    const roof = new THREE.CylinderGeometry(r * 1.0, r * 1.0, r * 0.14, 6, 1);
    roof.translate(0, top - r * 0.07, 0);
    parts.push(roof);
    const floor = new THREE.CylinderGeometry(r * 1.0, r * 0.8, r * 0.22, 6, 1);
    floor.translate(0, bottom, 0);
    parts.push(floor);
    const finial = cone(r * 0.3, r * 0.5, 4);
    finial.rotateX(Math.PI);
    finial.translate(0, bottom - r * 0.35, 0);
    parts.push(finial);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      parts.push(box(r * 0.13, H, r * 0.13, Math.sin(a) * r * 0.9, mid, Math.cos(a) * r * 0.9));
    }
    parts.push(box(r * 0.12, r * 0.5, r * 0.12, 0, bottom + r * 0.3, 0)); // the wick
    const frame = facet(mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p))), brass);
    const glass = new THREE.CylinderGeometry(r * 0.82, r * 0.82, H, 6, 1, true);
    glass.translate(0, mid, 0);
    return { frame, glass, mid };
  };
  const flameGeo = (r: number) => {
    const a = new THREE.OctahedronGeometry(1, 0);
    a.scale(r * 0.42, r * 0.8, r * 0.42);
    const b = cone(r * 0.2, r * 0.6, 4);
    b.translate(0, r * 0.75, 0);
    return mergeGeometries([a, b.toNonIndexed()]);
  };
  const addStalk = (side: number, segLen: number, r: number, x: number, y: number, z: number, fishN: number) => {
    const base = new THREE.Group();
    base.position.set(x, y, z);
    head.add(base);
    const joints: THREE.Group[] = [];
    // each length of stalk: a rod, a tendon cord beside it, a knuckle and a pair of frills
    const rodG = new THREE.CylinderGeometry(0.1, 0.15, segLen + 0.1, 5, 1, true);
    rodG.translate(0, segLen / 2, 0);
    const cord = new THREE.CylinderGeometry(0.035, 0.035, segLen, 3, 1, true);
    cord.translate(0, segLen / 2, 0.17);
    const knuckle = new THREE.OctahedronGeometry(0.21, 0);
    knuckle.translate(0, segLen, 0);
    const frillA = cone(0.1, 0.5, 3), frillB = cone(0.08, 0.4, 2);
    frillA.rotateZ(-1.1); frillA.translate(0.3, segLen * 0.55, 0);
    frillB.rotateZ(1.1); frillB.translate(-0.3, segLen * 0.55, 0);
    const rod = mergeGeometries([
      paint(rodG, (_x, yy) => (yy > segLen * 0.8 ? FIN_TIP : BACK)), paint(cord, SCAR), paint(knuckle, BONE_DARK), paint(frillA, FIN_TIP), paint(frillB, FIN_TIP),
    ]);
    let p: THREE.Object3D = base;
    for (let k = 0; k < STALK_SEGS; k++) {
      const j = new THREE.Group();
      j.position.y = k === 0 ? 0 : segLen;
      j.add(new THREE.Mesh(rod, skin));
      p.add(j);
      p = j;
      joints.push(j);
    }
    const tip = new THREE.Group();
    tip.position.y = segLen + 0.1;
    p.add(tip);
    const lantern = new THREE.Group();
    tip.add(lantern);
    const lg = lanternGeo(r);
    lantern.add(new THREE.Mesh(lg.frame, skin));
    const flame = new THREE.Mesh(flameGeo(r), lureMat);
    flame.position.y = lg.mid - r * 0.15;
    lantern.add(flame);
    const glass = new THREE.Mesh(lg.glass, glassMat);
    glass.renderOrder = 1;
    lantern.add(glass);
    const halo = new THREE.Mesh(new THREE.IcosahedronGeometry(r * 2.3, 1), haloMat);
    halo.position.y = lg.mid;
    halo.renderOrder = 2;
    lantern.add(halo);
    // motes drifting in the light
    const specks: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 9; k++) {
      const o = new THREE.OctahedronGeometry(0.035 + rnd() * 0.035, 0);
      const a = rnd() * Math.PI * 2, d = r * (1.5 + rnd() * 2.2);
      o.translate(Math.cos(a) * d, (rnd() - 0.5) * r * 4, Math.sin(a) * d);
      specks.push(o);
    }
    const motes = new THREE.Mesh(mergeGeometries(specks), lureMat);
    motes.position.y = lg.mid;
    lantern.add(motes);
    // little fish that cannot help themselves
    for (let k = 0; k < fishN; k++) {
      const mesh = new THREE.Mesh(fishGeo, skin);
      mesh.scale.setScalar(0.8 + rnd() * 0.7);
      lantern.add(mesh);
      shoal.push({ mesh, stalk: stalks.length, phase: rnd() * Math.PI * 2, radius: r * (1.9 + rnd() * 1.6), height: lg.mid + (rnd() - 0.5) * r * 2.4, speed: (0.7 + rnd() * 0.6) * (rnd() > 0.5 ? 1 : -1) });
    }
    stalks.push({ base, joints, tip, lantern, flame, halo, motes, side, phase: stalks.length * 2.1, r });
  };
  addStalk(0, 1.7, 0.5, 0, 2.05, -1.9, 6);
  addStalk(-1, 1.2, 0.36, -0.95, 1.85, -1.3, 4);
  addStalk(1, 1.2, 0.36, 0.95, 1.85, -1.3, 4);

  // ── animation state (smoothed towards per-pose targets) ──
  const s = { jaw: 0.12, pitch: 0, heat: 0, bright: 1, gill: 0, curl: 0.36, lean: -0.25, spread: 0, amp: 0.05, roll: 0, z: 0, y: 0, fin: 0.2, droop: 0, flash: 0, trail: 0, scare: 0 };
  let phase = 0;
  let lastPose: MonsterPose = 'idle';
  let first = true;
  const qRoot = new THREE.Quaternion(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
  const X_AXIS = new THREE.Vector3(1, 0, 0);

  function animate(dt: number, time: number, pose: MonsterPose, poseTime: number): void {
    if (pose !== lastPose) { lastPose = pose; if (pose === 'hurt') s.flash = 1; }
    // targets
    let jawT = 0.12 + Math.sin(time * 1.3) * 0.05, pitchT = Math.sin(time * 0.7) * 0.025, heatT = 0, brightT = 0.9 + Math.sin(time * 2.1) * 0.12;
    let gillT = 0.04 + Math.max(0, Math.sin(time * 1.3)) * 0.08, curlT = 0.36, leanT = -0.25, spreadT = 0, ampT = 0.05, speed = 1.3;
    let rollT = 0, zT = 0, yT = Math.sin(time * 0.9) * 0.18, finT = 0.2, droopT = 0, rate = 5, shudder = 0, chase = 0, sway = 1;
    let trailT = 0, scareT = 0;
    if (pose === 'move') {
      jawT = 0.06; pitchT = -0.04; ampT = 0.13; speed = 5; curlT = 0.2; leanT = 0.75; finT = -0.35; yT = 0; trailT = 0.75; scareT = 0.25;
    } else if (pose === 'tell') {
      const p = smooth(poseTime / 0.8);
      pitchT = 0.3 * p; yT = 0.9 * p; zT = 1.6 * p; jawT = 0.2 + 0.55 * p; heatT = p;
      brightT = 1.05 + (Math.sin(time * 34) > 0 ? 0.45 : 0) * p;
      gillT = p; curlT = 0.4; leanT = -0.05; spreadT = p; ampT = 0.03; speed = 2; finT = 0.75; shudder = p; chase = 1; sway = 0.3; rate = 7; scareT = 1;
    } else if (pose === 'attack') {
      const ph = poseTime % 1.8;
      const out = smooth(ph / 0.2) * (1 - smooth((ph - 1.05) / 0.7));
      zT = -4.2 * out; pitchT = -0.1 * out; yT = 0;
      jawT = ph < 0.22 ? 0.95 : ph < 1.15 ? 0.0 : 0.3;
      heatT = 1; brightT = ph > 0.22 && ph < 0.6 ? 1.7 : 1.25; gillT = ph < 1.3 ? 1 : 0.4;
      curlT = 0.5; leanT = -0.5; spreadT = 0.4; ampT = 0.1; speed = 9; finT = -0.5; sway = 0.3; rate = 16; trailT = 0.6 * out; scareT = 1;
    } else if (pose === 'hurt') {
      const e = Math.exp(-poseTime * 2.2);
      zT = 1.4; yT = 0.3; pitchT = 0.2 + 0.1 * e; jawT = 0.65; heatT = 0.5;
      brightT = Math.sin(time * 41) * Math.sin(time * 17) > 0 ? 0.25 : 1.1;
      gillT = 0.45; curlT = 0.62; leanT = 0.5; ampT = 0.07 + 0.1 * e; speed = 11; finT = 0.9; rollT = Math.sin(time * 24) * 0.12 * e + 0.08; rate = 10;
      trailT = -0.5 * e; scareT = 0.8;
    } else if (pose === 'dead') {
      const d = smooth(poseTime / 2.6);
      rollT = Math.PI * 0.93 * d; jawT = 0.75; heatT = 0; brightT = 0.14 * (1 - d) + (poseTime < 1.2 && Math.sin(time * 23) > 0.6 ? 0.5 : 0);
      gillT = 0.6; curlT = 0.3; leanT = 0.9; ampT = 0; speed = 0; finT = 0.9; yT = -0.5 * d; pitchT = -0.06 * d; droopT = 0.055 * d; sway = 0; rate = 3;
    }
    const k = 1 - Math.exp(-dt * rate);
    s.jaw += (jawT - s.jaw) * k; s.pitch += (pitchT - s.pitch) * k; s.heat += (heatT - s.heat) * k;
    s.bright += (brightT - s.bright) * Math.min(1, k * 3);
    s.gill += (gillT - s.gill) * k; s.curl += (curlT - s.curl) * k; s.lean += (leanT - s.lean) * k; s.spread += (spreadT - s.spread) * k;
    s.amp += (ampT - s.amp) * k; s.z += (zT - s.z) * k; s.y += (yT - s.y) * k; s.fin += (finT - s.fin) * k; s.droop += (droopT - s.droop) * k;
    s.trail += (trailT - s.trail) * k; s.scare += (scareT - s.scare) * k;
    s.roll += (rollT - s.roll) * (pose === 'dead' ? Math.min(1, dt * 6) : k);
    s.flash = Math.max(0, s.flash - dt * 2.8);
    phase += dt * speed;

    // whole body
    body.position.set(shudder * Math.sin(time * 57) * 0.09, s.y + shudder * Math.sin(time * 43) * 0.05, s.z);
    body.rotation.set(s.pitch, -s.amp * Math.sin(phase) * 0.6, s.roll);
    head.rotation.x = s.pitch * 0.35;
    head.rotation.y = s.amp * Math.sin(phase + 0.5) * 0.5;
    jaw.rotation.x = s.jaw;
    gullet.scale.set(1.2, 0.3 + s.jaw * 0.45, 1.0);

    // travelling wave down the chain; the front levels out when it rears
    for (let i = 0; i < segs.length; i++) {
      const g = segs[i];
      g.rotation.y = s.amp * Math.sin(phase - i * 0.75) * (0.55 + i * 0.16);
      g.rotation.x = (i > 0 && i < 5 ? -s.pitch * 0.3 : 0) + s.droop * (i > 0 ? 1 : 0) + s.amp * 0.25 * Math.sin(phase * 0.5 - i * 0.6);
      // porthole lights: sink into the flank when out; chase tail-to-head during the tell
      let on = 1;
      if (chase > 0) on = Math.sin(time * 13 + i * 0.9) > -0.25 ? 1 : 0;
      else if (pose === 'dead') on = s.bright > 0.1 ? 1 : 0;
      const lm = lights[i];
      const target = on > 0 ? 1.03 : 0.74;
      lm.scale.x += (target - lm.scale.x) * Math.min(1, dt * 22);
    }
    stern.scale.setScalar(0.85 + s.bright * 0.25 + s.heat * 0.5);
    stern.rotation.z = time * 1.5;
    tailFan.rotation.y = s.amp * Math.sin(phase - 7.2) * 1.6;

    // snagged things: the anchor hangs plumb and swings, the rag of sail flutters
    anchor.rotation.z = -s.roll + Math.sin(time * 1.1) * 0.12 * sway + s.amp * Math.sin(phase - 2.2) * 1.2;
    anchor.rotation.x = Math.sin(time * 0.8 + 1) * 0.1 * sway + s.trail * 0.5 - s.pitch * 0.6;
    sail.rotation.y = 0.2 + Math.sin(time * 2.3) * 0.12 * sway + s.amp * Math.sin(phase - 1) * 1.5;
    sail.rotation.x = 0.25 + s.trail * 0.25 + Math.sin(time * 1.7) * 0.05 * sway;

    // gill shutters fan open over the ember crops, whose cores beat
    for (let i = 0; i < shutters.length; i++) {
      shutters[i].rotation.y = shutterSide[i] * (0.05 + s.gill * (0.9 + (i % SLATS) * 0.07));
    }
    const cropS = 0.55 + s.gill * 0.65;
    const beat = Math.pow(Math.max(0, Math.sin(time * (3 + s.heat * 5))), 3);
    for (let i = 0; i < crops.length; i++) {
      crops[i].scale.setScalar(cropS + beat * 0.04 * s.gill);
      cores[i].scale.setScalar(cropS * (0.8 + beat * 0.3));
    }

    // fins scull; flare wide in the tell
    for (let i = 0; i < fins.length; i++) {
      const big = i < 2 ? 1 : 0.7;
      const flap = Math.sin(time * (pose === 'move' ? 3.2 : 1.5) - (i < 2 ? 0 : 1.2)) * 0.16 * sway;
      fins[i].rotation.z = finSide[i] * (s.fin * 0.6 * big + flap) - finSide[i] * 0.35;
      fins[i].rotation.y = finSide[i] * (s.fin < 0 ? s.fin * 1.2 : 0);
    }

    // lantern stalks; the lanterns hang plumb from their rings and trail when it moves
    root.getWorldQuaternion(qRoot).invert();
    qb.setFromAxisAngle(X_AXIS, -s.trail);
    const hang = first ? 1 : Math.min(1, dt * 7);
    for (let i = 0; i < stalks.length; i++) {
      const st = stalks[i];
      const w = Math.sin(time * 1.1 + st.phase) * 0.07 * sway;
      st.base.rotation.x = s.lean + w + (st.side === 0 ? 0 : 0.18);
      st.base.rotation.z = -st.side * (0.55 + s.spread * 0.35) + Math.sin(time * 0.8 + st.phase) * 0.06 * sway;
      for (let j = 0; j < st.joints.length; j++) {
        st.joints[j].rotation.x = -s.curl * (st.side === 0 ? 1 : 0.85) + Math.sin(time * 1.4 + st.phase - j * 0.6) * 0.06 * sway;
        st.joints[j].rotation.z = Math.sin(time * 0.9 + st.phase - j * 0.5) * 0.04 * sway + shudder * Math.sin(time * 50 + j) * 0.03;
      }
      if (first) st.tip.updateWorldMatrix(true, false);
      st.tip.getWorldQuaternion(qa).premultiply(qRoot).invert().multiply(qb);
      st.lantern.quaternion.slerp(qa, hang);
      st.lantern.rotation.z += shudder * Math.sin(time * 47 + i) * 0.05;
      const lit = 0.3 + Math.min(1, s.bright) * 0.7;
      const flick = 1 + Math.sin(time * 11 + st.phase) * 0.08 + Math.sin(time * 23 + i) * 0.05;
      st.flame.scale.set(lit * (1 + s.heat * 0.5), lit * flick * (1 + s.heat * 0.35), lit * (1 + s.heat * 0.5));
      st.flame.rotation.y = time * 0.8;
      st.halo.scale.setScalar((0.8 + s.heat * 0.3) * (0.4 + Math.min(1.5, s.bright) * 0.6));
      st.motes.rotation.y = time * 0.25 + st.phase;
      st.motes.position.y = -st.r * 2.5 + Math.sin(time * 0.6 + st.phase) * 0.15;
    }
    first = false;

    // the shoal circles each light, and scatters when the lanterns turn red
    for (let i = 0; i < shoal.length; i++) {
      const f = shoal[i];
      const a = f.phase + time * f.speed * (1 + s.scare * 1.5);
      const rad = f.radius * (1 + s.scare * 1.6);
      f.mesh.position.set(Math.cos(a) * rad, f.height + Math.sin(time * 1.3 + f.phase) * 0.25, Math.sin(a) * rad);
      // nose along the circle, away from the light when scared
      f.mesh.rotation.y = -a + (f.speed > 0 ? Math.PI : 0) + s.scare * (f.speed > 0 ? -0.8 : 0.8);
    }

    // colours
    const b = Math.max(0, s.bright);
    glowMat.color.copy(GLOW_COLD).lerp(GLOW_HOT, s.heat).multiplyScalar(Math.min(1.3, b));
    lureMat.color.copy(LURE_COLD).lerp(LURE_HOT, s.heat).multiplyScalar(Math.min(1.4, 0.15 + b));
    haloMat.color.copy(LURE_COLD).lerp(LURE_HOT, s.heat);
    haloMat.opacity = Math.min(0.3, (0.16 - s.heat * 0.04) * b);
    glassMat.color.copy(GLASS).lerp(LURE_HOT, s.heat * 0.6);
    const ember = Math.min(1, s.gill * 1.2 + s.jaw * 0.4);
    cropMat.color.copy(CROP_COLD).lerp(CROP_HOT, ember).multiplyScalar(Math.min(1.25, 0.2 + b + beat * 0.25));
    shellMat.color.copy(CROP_COLD).lerp(LURE_HOT, ember * 0.35).multiplyScalar(Math.min(1.1, 0.3 + b));
    skin.emissive.setRGB(s.flash * 0.9 + s.heat * 0.1, s.flash * 0.3, s.flash * 0.22 + s.heat * 0.02);
    cloth.emissive.copy(skin.emissive);
  }

  root.updateMatrixWorld(true);
  animate(0, 0, 'idle', 0);

  return { root, radius: 5, animate };
}

const vesperwick: MonsterModule = { info, build };
export default vesperwick;
