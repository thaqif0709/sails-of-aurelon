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

const C = {
  back: new THREE.Color('#1c5673'),
  band: new THREE.Color('#123650'),
  flank: new THREE.Color('#2fa093'),
  belly: new THREE.Color('#f3e4b6'),
  coral: new THREE.Color('#ff6a45'),
  magenta: new THREE.Color('#b82a6c'),
  gold: new THREE.Color('#ffd166'),
  mouth: new THREE.Color('#7a1830'),
  bone: new THREE.Color('#e9dcc0'),
};

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, v: number) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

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

/** A spiny fan in a plane: spine tips alternate with membrane dips. `flat` puts it in XZ, else YZ. */
function fanGeometry(spines: number, spread: number, rLong: number, rShort: number, flat: boolean): THREE.BufferGeometry {
  const pts = spines * 2 - 1;
  const arr: number[] = [];
  const at = (j: number): [number, number, number] => {
    const a = lerp(-spread, spread, j / (pts - 1));
    const edge = 1 - 0.25 * Math.abs(j / (pts - 1) - 0.5) * 2;
    const r = (j % 2 === 0 ? rLong : rShort) * edge;
    return flat ? [Math.sin(a) * r, 0, Math.cos(a) * r] : [0, Math.sin(a) * r, Math.cos(a) * r];
  };
  for (let j = 0; j < pts - 1; j++) arr.push(0, 0, 0, ...at(j), ...at(j + 1));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(arr), 3));
  const tmp = new THREE.Color();
  return paint(g, (x, y, z) => {
    const r = Math.hypot(x, y, z) / rLong;
    if (r < 0.5) return tmp.copy(C.gold).lerp(C.coral, r * 2).clone();
    return tmp.copy(C.coral).lerp(C.magenta, clamp01((r - 0.5) * 2.4)).clone();
  });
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

