/**
 * Hushveil, the Ink Abbot: a cuttlefish the size of a brig that keeps a silent vigil in
 * the deep water off Lantern Cay. A dark cowl of skin hoods its head, hung with little
 * shrine lamps it has stolen from the cay; two great golden eyes look out from under it.
 * It faces -Z (arms forward), with the mantle trailing behind.
 */
import * as THREE from 'three';
import { paint } from '../creatures';
import { toonMaterial } from '../../render/materials';
import type { MonsterInfo, MonsterModule, MonsterPose, MonsterRig } from './types';

const info: MonsterInfo = {
  id: 'hushveil',
  name: 'Hushveil',
  title: 'the Ink Abbot',
  blurb:
    'A hooded cuttlefish as long as a brig, banded like a monk\'s stole and hung with shrine lamps taken from Lantern Cay. ' +
    'The keepers say it came the night the cay\'s bell sank, and has not made a sound since.',
  habitat: 'Mid-water in the deep east of Lantern Cay; it follows divers up and down',
  depth: [4, 24],
  length: 13,
  hp: 36,
  party: 3,
  attacks: [
    {
      name: 'Ink Shroud',
      tell: 'Its bands drain to black, the mantle swells like a bellows and the shrine lamps gutter for a long second.',
      effect: 'A cloud of stinging ink 12 m across hangs for three seconds: it bites with every breath and blinds anyone inside. Swim straight out. Spent afterwards, it hangs helpless for 2.5 s.',
    },
    {
      name: 'Votive Grasp',
      tell: 'The two long arms rear back over the hood and their hooks flash gold.',
      effect: 'Both arms snap shut on where you were when it wound up: heavy damage within 3.5 m. Keep moving sideways.',
    },
    {
      name: 'Hood Bolt',
      tell: 'It folds its arms to a point, flattens its fins and its eyes narrow to slits.',
      effect: 'It jets straight through where you were, well past you. Dive under or over its line.',
    },
  ],
  weakPoint:
    'It has no armour, but it never stays still: the only safe time to strike is the 2.5 s after an Ink Shroud, when it hangs spent and every hit counts double. ' +
    'One sailor baits the shroud from close in and swims clear while the others wait at the edge of the cloud.',
  loot: [
    { id: 'abbotseye', name: "Abbot's eye", value: 360, blurb: 'A golden lens the size of a dinner plate. It still follows you round the room.' },
    { id: 'inkpearl', name: 'Ink pearl', value: 130, blurb: 'A black pearl from its ink sac. Scribes say one will fill a library.' },
    { id: 'votivehook', name: 'Votive hook', value: 55, blurb: 'A brass-bright hook from a feeding arm, shaped like a shrine lamp bracket.' },
  ],
};

const TAU = Math.PI * 2;
const ARMS = 8, ARM_SEGS = 7, ARM_SEG = 0.62;
const FEED_SEGS = 10, FEED_SEG = 0.72;
const FINS = 11;
const LAMPS = 5;
const BLOBS = 16;

function hash(x: number, y: number, z: number): number {
  const v = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
  return v - Math.floor(v);
}

/** Flat-shade a geometry with one colour per triangle, chosen from the triangle's centre. */
function faces(g: THREE.BufferGeometry, fn: (x: number, y: number, z: number, out: THREE.Color) => void): THREE.BufferGeometry {
  const geo = paint(g, new THREE.Color('#ffffff'));
  const pos = geo.getAttribute('position'), col = geo.getAttribute('color') as THREE.BufferAttribute;
  const c = new THREE.Color();
  for (let k = 0; k < pos.count; k += 3) {
    fn((pos.getX(k) + pos.getX(k + 1) + pos.getX(k + 2)) / 3, (pos.getY(k) + pos.getY(k + 1) + pos.getY(k + 2)) / 3, (pos.getZ(k) + pos.getZ(k + 1) + pos.getZ(k + 2)) / 3, c);
    for (let j = 0; j < 3; j++) col.setXYZ(k + j, c.r, c.g, c.b);
  }
  return geo;
}

