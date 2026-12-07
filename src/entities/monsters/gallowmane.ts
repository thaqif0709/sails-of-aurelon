/**
 * Gallowmane, the Wake-Weaver: a long surface-hunting sea serpent with a coral hood of
 * three fans, a mane of sail spines and a glowing throat bellows (its weak point).
 * The body is a chain of segments driven by a travelling wave; the neck rears for its tell.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { paint } from '../creatures';
import { toonMaterial } from '../../render/materials';
import type { MonsterInfo, MonsterModule, MonsterPose, MonsterRig } from './types';

const info: MonsterInfo = {
  id: 'gallowmane',
  name: 'Gallowmane',
  title: 'the Wake-Weaver',
  blurb:
    'A serpent as long as a brig, teal-backed and cream-bellied, that threads the open channels between islands. ' +
    'It stitches loops of itself through the swell around a ship, then rears with its coral hood spread and its throat burning like a forge.',
  habitat: 'Open water between islands, hunting just under the surface around ships and swimmers',
  depth: [0, 14],
  length: 28,
  hp: 32,
  party: 3,
  attacks: [
    {
      name: 'Bellows Strike',
      tell: 'Its neck rears six metres out of the water, the three hood fans snap open and rattle, the throat bellows swells from dull amber to white-hot and its eyes turn red, with a rising kettle hiss for about a second.',
      effect: 'Lunges down at one sailor on deck or in the water: heavy bite and a knock-back. Sidestep at the end of the hiss, or break the strike by hitting the bellows.',
    },
    {
      name: 'Wake Noose',
      tell: 'Its flank lights flash red in a pulse that runs from tail to head while the back fins cut a tightening ring around the ship.',
      effect: 'Coils the hull: the ship stops dead and takes hull damage every few seconds until swimmers strike the pale belly of the coil enough to make it let go.',
    },
    {
      name: 'Fluke Scythe',
      tell: 'The coral tail fluke lifts clear of the water astern, dripping and held high for a beat, and the serpent\'s head sinks out of sight.',
      effect: 'Sweeps the deck from one side: anyone standing is thrown overboard and takes light damage. Duck behind the mast or jump.',
    },
    {
      name: 'Undertow Dive',
      tell: 'The hood folds flat, the mane lies back and the whole body arches once like a bridge before sliding under.',
      effect: 'Drags the nearest swimmer down several metres and surfaces under the ship with a jolt. A harpoon in the mane from a crewmate cuts the dive short.',
    },
  ],
  weakPoint:
    'Its scales turn harpoons everywhere except the throat bellows, which only inflates and glows while it rears for a Bellows Strike. ' +
    'Deck crew must harpoon the lit bellows during the rear: three hits before it strikes burst the hiss, and the serpent crashes limp across the water for a few seconds with its hood splayed. ' +
    'Only then are the soft gill slits under the hood open, and they are below the waterline, so the swimmers have to be in place to strike them for full damage. ' +
    'Deck and water must take turns: one opens it, the other hurts it.',
  loot: [
    { id: 'gallowmane_hood_fan', name: 'Gallowmane hood fan', value: 420, blurb: 'A coral fan taller than a sailor, still faintly warm. Shipwrights pay well to hang one over a figurehead.' },
    { id: 'bellows_ember', name: 'Bellows ember', value: 260, blurb: 'The amber gland from the serpent\'s throat. It glows when you breathe on it.' },
    { id: 'wakeweaver_scale', name: 'Wake-Weaver scale', value: 95, blurb: 'A teal plate the size of a buckler that a harpoon skates off.' },
    { id: 'serpent_barbel', name: 'Serpent barbel', value: 60, blurb: 'A whisker as long as an oar. Ropemakers swear by it.' },
  ],
};

const N = 24; // body segments
const L = 1.05; // metres per segment
const ANCHOR = 8; // the "shoulder": the neck rears in front of it, the body trails behind
const MANE = 7; // neck segments carrying a raisable mane spine
const BUBBLES = 18;

const C = {
  back: new THREE.Color('#1c5673'),
  back2: new THREE.Color('#236a86'),
  band: new THREE.Color('#123650'),
  flank: new THREE.Color('#2fa093'),
  flankHi: new THREE.Color('#63cdb2'),
  belly: new THREE.Color('#f3e4b6'),
  scute: new THREE.Color('#cfb786'),
  coral: new THREE.Color('#ff6a45'),
  magenta: new THREE.Color('#b82a6c'),
  gold: new THREE.Color('#ffd166'),
  mouth: new THREE.Color('#7a1830'),
  tongue: new THREE.Color('#e0566f'),
  bone: new THREE.Color('#e9dcc0'),
  scar: new THREE.Color('#f4b9a6'),
  barnacle: new THREE.Color('#b9b3a0'),
  wood: new THREE.Color('#6b4a2b'),
  iron: new THREE.Color('#8d9aa3'),
  remora: new THREE.Color('#56677a'),
};

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, v: number) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const hash = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
const tmp = new THREE.Color();

/** Body radius at joint i (0 = behind the head, N = tail tip). */
function radiusAt(i: number): number {
  const s = i / N;
  return (0.62 + 0.36 * Math.sin(clamp01(s / 0.72) * Math.PI)) * (1 - smooth(0.5, 1, s) * 0.8);
}

/** Neck pitch profile: u = 0 at the head, 1 at the shoulder; four evenly spaced knots. */
function profile(u: number, a0: number, a1: number, a2: number, a3: number): number {
  const v = clamp01(u) * 3;
  if (v < 1) return lerp(a0, a1, v);
  if (v < 2) return lerp(a1, a2, v - 1);
  return lerp(a2, a3, v - 2);
}