function build(): MonsterRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const skinMat = toonMaterial({ vertexColors: true });
  const frillMat = toonMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const throatMat = new THREE.MeshBasicMaterial({ color: '#a8632a' });
  const lightMat = new THREE.MeshBasicMaterial({ color: '#58f0d0' });
  const eyeMat = new THREE.MeshBasicMaterial({ color: '#ffe36a' });
  const toothMat = new THREE.MeshBasicMaterial({ color: '#f6efdc' });

  const tmp = new THREE.Color();
  const finTint = (h: number) => (_x: number, y: number) => tmp.copy(C.coral).lerp(C.magenta, clamp01(y / h)).clone();

  // ── body segments ──
  const segs: THREE.Group[] = [];
  const mane: THREE.Mesh[] = [];
  const lights: THREE.Mesh[] = [];
  const lightSeg: number[] = [];
  const lightG = new THREE.OctahedronGeometry(0.13, 0);
  for (let i = 0; i < N; i++) {
    const seg = new THREE.Group();
    seg.rotation.order = 'YXZ';
    const r0 = radiusAt(i), r1 = radiusAt(i + 1), rm = (r0 + r1) / 2;
    const tube = new THREE.CylinderGeometry(r1, r0, L + 0.34, 8, 1);
    tube.rotateY(Math.PI / 8);
    tube.rotateX(Math.PI / 2);
    tube.scale(0.86, 1.05, 1);
    tube.translate(0, 0, L / 2);
    const banded = i % 3 === 1;
    const parts: THREE.BufferGeometry[] = [
      paint(tube, (_x, y) => (y < -rm * 0.45 ? C.belly : y < rm * 0.2 ? C.flank : banded ? C.band : C.back)),
    ];
    if (i >= MANE) {
      // Fixed dorsal sail spines, tallest mid-body, with a ragged rhythm.
      const s = i / N;
      const h = (0.55 + 0.75 * Math.sin(clamp01((s - 0.2) / 0.8) * Math.PI) + (i % 2 ? 0.25 : 0)) * (1 - smooth(0.8, 1, s) * 0.5);
      const fin = bladeGeometry(h, 0.5, 0.55);
      fin.translate(0, rm * 0.95, L * 0.4);
      parts.push(paint(fin, finTint(h + rm)));
    }
    if (i === N - 1) {
      // Tail fluke: a tall leaf above and a shorter one below.
      const up = bladeGeometry(2.3, 0.75, 0.75);
      up.translate(0, 0, L * 0.5);
      const down = bladeGeometry(1.5, 0.6, 0.85);
      down.scale(1, -1, 1);
      down.translate(0, 0, L * 0.5);
      // Mirroring flips the winding; flip it back.
      const idx = down.index!;
      for (let k = 0; k < idx.count; k += 3) { const a = idx.getX(k); idx.setX(k, idx.getX(k + 2)); idx.setX(k + 2, a); }
      parts.push(paint(up, finTint(2.3)), paint(down, (_x, y) => tmp.copy(C.coral).lerp(C.magenta, clamp01(-y / 1.5)).clone()));
    }
    seg.add(new THREE.Mesh(mergeGeometries(parts), skinMat));
    if (i < MANE) {
      const h = 2.0 - i * 0.12;
      const spine = new THREE.Mesh(paint(bladeGeometry(h, 0.5, 0.25), (_x, y) => tmp.copy(C.gold).lerp(C.coral, clamp01(y / h * 2.2)).lerp(C.magenta, clamp01(y / h * 1.6 - 0.6)).clone()), frillMat);
      spine.position.set(0, rm * 0.9, L * 0.45);
      seg.add(spine);
      mane.push(spine);
    }
    if (i % 2 === 0 && i > 1 && i < N - 1) {
      for (const side of [-1, 1]) {
        const lamp = new THREE.Mesh(lightG, lightMat);
        lamp.position.set(side * rm * 0.84, rm * 0.05, L * 0.5);
        seg.add(lamp);
        lights.push(lamp);
        lightSeg.push(i);
      }
    }
    body.add(seg);
    segs.push(seg);
  }

  // Throat bellows: the weak point, slung under the first neck segments.
  const throat = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 1), throatMat);
  throat.position.set(0, -radiusAt(1) * 0.8, L * 0.25);
  segs[1].add(throat);
  const throat2 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.36, 0), throatMat);
  throat2.position.set(0, -radiusAt(2) * 0.85, L * 0.35);
  segs[2].add(throat2);

  // Paddle fins at the shoulder and further down the body.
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
      pivot.add(new THREE.Mesh(paint(g, (x) => tmp.copy(C.flank).lerp(C.coral, clamp01(Math.abs(x) / len * 1.4)).clone()), frillMat));
      pivot.position.set(side * radiusAt(at) * 0.7, -radiusAt(at) * 0.3, L * 0.4);
      segs[at].add(pivot);
      paddles.push(pivot);
      paddleSide.push(side);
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
  skullParts.push(paint(skull, (_x, y) => (y < -0.12 ? C.belly : y < 0.12 ? C.flank : C.back)));
  const snout = new THREE.ConeGeometry(0.5, 1.9, 6);
  snout.rotateX(-Math.PI / 2);
  snout.scale(1, 0.55, 1);
  snout.translate(0, 0.1, -2.25);
  skullParts.push(paint(snout, (_x, y) => (y < 0.0 ? C.belly : y < 0.14 ? C.flank : C.back)));
  // The cutwater: a bony keel from nose to brow, like a ship's prow.
  const keel = bladeGeometry(0.85, 1.0, 0.9);
  keel.translate(0, 0.3, -1.95);
  skullParts.push(paint(keel, (_x, y) => tmp.copy(C.bone).lerp(C.coral, clamp01((y - 0.3) / 0.85)).clone()));
  for (const side of [-1, 1]) {
    const brow = new THREE.ConeGeometry(0.16, 1.3, 4);
    brow.rotateX(Math.PI / 2 - 0.35);
    brow.translate(side * 0.42, 0.55, -0.45);
    skullParts.push(paint(brow, C.bone));
  }
  head.add(new THREE.Mesh(mergeGeometries(skullParts), skinMat));
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.OctahedronGeometry(0.15, 0), eyeMat);
    eye.position.set(side * 0.5, 0.3, -1.25);
    head.add(eye);
  }
  const tooth = (x: number, y: number, z: number, h: number, up: boolean) => {
    const g = new THREE.ConeGeometry(0.075, h, 4);
    if (!up) g.rotateX(Math.PI);
    g.translate(x, y + (up ? h / 2 : -h / 2), z);
    return g;
  };
  const upper: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 5; k++) {
    const z = -1.45 - k * 0.33, w = 0.42 * (1 - k * 0.15);
    for (const side of [-1, 1]) upper.push(tooth(side * w, 0.0, z, k === 4 ? 0.55 : 0.3, false));
  }
  head.add(new THREE.Mesh(mergeGeometries(upper), toothMat));

  const jaw = new THREE.Group();
  jaw.position.set(0, -0.1, -0.55);
  head.add(jaw);
  const jawG = new THREE.ConeGeometry(0.46, 2.4, 6);
  jawG.rotateX(-Math.PI / 2);
  jawG.scale(1, 0.4, 1);
  jawG.translate(0, -0.14, -1.15);
  jaw.add(new THREE.Mesh(paint(jawG, (_x, y) => (y > -0.1 ? C.mouth : C.belly)), skinMat));
  const lower: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 4; k++) {
    const z = -1.05 - k * 0.33, w = 0.33 * (1 - k * 0.17);
    for (const side of [-1, 1]) lower.push(tooth(side * w, -0.08, z, 0.26, true));
  }
  jaw.add(new THREE.Mesh(mergeGeometries(lower), toothMat));
  const barbels: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    const g = new THREE.ConeGeometry(0.07, 2.6, 4);
    g.rotateX(-Math.PI / 2);
    g.translate(0, 0, 1.3);
    const b = new THREE.Mesh(paint(g, (_x, _y, z) => tmp.copy(C.belly).lerp(C.coral, clamp01(z / 2.6)).clone()), frillMat);
    b.position.set(side * 0.3, -0.25, -1.3);
    jaw.add(b);
    barbels.push(b);
  }

  // The hood: two side fans and a crown fan, folded along the neck until it rears.
  const fans: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const fan = new THREE.Group();
    fan.add(new THREE.Mesh(fanGeometry(5, 1.15, 2.7, 1.9, false), frillMat));
    fan.position.set(side * 0.5, 0.0, 0.0);
    head.add(fan);
    fans.push(fan);
  }
  const crown = new THREE.Group();
  crown.add(new THREE.Mesh(fanGeometry(5, 0.95, 2.5, 1.75, true), frillMat));
  crown.position.set(0, 0.42, 0.0);
  head.add(crown);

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
    barbels[0].rotation.set(-0.25 - sway, -0.25, 0);
    barbels[1].rotation.set(-0.25 - sway * 0.8, 0.25, 0);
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