interface Chain { base: THREE.Group; joints: THREE.Group[]; phase: number }

function build(): MonsterRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  let seed = 31;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

  // ── materials ──
  const skinMat = toonMaterial({ vertexColors: true });
  const finMat = toonMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.9 });
  const eyeMat = new THREE.MeshBasicMaterial({ color: '#ffc94a' });
  const pupilMat = new THREE.MeshBasicMaterial({ color: '#120a1e' });
  const lampMat = new THREE.MeshBasicMaterial({ color: '#ffd27a' });
  const spotMat = new THREE.MeshBasicMaterial({ color: '#6ff0e0' });
  const ironMat = toonMaterial({ color: '#2a2630' });
  const hookMat = new THREE.MeshBasicMaterial({ color: '#f0c648' });
  const inkMat = new THREE.MeshBasicMaterial({ color: '#07050f', transparent: true, opacity: 0, depthWrite: false });

  const ink = new THREE.Color('#2a1e48'), plum = new THREE.Color('#5c3684'), violet = new THREE.Color('#8f62c4');
  const stole = new THREE.Color('#d8c7a0'), belly = new THREE.Color('#e9dcc4'), rust = new THREE.Color('#a8563a');
  const cowlA = new THREE.Color('#2c2250'), cowlB = new THREE.Color('#3d2c66'), gold = new THREE.Color('#c8a24a');

  // ── mantle: a long flattened body, banded like a stole, pale underneath ──
  const mantleGeo = new THREE.SphereGeometry(1, 14, 9);
  mantleGeo.scale(2.3, 1.45, 4.4);
  // Taper the tail to a blunt point.
  {
    const p = mantleGeo.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const z = p.getZ(i);
      if (z > 0) { const k = 1 - 0.55 * (z / 4.4) ** 2; p.setX(i, p.getX(i) * k); p.setY(i, p.getY(i) * k); }
    }
  }
  const mantle = new THREE.Mesh(faces(mantleGeo, (x, y, z, c) => {
    if (y < -0.55) { c.copy(belly).multiplyScalar(0.9 + hash(x, y, z) * 0.12); return; }
    const band = Math.floor((z + 4.4 + Math.sin(x * 1.3) * 0.5) / 0.95);
    if (band % 3 === 0) c.copy(stole); else c.copy(band % 3 === 1 ? plum : violet);
    if (y > 1.0 && Math.abs(x) < 0.5) c.lerp(rust, 0.55);
    c.multiplyScalar(0.88 + hash(x, y, z) * 0.2);
  }), skinMat);
  mantle.position.z = 2.6;
  body.add(mantle);

  // A row of cold lights down each flank.
  const spotGeo = new THREE.OctahedronGeometry(0.16, 0);
  for (const sx of [-1, 1]) for (let i = 0; i < 7; i++) {
    const z = 0.2 + i * 0.85, t = (z - 2.6) / 4.4, w = 2.3 * Math.sqrt(Math.max(0, 1 - t * t)) * (t > 0 ? 1 - 0.55 * t * t : 1);
    const m = new THREE.Mesh(spotGeo, spotMat);
    m.position.set(sx * w * 0.93, 0.42, z);
    body.add(m);
  }

  // ── fins: a skirt of plates down each side that ripples as it swims ──
  const fins: { pivot: THREE.Group; side: number; k: number }[] = [];
  for (const sx of [-1, 1]) for (let i = 0; i < FINS; i++) {
    const z = -0.9 + i * 0.72, t = (z - 2.6) / 4.4;
    const w = 2.3 * Math.sqrt(Math.max(0, 1 - t * t)) * (t > 0 ? 1 - 0.55 * t * t : 1);
    const len = 1.15 * Math.sin(((i + 0.5) / FINS) * Math.PI) + 0.35;
    const g = new THREE.BoxGeometry(len, 0.05, 0.78);
    g.translate(len / 2, 0, 0);
    const mesh = new THREE.Mesh(faces(g, (x, _y, _z, c) => { c.copy(violet).lerp(stole, Math.min(1, x / len) * 0.8); }), finMat);
    const pivot = new THREE.Group();
    pivot.position.set(sx * (w - 0.08), -0.1, z);
    pivot.rotation.y = sx < 0 ? Math.PI : 0;
    pivot.add(mesh);
    body.add(pivot);
    fins.push({ pivot, side: sx, k: i });
  }

  // ── head, eyes and the cowl ──
  const head = new THREE.Group();
  head.position.z = -1.9;
  body.add(head);
  const headGeo = new THREE.SphereGeometry(1, 10, 7);
  headGeo.scale(1.55, 1.2, 1.5);
  head.add(new THREE.Mesh(faces(headGeo, (x, y, z, c) => { c.copy(y < -0.4 ? belly : plum).multiplyScalar(0.85 + hash(x, y, z) * 0.2); }), skinMat));
  const eyes: THREE.Group[] = [];
  for (const sx of [-1, 1]) {
    const eye = new THREE.Group();
    eye.position.set(sx * 1.42, -0.12, -0.35);
    eye.rotation.y = sx * 1.25;
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.72, 10, 8), eyeMat);
    ball.scale.set(1, 1, 0.5);
    eye.add(ball);
    // The cuttlefish's W-shaped pupil.
    const lid = new THREE.Group();
    for (const [px, py, rz] of [[-0.3, 0.02, 0.5], [-0.1, -0.06, -0.5], [0.1, -0.06, 0.5], [0.3, 0.02, -0.5]] as const) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.12, 0.06), pupilMat);
      bar.position.set(px * 1.15, py, -0.36);
      bar.rotation.z = rz;
      lid.add(bar);
    }
    eye.add(lid);
    head.add(eye);
    eyes.push(lid);
  }
  // The cowl: a hood of dark skin flaring forward round the head, trimmed in old gold.
  const cowlPts = [[1.35, -1.5], [1.9, -0.6], [2.25, 0.5], [2.35, 1.3], [2.2, 1.9]].map(([r, y]) => new THREE.Vector2(r, y));
  const cowlGeo = new THREE.LatheGeometry(cowlPts, 10, -Math.PI * 0.45, Math.PI * 0.9);
  cowlGeo.rotateX(-Math.PI / 2);
  const cowlMat = toonMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const cowl = new THREE.Mesh(faces(cowlGeo, (x, y, z, c) => {
    if (z < -1.62) c.copy(gold); else c.copy(Math.floor((Math.atan2(x, y) + TAU) * 3) % 2 ? cowlA : cowlB);
    c.multiplyScalar(0.9 + hash(x, y, z) * 0.15);
  }), cowlMat);
  cowl.position.z = 1.1;
  cowl.scale.set(1, 0.82, 1);
  head.add(cowl);

  // Shrine lamps hung from the rim of the cowl.
  const lamps: THREE.Group[] = [];
  for (let i = 0; i < LAMPS; i++) {
    const a = -Math.PI * 0.4 + (i / (LAMPS - 1)) * Math.PI * 0.8;
    const g = new THREE.Group();
    g.position.set(Math.sin(a) * 2.2, Math.cos(a) * 2.2 * 0.82, -0.8);
    const chain = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.5, 0.04), ironMat);
    chain.position.y = -0.25;
    const cage = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, 0.3), ironMat);
    cage.position.y = -0.5;
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.3, 0.24), lampMat);
    glass.position.y = -0.7;
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.06, 0.3), ironMat);
    foot.position.y = -0.88;
    g.add(chain, cage, glass, foot);
    head.add(g);
    lamps.push(g);
  }

  // ── arms: eight short ones round the beak, and two long feeding arms with hooks ──
  const armCol = (x: number, y: number, z: number, c: THREE.Color) => { c.copy(y < 0 ? belly : Math.floor(-z / 0.3) % 2 ? plum : ink).multiplyScalar(0.9 + hash(x, y, z) * 0.15); };
  const chainOf = (segs: number, seg: number, r0: number, r1: number, parent: THREE.Object3D): Chain => {
    const base = new THREE.Group();
    parent.add(base);
    const joints: THREE.Group[] = [];
    let at: THREE.Object3D = base;
    for (let i = 0; i < segs; i++) {
      const j = new THREE.Group();
      if (i) j.position.z = -seg;
      const ra = r0 + (r1 - r0) * (i / segs), rb = r0 + (r1 - r0) * ((i + 1) / segs);
      const g = new THREE.CylinderGeometry(rb, ra, seg * 1.04, 6, 1);
      g.rotateX(-Math.PI / 2);
      g.translate(0, 0, -seg / 2);
      j.add(new THREE.Mesh(faces(g, armCol), skinMat));
      at.add(j);
      joints.push(j);
      at = j;
    }
    return { base, joints, phase: rnd() * TAU };
  };
  const arms: (Chain & { ang: number })[] = [];
  for (let i = 0; i < ARMS; i++) {
    const ang = (i / ARMS) * TAU + TAU / 16;
    const c = chainOf(ARM_SEGS, ARM_SEG, 0.36, 0.06, head);
    c.base.position.set(Math.cos(ang) * 0.7, Math.sin(ang) * 0.55 - 0.1, -1.25);
    arms.push({ ...c, ang });
  }
  const feeders: (Chain & { side: number; club: THREE.Group })[] = [];
  for (const sx of [-1, 1]) {
    const c = chainOf(FEED_SEGS, FEED_SEG, 0.2, 0.1, head);
    c.base.position.set(sx * 0.35, -0.2, -1.2);
    const club = new THREE.Group();
    club.position.z = -FEED_SEG;
    const pad = new THREE.Mesh(faces(new THREE.SphereGeometry(0.42, 7, 5), (x, y, z, col) => { col.copy(y < 0 ? belly : rust).multiplyScalar(0.9 + hash(x, y, z) * 0.15); }), skinMat);
    pad.scale.set(1, 0.45, 1.7);
    pad.position.z = -0.5;
    club.add(pad);
    for (let h = 0; h < 3; h++) {
      const hook = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.42, 4), hookMat);
      hook.position.set(0, -0.26, -0.15 - h * 0.34);
      hook.rotation.x = Math.PI + 0.5;
      club.add(hook);
    }
    c.joints[c.joints.length - 1].add(club);
    feeders.push({ ...c, side: sx, club });
  }

  // ── the ink: a knot of black blobs that swells into a cloud ──
  const cloud = new THREE.Group();
  root.add(cloud);
  const blobGeo = new THREE.IcosahedronGeometry(1, 0);
  const blobs: { mesh: THREE.Mesh; dir: THREE.Vector3; size: number; spin: number }[] = [];
  for (let i = 0; i < BLOBS; i++) {
    const dir = new THREE.Vector3(rnd() * 2 - 1, (rnd() * 2 - 1) * 0.7, rnd() * 2 - 1).normalize().multiplyScalar(0.35 + rnd() * 0.65);
    const mesh = new THREE.Mesh(blobGeo, inkMat);
    mesh.visible = false;
    cloud.add(mesh);
    blobs.push({ mesh, dir, size: 0.28 + rnd() * 0.22, spin: rnd() * 2 - 1 });
  }

  // ── animation state ──
  const s = { swim: 0, dark: 0, swell: 0, rear: 0, reach: 0, fold: 0, flash: 0, limp: 0, roll: 0, sink: 0, squint: 0, ink: 0, inkT: 0 };
  const approach = (a: number, b: number, k: number) => a + (b - a) * k;
  const white = new THREE.Color('#ffffff'), lampOn = new THREE.Color('#ffd27a'), lampDim = new THREE.Color('#5a3a1e');
  const eyeOn = new THREE.Color('#ffc94a'), eyeHot = new THREE.Color('#fff2b0'), spotOn = new THREE.Color('#6ff0e0'), spotOff = new THREE.Color('#12303a');
  const tmp = new THREE.Color();

  function animate(dt: number, time: number, pose: MonsterPose, poseTime: number, attack = ''): void {
    let rate = 5, swimSpeed = 1.6;
    let tDark = 0, tSwell = 0, tRear = 0, tReach = 0, tFold = 0, tLimp = 0, tRoll = 0, tSink = 0, tSquint = 0, tInk = 0;
    let shake = 0, flash = 0;
    if (pose === 'move') {
      swimSpeed = 3.4; tFold = 0.25;
    } else if (pose === 'tell') {
      const p = Math.min(1, poseTime / 0.9);
      rate = 7; swimSpeed = 0.6;
      if (attack === 'grasp') { tRear = p; tSquint = 0.3; }
      else if (attack === 'bolt') { tFold = 1; tSquint = 1; tSwell = 0.35 * p; }
      else { tDark = p; tSwell = p; shake = 0.05 * p; }
    } else if (pose === 'attack') {
      rate = 14;
      if (attack === 'grasp') { tReach = 1; }
      else if (attack === 'bolt') { tFold = 1; tSquint = 1; swimSpeed = 9; }
      else { tDark = 1; tSwell = -0.35; tInk = 1; swimSpeed = 0.4; }
    } else if (pose === 'hurt') {
      const h = Math.exp(-poseTime * 4);
      rate = 10; swimSpeed = 0.5;
      flash = h * 0.6; shake = 0.1 * h; tLimp = 0.6; tDark = 0.35; tSwell = -0.2;
    } else if (pose === 'dead') {
      rate = 2; swimSpeed = 0;
      tLimp = 1; tRoll = 1; tDark = 0.6; tSwell = -0.3;
      tSink = -Math.min(poseTime * 0.9, 5);
    }

    const k = 1 - Math.exp(-dt * rate);
    s.swim += dt * swimSpeed;
    s.dark = approach(s.dark, tDark, k);
    s.swell = approach(s.swell, tSwell, k);
    s.rear = approach(s.rear, tRear, k);
    s.reach = approach(s.reach, tReach, 1 - Math.exp(-dt * 22));
    s.fold = approach(s.fold, tFold, k);
    s.limp = approach(s.limp, tLimp, k);
    s.roll = approach(s.roll, tRoll, 1 - Math.exp(-dt * 1.2));
    s.sink = approach(s.sink, tSink, k);
    s.squint = approach(s.squint, tSquint, k);
    s.flash = approach(s.flash, flash, 1 - Math.exp(-dt * 18));

    // Body: a slow breath, the swell before the ink, a shudder when struck.
    const breath = Math.sin(time * 1.7) * 0.03;
    const sw = 1 + s.swell * 0.22 + breath;
    mantle.scale.set(sw, sw, 1 - s.swell * 0.06);
    body.position.set(Math.sin(time * 41) * shake, s.sink + Math.sin(time * 0.9) * 0.25 * (1 - s.limp) + Math.cos(time * 37) * shake, 0);
    body.rotation.set(Math.sin(time * 0.7) * 0.05 * (1 - s.limp), 0, s.roll * 2.6 + Math.sin(time * 0.5) * 0.04);

    // Skin: the bands drain toward black for the ink; a white flash when struck.
    tmp.copy(white).multiplyScalar(1 - s.dark * 0.78);
    skinMat.color.copy(tmp);
    finMat.color.copy(tmp);
    skinMat.emissive.setScalar(s.flash * 0.7);
    lampMat.color.copy(lampOn).lerp(lampDim, Math.min(1, s.dark + s.limp)).multiplyScalar(0.9 + 0.1 * Math.sin(time * 9));
    eyeMat.color.copy(eyeOn).lerp(eyeHot, Math.max(s.rear, s.reach, s.squint * 0.5)).multiplyScalar(1 - s.limp * 0.7);
    spotMat.color.copy(spotOn).lerp(spotOff, Math.min(1, s.dark + s.limp)).multiplyScalar(0.75 + 0.25 * Math.sin(time * 3.1));
    hookMat.color.set('#f0c648').lerp(white, s.rear * (0.5 + 0.5 * Math.sin(time * 30)));

    // Fins ripple from head to tail; flattened to the body when it bolts.
    for (const f of fins) {
      const wave = Math.sin(s.swim * 2.2 - f.k * 0.75) * 0.5 * (1 - s.fold * 0.85) * (1 - s.limp);
      f.pivot.rotation.z = wave - s.fold * 0.9 - s.limp * 0.7;
    }

    // Eyes narrow to slits.
    for (const e of eyes) e.scale.set(1, 1 + s.squint * 1.6, 1);
    // Lamps swing on their chains.
    lamps.forEach((l, i) => { l.rotation.x = 0.25 + Math.sin(time * 1.6 + i) * 0.18 + s.fold * 0.9; l.rotation.z = Math.sin(time * 1.1 + i * 2) * 0.12; });

    // Short arms: a loose, curling fan; folded to a point for the bolt; slack when spent.
    for (const a of arms) {
      const out = 0.26 * (1 - s.fold) + 0.05;
      a.base.rotation.set(Math.sin(a.ang) * out, -Math.cos(a.ang) * out, 0);
      a.joints.forEach((j, i) => {
        if (!i) return;
        const w = Math.sin(time * 1.8 + a.phase + i * 0.7) * 0.16 * (1 - s.fold) * (1 - s.limp);
        const curl = 0.1 * (1 - s.fold) + s.limp * 0.22 + s.rear * 0.12;
        j.rotation.set(Math.sin(a.ang) * (curl + w), -Math.cos(a.ang) * (curl + w), 0);
      });
    }
    // Feeding arms: coiled back under the hood, reared over it for the tell, shot straight out to strike.
    for (const f of feeders) {
      const coil = (1 - s.reach) * (1 - s.rear * 0.6);
      f.base.rotation.set(s.rear * 1.15 * (1 - s.reach) - 0.25 * coil - s.limp * 0.5, f.side * (0.12 + 0.2 * s.rear) * (1 - s.reach), 0);
      f.base.scale.z = 0.55 + s.reach * 0.75 + s.rear * 0.15;
      f.joints.forEach((j, i) => {
        if (!i) return;
        const w = Math.sin(time * 2.1 + f.phase + i * 0.6) * 0.07 * (1 - s.reach);
        j.rotation.set(-coil * 0.42 * (i < 5 ? 1 : -0.6) + w - s.limp * 0.12, f.side * w, 0);
      });
      f.club.rotation.x = 0.6 * s.rear - 0.4 * s.reach;
    }

    // The ink cloud billows out over half a second, hangs, then thins.
    if (tInk) s.inkT = Math.min(3.4, s.inkT + dt); else s.inkT = s.inkT > 0 ? s.inkT + dt : 0;
    if (s.inkT > 5) s.inkT = 0;
    const grow = s.inkT > 0 ? 1 - Math.exp(-s.inkT * 3.5) : 0;
    const fade = s.inkT > 3 ? Math.max(0, 1 - (s.inkT - 3) / 2) : 1;
    inkMat.opacity = 0.82 * fade * Math.min(1, s.inkT * 4);
    for (const b of blobs) {
      b.mesh.visible = s.inkT > 0 && fade > 0.01;
      if (!b.mesh.visible) continue;
      b.mesh.position.copy(b.dir).multiplyScalar(11 * grow);
      b.mesh.scale.setScalar(Math.max(0.01, 12 * b.size * grow));
      b.mesh.rotation.set(time * 0.3 * b.spin, time * 0.2 * b.spin, 0);
    }
    cloud.position.y = s.sink;
  }

  animate(0, 0, 'idle', 0);
  return { root, radius: 4.5, animate };
}

const hushveil: MonsterModule = { info, build };
export default hushveil;