/** Raw triangles (9 numbers each) as a geometry. */
function tris(arr: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(arr), 3));
  return g;
}

const fanPoint = (a: number, r: number, flat: boolean): [number, number, number] =>
  (flat ? [Math.sin(a) * r, 0, Math.cos(a) * r] : [0, Math.sin(a) * r, Math.cos(a) * r]);

/** A spiny fan in a plane: spine tips alternate with membrane dips. `flat` puts it in XZ, else YZ. */
function fanGeometry(spines: number, spread: number, rLong: number, rShort: number, flat: boolean): THREE.BufferGeometry {
  const pts = spines * 2 - 1;
  const arr: number[] = [];
  const at = (j: number) => {
    const a = lerp(-spread, spread, j / (pts - 1));
    const edge = 1 - 0.25 * Math.abs(j / (pts - 1) - 0.5) * 2;
    return fanPoint(a, (j % 2 === 0 ? rLong : rShort) * edge, flat);
  };
  for (let j = 0; j < pts - 1; j++) arr.push(0, 0, 0, ...at(j), ...at(j + 1));
  return paint(tris(arr), (x, y, z) => {
    const r = Math.hypot(x, y, z) / rLong;
    if (r < 0.5) return tmp.copy(C.gold).lerp(C.coral, r * 2);
    return tmp.copy(C.coral).lerp(C.magenta, clamp01((r - 0.5) * 2.4));
  });
}

/** A tapered ray from the origin along angle `a` in the fan's plane. */
function rayGeometry(a: number, len: number, thick: number, flat: boolean): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(thick, len, 4);
  g.translate(0, len / 2, 0);
  if (flat) { g.rotateX(Math.PI / 2); g.rotateY(a); } else g.rotateX(Math.PI / 2 - a);
  return g;
}

/** Bony ribs along a fan's spines plus an eye-spot on both faces. */
function fanDetail(spines: number, spread: number, rLong: number, flat: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let s = 0; s < spines; s++) {
    const f = s / (spines - 1);
    const a = lerp(-spread, spread, f);
    const len = rLong * (1 - 0.25 * Math.abs(f - 0.5) * 2) * 1.04;
    parts.push(paint(rayGeometry(a, len, 0.07, flat), (x, y, z) => tmp.copy(C.bone).lerp(C.magenta, clamp01(Math.hypot(x, y, z) / len * 1.1))));
  }
  const rings: [number, THREE.Color][] = [[0.5, C.band], [0.3, C.gold], [0.12, C.mouth]];
  for (const face of [-1, 1]) {
    rings.forEach(([r, col], k) => {
      const c = new THREE.CircleGeometry(r, 8);
      const off = face * (0.03 + k * 0.015);
      if (flat) { c.rotateX(-face * Math.PI / 2); c.translate(0, off, rLong * 0.56); }
      else { c.rotateY(face * Math.PI / 2); c.translate(off, 0, rLong * 0.56); }
      parts.push(paint(c, col));
    });
  }
  return mergeGeometries(parts);
}

/** A thin swept blade standing on y = 0, used for dorsal spines. */
function bladeGeometry(height: number, chord: number, rake: number): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(chord, height, 3);
  g.rotateY(Math.PI / 6);
  g.scale(0.16, 1, 1);
  g.translate(0, height / 2, 0);
  // Shear backwards so the tip trails.
  const p = g.getAttribute('position');
  for (let k = 0; k < p.count; k++) p.setZ(k, p.getZ(k) + p.getY(k) * rake);
  return g;
}

/** Tail fluke rays: [angle from straight back (up is positive), length]. One is snapped short. */
const FLUKE: [number, number][] = [[-1.05, 1.5], [-0.72, 2.0], [-0.4, 1.1], [-0.08, 1.7], [0.24, 2.1], [0.55, 2.7], [0.84, 1.5], [1.12, 2.4]];

function build(): MonsterRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const skinMat = toonMaterial({ vertexColors: true });
  const frillMat = toonMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const membraneMat = toonMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.62, depthWrite: false });
  const throatMat = new THREE.MeshBasicMaterial({ color: '#a8632a' });
  const lightMat = new THREE.MeshBasicMaterial({ color: '#58f0d0' });
  const eyeMat = new THREE.MeshBasicMaterial({ color: '#ffe36a' });
  const toothMat = new THREE.MeshBasicMaterial({ color: '#f6efdc' });
  const darkMat = new THREE.MeshBasicMaterial({ color: '#0b1118' });

  const finTint = (h: number) => (_x: number, y: number) => tmp.copy(C.coral).lerp(C.magenta, clamp01(y / h));
  const webTint = (y0: number, h: number) => (_x: number, y: number) => tmp.copy(C.gold).lerp(C.coral, clamp01((y - y0) / h * 1.6));

  // Dorsal spine heights: tallest mid-body, ragged, with one old break.
  const finH: number[] = [];
  for (let i = 0; i < N; i++) {
    const s = i / N;
    finH.push((0.55 + 0.75 * Math.sin(clamp01((s - 0.2) / 0.8) * Math.PI) + (i % 2 ? 0.25 : 0)) * (1 - smooth(0.8, 1, s) * 0.5));
  }
  const BROKEN = 14;

  // ── body segments ──
  const segs: THREE.Group[] = [];
  const mane: THREE.Mesh[] = [];
  const lights: THREE.Mesh[] = [];
  const lightSeg: number[] = [];
  const lightG = new THREE.OctahedronGeometry(0.13, 0);
  const plateRows = [
    { phi: 0.72, dark: C.band, light: C.back2 },
    { phi: 1.27, dark: C.back, light: C.flank },
    { phi: 1.82, dark: C.flank, light: C.flankHi },
  ];
  for (let i = 0; i < N; i++) {
    const seg = new THREE.Group();
    seg.rotation.order = 'YXZ';
    const r0 = radiusAt(i), r1 = radiusAt(i + 1), rm = (r0 + r1) / 2;
    const rAt = (z: number) => lerp(r0, r1, clamp01(z / L));
    /** A point on the hide at angle phi from the spine line, on one side. */
    const onHide = (phi: number, side: number, z: number, out = 1): [number, number, number] =>
      [side * Math.sin(phi) * rAt(z) * 0.86 * out, Math.cos(phi) * rAt(z) * 1.05 * out, z];

    const tube = new THREE.CylinderGeometry(r1, r0, L + 0.34, 8, 2);
    tube.rotateY(Math.PI / 8);
    tube.rotateX(Math.PI / 2);
    tube.scale(0.86, 1.05, 1);
    tube.translate(0, 0, L / 2);
    const banded = i % 3 === 1, halfBand = i % 6 === 4;
    const parts: THREE.BufferGeometry[] = [
      paint(tube, (x, y, z) => {
        const h = hash(i * 13.7 + Math.round(z * 2) * 3.1 + Math.round(x * 3) * 7.3);
        if (y < -rm * 0.45) return C.belly;
        if (y < rm * 0.2) return h > 0.7 ? C.flankHi : C.flank;
        if (banded || (halfBand && z < L * 0.5)) return C.band;
        return h > 0.72 ? C.band : h > 0.4 ? C.back2 : C.back;
      }),
    ];

    // Keeled scale plates in three staggered rows down each flank.
    plateRows.forEach((row, q) => {
      for (const zf of [0.2, 0.7]) {
        const z = L * (zf + q * 0.11);
        const rl = rAt(z);
        for (const side of [-1, 1]) {
          const plate = new THREE.OctahedronGeometry(1, 0);
          plate.scale(0.07 * rl + 0.03, 0.3 * rl, 0.3);
          plate.rotateZ(side * (Math.PI / 2 - row.phi));
          plate.translate(...onHide(row.phi, side, z, 0.99));
          parts.push(paint(plate, (_x, _y, zz) => tmp.copy(row.dark).lerp(row.light, clamp01((zz - z + 0.22) / 0.44))));
        }
      }
    });
    // Belly scutes: overlapping plate bands across the pale underside.
    for (const zf of [0.25, 0.75]) {
      const z = L * zf, rl = rAt(z);
      const scute = new THREE.BoxGeometry(rl * 1.12, 0.1, L * 0.46);
      scute.rotateX(0.13);
      scute.translate(0, -rl * 1.05 * 0.96, z);
      parts.push(paint(scute, (_x, _y, zz) => (zz > z + 0.1 ? C.scute : C.belly)));
    }

    if (i >= MANE) {
      const broken = i === BROKEN;
      const h = broken ? finH[i] * 0.38 : finH[i];
      const fin = bladeGeometry(h, broken ? 0.7 : 0.5, 0.55);
      fin.translate(0, rm * 0.95, L * 0.4);
      parts.push(paint(fin, broken ? (_x, y) => tmp.copy(C.coral).lerp(C.bone, clamp01((y - rm) / h * 1.4)) : finTint(h + rm)));
    }
    // Old wounds, hitch-hikers and a souvenir.
    if (i === 4 || i === 11 || i === 18) {
      const side = i === 11 ? -1 : 1;
      for (let k = 0; k < 3; k++) {
        const slash = new THREE.BoxGeometry(0.07, 0.07, 0.72 - k * 0.12);
        slash.rotateX(0.55);
        slash.translate(...onHide(1.2 + k * 0.2, side, L * (0.4 + k * 0.08), 1.0));
        parts.push(paint(slash, C.scar));
      }
    }
    if (i === 9 || i === 15 || i === 16 || i === 20) {
      const side = i % 2 ? 1 : -1;
      for (let k = 0; k < 5; k++) {
        const phi = 0.35 + hash(i + k) * 0.5, z = L * (0.2 + hash(i * 3 + k) * 0.6);
        const hgt = 0.14 + hash(k + i * 5) * 0.12;
        const b = new THREE.ConeGeometry(0.08 + hash(k * 9 + i) * 0.07, hgt, 5);
        b.translate(0, hgt * 0.4, 0);
        b.rotateZ(-side * phi);
        b.translate(...onHide(phi, side, z));
        parts.push(paint(b, (x, y) => (Math.hypot(x / 0.86, y / 1.05) > rAt(z) + hgt * 0.55 ? C.band : C.barnacle)));
      }
    }
    if (i === 12) {
      // A harpoon somebody left behind, with a tail of rope.
      const shaft = new THREE.CylinderGeometry(0.04, 0.04, 1.9, 5);
      shaft.translate(0, 0.8, 0);
      const ring = new THREE.CylinderGeometry(0.09, 0.09, 0.12, 5);
      ring.translate(0, 1.7, 0);
      const rope = new THREE.BoxGeometry(0.05, 0.05, 1.5);
      rope.rotateX(0.75);
      rope.translate(0, 1.2, 0.55);
      for (const g of [shaft, ring, rope]) { g.rotateX(0.45); g.rotateZ(-0.7); g.translate(...onHide(0.7, 1, L * 0.5, 0.9)); }
      parts.push(paint(shaft, C.wood), paint(ring, C.iron), paint(rope, C.bone));
    }
    if (i === N - 1) {
      // Rays of the tail fluke (the membrane is added below).
      for (const [a, len] of FLUKE) {
        const ray = rayGeometry(a, len * 1.03, 0.06, false);
        ray.translate(0, 0, L * 0.55);
        parts.push(paint(ray, (_x, y, z) => tmp.copy(C.coral).lerp(C.bone, clamp01(Math.hypot(y, z - L * 0.55) / len))));
      }
    }
    seg.add(new THREE.Mesh(mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p))), skinMat));

    if (i >= MANE && i !== BROKEN && i < N - 1) {
      // Translucent webbing from each spine back toward the next.
      const y0 = rm * 0.95, h = finH[i], zb = L * 0.4;
      const web = tris([
        0, y0 + h * 0.92, zb + h * 0.5, 0, y0, zb + 0.2, 0, y0 + h * 0.28, zb + L * 0.98,
        0, y0, zb + 0.2, 0, y0 - 0.06, zb + L * 0.95, 0, y0 + h * 0.28, zb + L * 0.98,
      ]);
      seg.add(new THREE.Mesh(paint(web, webTint(y0, h)), membraneMat));
    }
    if (i < MANE) {
      const h = 2.0 - i * 0.12;
      const spine = new THREE.Mesh(paint(bladeGeometry(h, 0.5, 0.25), (_x, y) => tmp.copy(C.gold).lerp(C.coral, clamp01(y / h * 2.2)).lerp(C.magenta, clamp01(y / h * 1.6 - 0.6))), frillMat);
      spine.position.set(0, rm * 0.9, L * 0.45);
      const web = tris([
        0, h * 0.94, h * 0.24, 0, 0.05, 0.2, 0, h * 0.5, 0.95,
        0, 0.05, 0.2, 0, 0.0, 0.9, 0, h * 0.5, 0.95,
      ]);
      spine.add(new THREE.Mesh(paint(web, webTint(0, h)), membraneMat));
      seg.add(spine);
      mane.push(spine);
    }
    if (i < 2) {
      // Gill slits: hidden under the folded hood, bared when it flares.
      const gills: THREE.BufferGeometry[] = [];
      for (const side of [-1, 1]) {
        for (let k = 0; k < 2; k++) {
          const slit = new THREE.BoxGeometry(0.08, 0.62, 0.1);
          slit.rotateX(-0.35);
          slit.translate(...onHide(1.45, side, L * (0.3 + k * 0.36), 1.0));
          gills.push(paint(slit, C.mouth));
        }
      }
      seg.add(new THREE.Mesh(mergeGeometries(gills), skinMat));
    }
    if (i % 2 === 0 && i > 1 && i < N - 1) {
      for (const side of [-1, 1]) {
        const lamp = new THREE.Mesh(lightG, lightMat);
        lamp.position.set(side * rm * 0.9, rm * 0.05, L * 0.5);
        seg.add(lamp);
        lights.push(lamp);
        lightSeg.push(i);
      }
    }
    body.add(seg);
    segs.push(seg);
  }

  // Tail fluke membrane: frayed between the rays.
  const fluke = new THREE.Group();
  {
    const arr: number[] = [];
    for (let k = 0; k < FLUKE.length - 1; k++) {
      const [a0, l0] = FLUKE[k], [a1, l1] = FLUKE[k + 1];
      const notch = fanPoint((a0 + a1) / 2, Math.min(l0, l1) * (0.55 + 0.25 * hash(k * 3.3)), false);
      arr.push(0, 0, 0, ...fanPoint(a0, l0, false), ...notch, 0, 0, 0, ...notch, ...fanPoint(a1, l1, false));
    }
    const web = paint(tris(arr), (_x, y, z) => tmp.copy(C.coral).lerp(C.magenta, clamp01(Math.hypot(y, z) / 2.6)));
    const mesh = new THREE.Mesh(web, membraneMat);
    fluke.add(mesh);
    fluke.position.set(0, 0, L * 0.55);
    segs[N - 1].add(fluke);
  }

  // Throat bellows: the weak point, slung under the first neck segments.
  const throat = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 1), throatMat);
  throat.position.set(0, -radiusAt(1) * 0.8, L * 0.25);
  segs[1].add(throat);
  const throat2 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.36, 0), throatMat);
  throat2.position.set(0, -radiusAt(2) * 0.85, L * 0.35);
  segs[2].add(throat2);

  // Paddle fins at the shoulder and further down the body, with fin rays.
  const paddles: THREE.Group[] = [];
  const paddleSide: number[] = [];
  for (const [at, len] of [[ANCHOR - 1, 3.0], [ANCHOR + 8, 1.9]] as const) {
    for (const side of [-1, 1]) {
      const g = new THREE.ConeGeometry(0.55, len, 3);
      g.rotateY(Math.PI / 6);
      g.rotateZ(-side * Math.PI / 2);
      g.scale(1, 0.12, 1);
      g.translate(side * len / 2, 0, 0);
      const pivot = new THREE.Group();
      const tint = (x: number) => tmp.copy(C.flank).lerp(C.coral, clamp01(Math.abs(x) / len * 1.4));
      const rays: THREE.BufferGeometry[] = [];
      for (let k = -1; k <= 1; k++) {
        const ray = new THREE.ConeGeometry(0.05, len * (k ? 0.72 : 0.98), 4);
        ray.translate(0, len * (k ? 0.36 : 0.49), 0);
        ray.rotateZ(-side * Math.PI / 2);
        ray.rotateY(k * 0.13);
        ray.translate(0, 0.045, 0);
        rays.push(paint(ray, C.bone));
      }
      pivot.add(new THREE.Mesh(paint(g, tint), frillMat), new THREE.Mesh(mergeGeometries(rays), skinMat));
      pivot.position.set(side * radiusAt(at) * 0.7, -radiusAt(at) * 0.3, L * 0.4);
      segs[at].add(pivot);
      paddles.push(pivot);
      paddleSide.push(side);
    }
  }

  // Remoras hitching a ride under the belly.
  const remoras: THREE.Mesh[] = [];
  {
    const b = new THREE.OctahedronGeometry(1, 0);
    b.scale(0.1, 0.085, 0.42);
    const t = new THREE.ConeGeometry(0.13, 0.22, 3);
    t.rotateX(-Math.PI / 2);
    t.scale(0.2, 1, 1);
    t.translate(0, 0, 0.5);
    const g = mergeGeometries([paint(b, (_x, y) => (y > 0.02 ? C.belly : C.remora)), paint(t, C.remora)]);
    for (const [at, side] of [[6, 1], [10, -1], [13, 1], [19, -1]] as const) {
      const m = new THREE.Mesh(g, skinMat);
      m.position.set(side * radiusAt(at) * 0.45, -radiusAt(at) * 1.05 - 0.1, L * 0.5);
      segs[at].add(m);
      remoras.push(m);
    }
  }

  // ── head ──
  const head = new THREE.Group();
  head.rotation.order = 'YXZ';
  head.scale.setScalar(1.35);
  body.add(head);
  const skullParts: THREE.BufferGeometry[] = [];
  const skull = new THREE.IcosahedronGeometry(1, 1);
  skull.scale(0.66, 0.5, 1.25);
  skull.translate(0, 0.08, -0.85);
  skullParts.push(paint(skull, (x, y, z) => (y < -0.12 ? C.belly : y < 0.12 ? C.flank : hash(Math.round(x * 4) + Math.round(z * 3) * 5.1) > 0.6 ? C.back2 : C.back)));
  const snout = new THREE.ConeGeometry(0.5, 1.9, 6);
  snout.rotateX(-Math.PI / 2);
  snout.scale(1, 0.55, 1);
  snout.translate(0, 0.1, -2.25);
  skullParts.push(paint(snout, (_x, y) => (y < 0.0 ? C.belly : y < 0.14 ? C.flank : C.back)));
  // The cutwater: a bony keel from nose to brow, like a ship's prow.
  const keel = bladeGeometry(0.85, 1.0, 0.9);
  keel.translate(0, 0.3, -1.95);
  skullParts.push(paint(keel, (_x, y) => tmp.copy(C.bone).lerp(C.coral, clamp01((y - 0.3) / 0.85))));
  for (const side of [-1, 1]) {
    const brow = new THREE.ConeGeometry(0.16, 1.3, 4);
    brow.rotateX(Math.PI / 2 - 0.35);
    brow.translate(side * 0.42, 0.55, -0.45);
    skullParts.push(paint(brow, C.bone));
    // A second, smaller horn and a ridge of cheek studs.
    const horn = new THREE.ConeGeometry(0.1, 0.8, 4);
    horn.rotateX(Math.PI / 2 - 0.15);
    horn.rotateY(side * 0.5);
    horn.translate(side * 0.6, 0.25, -0.35);
    skullParts.push(paint(horn, C.bone));
    for (let k = 0; k < 4; k++) {
      const stud = new THREE.ConeGeometry(0.07, 0.2, 4);
      stud.rotateZ(-side * 1.2);
      stud.translate(side * (0.62 - k * 0.07), 0.1, -0.75 - k * 0.3);
      skullParts.push(paint(stud, C.bone));
    }
    // Brow ridge over the eye.
    const ridge = new THREE.BoxGeometry(0.1, 0.09, 0.5);
    ridge.rotateX(0.2);
    ridge.translate(side * 0.5, 0.46, -1.2);
    skullParts.push(paint(ridge, C.band));
    // Upper lip plates.
    for (let k = 0; k < 4; k++) {
      const z = -1.45 - k * 0.4, w = 0.5 * (z + 3.2) / 1.9;
      const lip = new THREE.BoxGeometry(0.06, 0.12, 0.3);
      lip.translate(side * (w * 0.95 + 0.02), 0.07, z);
      skullParts.push(paint(lip, k % 2 ? C.flankHi : C.flank));
    }
  }
  head.add(new THREE.Mesh(mergeGeometries(skullParts.map((p) => (p.index ? p.toNonIndexed() : p))), skinMat));
  const darkParts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const iris = new THREE.OctahedronGeometry(0.17, 0);
    iris.scale(0.55, 1, 1.25);
    const eye = new THREE.Mesh(iris, eyeMat);
    eye.position.set(side * 0.5, 0.3, -1.25);
    head.add(eye);
    const pupil = new THREE.BoxGeometry(0.05, 0.26, 0.07);
    pupil.translate(side * 0.585, 0.3, -1.25);
    const nostril = new THREE.OctahedronGeometry(0.055, 0);
    nostril.translate(side * 0.1, 0.2, -2.6);
    darkParts.push(pupil, nostril);
  }
  head.add(new THREE.Mesh(mergeGeometries(darkParts.map((p) => (p.index ? p.toNonIndexed() : p))), darkMat));
  const tooth = (x: number, y: number, z: number, h: number, up: boolean) => {
    const g = new THREE.ConeGeometry(0.065, h, 4);
    if (!up) g.rotateX(Math.PI);
    g.translate(x, y + (up ? h / 2 : -h / 2), z);
    return g;
  };
  const upper: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 9; k++) {
    const z = -1.4 - k * 0.185, w = 0.5 * (z + 3.2) / 1.9 * 0.88;
    const h = k === 8 ? 0.6 : k === 3 ? 0.46 : k % 2 ? 0.2 : 0.3;
    for (const side of [-1, 1]) upper.push(tooth(side * w, 0.02, z, h, false));
  }
  head.add(new THREE.Mesh(mergeGeometries(upper), toothMat));

  const jaw = new THREE.Group();
  jaw.position.set(0, -0.1, -0.55);
  head.add(jaw);
  const jawG = new THREE.ConeGeometry(0.46, 2.4, 6);
  jawG.rotateX(-Math.PI / 2);
  jawG.scale(1, 0.4, 1);
  jawG.translate(0, -0.14, -1.15);
  const tongue = new THREE.ConeGeometry(0.17, 1.7, 4);
  tongue.rotateX(-Math.PI / 2);
  tongue.scale(1, 0.3, 1);
  tongue.translate(0, -0.03, -0.95);
  const chin = new THREE.BoxGeometry(0.5, 0.1, 0.7);
  chin.translate(0, -0.33, -0.45);
  jaw.add(new THREE.Mesh(mergeGeometries([
    paint(jawG, (_x, y) => (y > -0.1 ? C.mouth : C.belly)), paint(tongue, C.tongue), paint(chin, C.scute),
  ].map((p) => (p.index ? p.toNonIndexed() : p))), skinMat));
  const lower: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 7; k++) {
    const z = -0.85 - k * 0.2, w = 0.46 * (z + 2.35) / 2.4 * 0.82;
    for (const side of [-1, 1]) lower.push(tooth(side * w, -0.09, z, k === 6 ? 0.4 : k % 2 ? 0.26 : 0.18, true));
  }
  jaw.add(new THREE.Mesh(mergeGeometries(lower), toothMat));
  // Whisker barbels: two long jointed ones and two short feelers.
  const barbels: THREE.Mesh[] = [];
  const barbelTips: THREE.Mesh[] = [];
  const whisker = (r0: number, r1: number, len: number, c0: THREE.Color, c1: THREE.Color) => {
    const g = new THREE.CylinderGeometry(r1, r0, len, 4);
    g.rotateX(Math.PI / 2);
    g.translate(0, 0, len / 2);
    return paint(g, (_x, _y, z) => tmp.copy(c0).lerp(c1, clamp01(z / len)));
  };
  for (const side of [-1, 1]) {
    const b = new THREE.Mesh(whisker(0.075, 0.045, 2.1, C.belly, C.gold), frillMat);
    b.position.set(side * 0.3, -0.25, -1.3);
    const tip = new THREE.Mesh(whisker(0.045, 0.012, 2.2, C.gold, C.coral), frillMat);
    tip.position.z = 2.05;
    b.add(tip);
    jaw.add(b);
    barbels.push(b);
    barbelTips.push(tip);
    const feeler = new THREE.Mesh(whisker(0.05, 0.012, 1.3, C.belly, C.coral), frillMat);
    feeler.position.set(side * 0.16, -0.22, -1.95);
    jaw.add(feeler);
    barbels.push(feeler);
  }

  // The hood: two side fans and a crown fan, folded along the neck until it rears.
  const fans: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const fan = new THREE.Group();
    fan.add(new THREE.Mesh(fanGeometry(5, 1.15, 2.7, 1.9, false), frillMat), new THREE.Mesh(fanDetail(5, 1.15, 2.7, false), frillMat));
    fan.position.set(side * 0.5, 0.0, 0.0);
    head.add(fan);
    fans.push(fan);
  }
  const crown = new THREE.Group();
  crown.add(new THREE.Mesh(fanGeometry(5, 0.95, 2.5, 1.75, true), frillMat), new THREE.Mesh(fanDetail(5, 0.95, 2.5, true), frillMat));
  crown.position.set(0, 0.42, 0.0);
  head.add(crown);

  // Bubbles shed from the gills and along the body.
  const bubbles: THREE.Mesh[] = [];
  const bubbleG = new THREE.OctahedronGeometry(0.09, 0);
  for (let k = 0; k < BUBBLES; k++) {
    const m = new THREE.Mesh(bubbleG, toothMat);
    body.add(m);
    bubbles.push(m);
  }

  // ── animation state (all preallocated) ──
  const th = new Float32Array(N), ps = new Float32Array(N), roll = new Float32Array(N);
  const px = new Float32Array(N + 1), py = new Float32Array(N + 1), pz = new Float32Array(N + 1);
  let headTh = 0, flare = 0, glow = 0, jawOpen = 0, dim = 0, first = true;
  const cThroatDim = new THREE.Color('#a8632a'), cThroatHot = new THREE.Color('#fff1b0'), cThroatMid = new THREE.Color('#ff8a1e');
  const cLight = new THREE.Color('#58f0d0'), cLightHot = new THREE.Color('#ff3a28');
  const cEye = new THREE.Color('#ffe36a'), cEyeHot = new THREE.Color('#ff2a1a');
  const cDead = new THREE.Color('#2c3a42');
  const zAnchor = (ANCHOR - N / 2) * L - 1;

  function animate(dt: number, time: number, pose: MonsterPose, poseTime: number): void {
    const dead = pose === 'dead';
    const tellK = pose === 'tell' ? smooth(0, 0.45, poseTime) : 0;
    const striking = pose === 'attack' && poseTime < 0.75;
    const strikeK = striking ? 1 : 0;
    const hurtK = pose === 'hurt' ? Math.exp(-poseTime * 4) : 0;
    const swim = pose === 'move' ? 1 : 0;

    // Neck profile knots (head → shoulder) for this pose.
    let a0 = -0.3, a1 = 0.15, a2 = 0.5, a3 = 0.2;
    if (pose === 'move') { a0 = -0.05; a1 = 0.1; a2 = 0.22; a3 = 0.08; }
    else if (pose === 'tell') { a0 = -0.85; a1 = 0.75; a2 = 2.05; a3 = 1.3; }
    else if (striking) { a0 = -0.45; a1 = -0.2; a2 = 0.2; a3 = 0.55; }
    else if (pose === 'hurt') { a0 = lerp(-0.3, 0.5, hurtK); a1 = lerp(0.15, 1.0, hurtK); a2 = lerp(0.5, 1.1, hurtK); a3 = lerp(0.2, 0.5, hurtK); }
    else if (dead) { a0 = 0; a1 = 0; a2 = 0; a3 = 0; }

    const speed = dead ? 0 : 1 + swim * 1.6 + tellK * 0.8 + hurtK * 2;
    const amp = dead ? 0 : 1 + swim * 0.15 + hurtK * 0.4;
    const rate = first ? 1 : 1 - Math.exp(-dt * (striking ? 20 : pose === 'tell' ? 7 : pose === 'hurt' ? 12 : dead ? 1.6 : 3.5));
    const deadRoll = dead ? 1 : 0;

    for (let i = 0; i < N; i++) {
      const env = 0.3 + 0.7 * clamp01(i / N * 1.6);
      // The neck goes stiff while it rears or strikes.
      const stiff = i < ANCHOR ? 1 - 0.85 * Math.max(tellK, strikeK) : 1;
      let tTh = 0.42 * env * amp * stiff * Math.sin(i * 0.62 - time * 1.15 * speed);
      let tPs = 0.3 * env * amp * stiff * Math.sin(i * 0.45 - time * 0.85 * speed + 1.3);
      if (i < ANCHOR) tTh += profile(i / ANCHOR, a0, a1, a2, a3);
      if (pose === 'tell') {
        // A slow cobra sway plus a shiver.
        if (i < ANCHOR) tPs += tellK * (0.1 * Math.sin(time * 2.4 + i * 0.5) + 0.025 * Math.sin(time * 47 + i));
      } else if (pose === 'hurt') {
        tPs += hurtK * 0.35 * Math.sin(i * 1.7 + time * 34);
      } else if (dead) {
        tTh = 0.05 * Math.sin(i * 1.1);
        tPs = 0.33 * Math.sin(i * 0.42 + 0.8);
      }
      th[i] += (tTh - th[i]) * rate;
      ps[i] += (tPs - ps[i]) * rate;
      const tRoll = deadRoll * 1.75 * smooth(0, 1.4, poseTime - i * 0.05);
      roll[i] += (tRoll - roll[i]) * (first ? 1 : 1 - Math.exp(-dt * 4));
    }

    // Integrate the chain outwards from the shoulder so segment lengths never stretch.
    px[ANCHOR] = 0; py[ANCHOR] = 0; pz[ANCHOR] = zAnchor;
    for (let i = ANCHOR - 1; i >= 0; i--) {
      const c = Math.cos(th[i]);
      px[i] = px[i + 1] - Math.sin(ps[i]) * c * L;
      py[i] = py[i + 1] + Math.sin(th[i]) * L;
      pz[i] = pz[i + 1] - Math.cos(ps[i]) * c * L;
    }
    for (let i = ANCHOR; i < N; i++) {
      const c = Math.cos(th[i]);
      px[i + 1] = px[i] + Math.sin(ps[i]) * c * L;
      py[i + 1] = py[i] - Math.sin(th[i]) * L;
      pz[i + 1] = pz[i] + Math.cos(ps[i]) * c * L;
    }
    for (let i = 0; i < N; i++) {
      const s = segs[i];
      s.position.set(px[i], py[i], pz[i]);
      s.rotation.set(th[i], ps[i], roll[i]);
    }

    // Head: follows the first segment, with its own nod.
    const nod = pose === 'tell' ? -0.25 * tellK : striking ? -0.1 : dead ? 0 : 0.06 * Math.sin(time * 1.3);
    headTh += (th[0] + nod - headTh) * rate;
    head.position.set(px[0], py[0], pz[0]);
    head.rotation.set(headTh, ps[0], roll[0]);

    // Jaw, hood, mane.
    let tJaw = 0.06 + 0.04 * Math.sin(time * 1.7);
    let tFlare = 0.04 + 0.03 * Math.sin(time * 0.9);
    if (pose === 'tell') { tJaw = 0.75 * tellK + 0.05 * Math.sin(time * 30); tFlare = tellK * (1 + 0.07 * Math.sin(time * 38)); }
    else if (pose === 'attack') { tJaw = poseTime < 0.16 ? 1.0 : poseTime < 0.75 ? 0.02 : 0.1; tFlare = poseTime < 0.75 ? 0.85 : 0.1; }
    else if (pose === 'hurt') { tJaw = 0.1 + 0.7 * hurtK; tFlare = 0.1 + 0.5 * hurtK; }
    else if (dead) { tJaw = 0.45; tFlare = 0.4; }
    else if (pose === 'move') { tFlare = 0; tJaw = 0.03; }
    const quick = first ? 1 : 1 - Math.exp(-dt * (pose === 'attack' ? 26 : 9));
    jawOpen += (tJaw - jawOpen) * quick;
    flare += (tFlare - flare) * quick;
    jaw.rotation.x = -jawOpen;
    fans[0].rotation.y = -(0.14 + 1.28 * flare);
    fans[1].rotation.y = 0.14 + 1.28 * flare;
    fans[0].rotation.x = fans[1].rotation.x = -0.25 * flare;
    crown.rotation.x = -(0.16 + 1.2 * flare);
    for (let i = 0; i < mane.length; i++) {
      mane[i].rotation.x = lerp(1.0, -0.12, clamp01(flare)) + (dead ? 0 : 0.05 * Math.sin(time * 2 + i));
    }
    const sway = dead ? 0 : 0.18 * Math.sin(time * 1.6) + swim * 0.2;
    for (let i = 0; i < barbels.length; i++) {
      const side = i < 2 ? -1 : 1, long = i % 2 === 0;
      barbels[i].rotation.set(-(long ? 0.3 : 0.55) - sway * (long ? 1 : 0.6) + (dead ? 0 : 0.06 * Math.sin(time * 2.3 + i * 1.7)), side * (long ? 0.28 : 0.4), 0);
    }
    for (let i = 0; i < barbelTips.length; i++) {
      barbelTips[i].rotation.set(dead ? -0.5 : -0.25 + 0.3 * Math.sin(time * 1.9 + i * 2.1) - swim * 0.2, dead ? 0 : 0.2 * Math.sin(time * 1.3 + i), 0);
    }
    for (let i = 0; i < remoras.length; i++) {
      remoras[i].rotation.y = dead ? 0.6 : 0.22 * Math.sin(time * (5 + swim * 4) + i * 2.4);
    }
    // Bubbles: the first third stream from the gills (a froth when it hisses), the rest shed along the body.
    for (let k = 0; k < BUBBLES; k++) {
      const gill = k < BUBBLES / 3;
      const src = gill ? 1 : 2 + ((k * 5) % (N - 3));
      const f = (time * (gill ? 0.45 + glow * 1.1 : 0.3) + k * 0.381) % 1;
      const size = dead ? 0 : (0.55 + 0.9 * hash(k + 1)) * Math.sin(f * Math.PI) * (gill ? 0.7 + glow * 1.2 : 1);
      const b = bubbles[k];
      b.position.set(
        px[src] + Math.sin(k * 12.9 + f * 5) * (0.5 + f * 0.5),
        py[src] + 0.6 + f * (gill ? 2.6 + glow * 1.5 : 2.2),
        pz[src] + Math.cos(k * 7.1) * 0.7 + f * (0.6 + swim * 2.5),
      );
      b.scale.setScalar(size + 0.0001);
    }
    for (let i = 0; i < paddles.length; i++) {
      const side = paddleSide[i];
      paddles[i].rotation.y = -side * (0.75 - 0.5 * tellK - 0.3 * hurtK);
      paddles[i].rotation.z = side * (dead ? -0.5 : -0.2 + 0.28 * Math.sin(time * (1.4 + swim * 2.2) + i) + 0.35 * tellK);
    }

    // Glow: bellows, flank lights, eyes.
    const tGlow = pose === 'tell' ? tellK : pose === 'attack' && poseTime < 0.75 ? 0.7 : hurtK * 0.4;
    glow += (tGlow - glow) * quick;
    dim += ((dead ? 1 : 0) - dim) * (first ? 1 : 1 - Math.exp(-dt * 1.5));
    const pulse = 0.5 + 0.5 * Math.sin(time * (pose === 'tell' ? 9 + poseTime * 14 : 2));
    if (glow < 0.5) throatMat.color.copy(cThroatDim).lerp(cThroatMid, glow * 2);
    else throatMat.color.copy(cThroatMid).lerp(cThroatHot, (glow - 0.5) * 2 * (0.55 + 0.45 * pulse));
    throatMat.color.lerp(cDead, dim);
    const puff = dead ? 0.55 : 0.75 + 0.08 * pulse * (1 - glow) + glow * (0.95 + 0.14 * pulse);
    throat.scale.set(puff * 0.95, puff * 0.9, puff * 1.25);
    throat2.scale.setScalar(0.7 + glow * 0.9);
    lightMat.color.copy(cLight).lerp(cLightHot, clamp01(glow * 1.3)).lerp(cDead, dim);
    eyeMat.color.copy(cEye).lerp(cEyeHot, clamp01(glow * 1.5)).lerp(cDead, dim);
    for (let i = 0; i < lights.length; i++) {
      // A pulse that runs tail → head while it winds up; a slow shimmer otherwise.
      const run = Math.sin(lightSeg[i] * 0.7 + time * (pose === 'tell' ? 14 : 2.2));
      lights[i].scale.setScalar(dead ? 0.6 : 1 + (0.25 + glow * 1.3) * Math.max(0, run));
    }
    const hot = glow * (0.28 + 0.14 * pulse);
    frillMat.emissive.setRGB(hot + hurtK * 0.6, hot * 0.22 + hurtK * 0.15, hurtK * 0.1);
    membraneMat.emissive.copy(frillMat.emissive);
    skinMat.emissive.setRGB(hurtK * 0.85, hurtK * 0.22, hurtK * 0.16);

    body.position.y = dead ? 0.1 * Math.sin(time * 0.8) : 0;
    body.position.x = pose === 'hurt' ? hurtK * 0.12 * Math.sin(time * 55) : 0;
    first = false;
  }

  animate(0, 0, 'idle', 0);
  first = true; // let the first real frame snap to whatever pose is asked for
  return { root, radius: 3, animate };
}

const gallowmane: MonsterModule = { info, build };
export default gallowmane;
