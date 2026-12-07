/**
 * Knellbloom, the Drowned Bell: a vast drifting bell-jelly that hangs over reefs and wrecks.
 * Its heart is the bell's clapper, a glowing core shut inside a bud of petals beneath the bell.
 * Four knotted bell-ropes hold the bud closed; cut them together and the heart drops open.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { paint } from '../creatures';
import { toonMaterial } from '../../render/materials';
import type { MonsterInfo, MonsterModule, MonsterPose, MonsterRig } from './types';

const info: MonsterInfo = {
  id: 'knellbloom',
  name: 'Knellbloom',
  title: 'the Drowned Bell',
  blurb:
    'A bell of living glass as wide as a sloop, hung with stinging chimes. Wreck-divers say it tolls for whoever swims beneath it. ' +
    'Its heart is the clapper: a lantern-core sealed in a bud of petals, held shut by four knotted bell-ropes.',
  habitat: 'Hangs in mid-water over reefs and wreck sites, drifting slowly with the current',
  depth: [10, 30],
  length: 16,
  hp: 28,
  party: 3,
  attacks: [
    {
      name: 'The Toll',
      tell: 'The bell clenches tall and narrow, flushes from sea-blue to hot rose, and every chime-tendril is hauled up around the rim like a crown of hooks while a rising hum builds for a full second.',
      effect: 'The bell slams open and a stinging ring bursts outward to 15 m: 2 damage and a 3 s slow. Dive below the rim line or get behind a wreck. The heart is bared for the 2 s after.',
    },
    {
      name: 'Reaping Chimes',
      tell: 'The tendrils fan out flat like wheel spokes and their beads strobe red before the whole skirt begins to turn.',
      effect: 'A spinning sweep at bell height out to 14 m: 1 damage per touch and a snare that a crewmate must cut. Safe directly under the bell, right beside the heart.',
    },
    {
      name: 'Seedfall',
      tell: 'The pale brood-buds on the crown swell and blink one after another, like bubbles rising.',
      effect: 'Sheds 3–5 chimelings: palm-sized drifters that home slowly on divers and burst for 1 damage. One harpoon pops each; popped next to a bell-rope knot they scorch it.',
    },
  ],
  weakPoint:
    'The Clapper Heart, the glowing core in the bud under the bell, is the only place it truly bleeds (triple damage; the bell itself takes 1 per hit). ' +
    'Four thick bell-ropes with lime-glowing knots hold the bud shut. Each knot takes 2 hits to sever and regrows after 12 s, so the party must split up and cut all four inside one window; ' +
    'the petals then flop open for 10 s while one diver goes in under the rim for the heart. A lone diver only gets the brief opening after each Toll.',
  loot: [
    { id: 'knellheart', name: 'Knellheart', value: 320, blurb: 'The clapper-core, still warm and faintly ringing. Lamp-makers and admirals bid against each other for one.' },
    { id: 'bellglass', name: 'Bellglass shard', value: 110, blurb: 'A plate of the living bell, clear as bottle-glass and tougher than horn.' },
    { id: 'chimeknot', name: 'Chime-knot', value: 45, blurb: 'A severed bell-rope knot. It glows lime for a week and stings for longer.' },
  ],
};

const TAU = Math.PI * 2;
const SECTORS = 12;
const RIM_R = 5;
const RIM_Y = -0.5;
const LONG_N = 8, LONG_SEGS = 9, LONG_LEN = 1.6;
const ROPE_N = 4, ROPE_SEGS = 7, ROPE_LEN = 1.5;
const PETALS = 6;

/** Flat-shade a geometry with one colour per triangle, chosen from the triangle's centre. */
function paintFaces(g: THREE.BufferGeometry, fn: (x: number, y: number, z: number, out: THREE.Color) => void): THREE.BufferGeometry {
  const geo = paint(g, new THREE.Color('#ffffff'));
  const pos = geo.getAttribute('position');
  const col = geo.getAttribute('color') as THREE.BufferAttribute;
  const c = new THREE.Color();
  for (let k = 0; k < pos.count; k += 3) {
    fn((pos.getX(k) + pos.getX(k + 1) + pos.getX(k + 2)) / 3, (pos.getY(k) + pos.getY(k + 1) + pos.getY(k + 2)) / 3, (pos.getZ(k) + pos.getZ(k + 1) + pos.getZ(k + 2)) / 3, c);
    for (let j = 0; j < 3; j++) col.setXYZ(k + j, c.r, c.g, c.b);
  }
  return geo;
}

function triGeometry(verts: number[][], tris: number[][]): THREE.BufferGeometry {
  const arr: number[] = [];
  for (const t of tris) for (const i of t) arr.push(verts[i][0], verts[i][1], verts[i][2]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  return g;
}

interface Chain { base: THREE.Group; joints: THREE.Group[]; phase: number; angle: number; radius: number }

function build(): MonsterRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // ── materials ──
  const bellMat = toonMaterial({ vertexColors: true, transparent: true, opacity: 0.8, side: THREE.DoubleSide });
  const fleshMat = toonMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const glowMat = new THREE.MeshBasicMaterial({ color: '#7ff6ff' });
  const knotMat = new THREE.MeshBasicMaterial({ color: '#d4ff4f' });
  const coreMat = new THREE.MeshBasicMaterial({ color: '#ffb347' });
  const ringMat = new THREE.MeshBasicMaterial({ color: '#ffd0e0', transparent: true, opacity: 0, depthWrite: false });

  const deep = new THREE.Color('#2a3f9a'), mid = new THREE.Color('#3f86c9'), pale = new THREE.Color('#9be8e0');
  const plum = new THREE.Color('#5b2a6e'), rose = new THREE.Color('#d9799c'), bone = new THREE.Color('#f1dcc9');

  // ── the bell: a faceted dome in alternating glass panels ──
  const crown = new THREE.Group();
  body.add(crown);
  const profile = [[RIM_R, RIM_Y], [4.75, 0.7], [3.7, 1.95], [2.1, 2.75], [0.001, 3.05]].map(([r, y]) => new THREE.Vector2(r, y));
  const domeG = paintFaces(new THREE.LatheGeometry(profile, SECTORS), (x, y, z, c) => {
    const s = Math.floor(((Math.atan2(x, z) + TAU) % TAU) / (TAU / SECTORS));
    const t = THREE.MathUtils.clamp((2.9 - y) / 3.4, 0, 1);
    c.copy(s % 2 ? deep : mid).lerp(pale, t * t * 0.75);
    if (y > 2.8) c.copy(rose).lerp(bone, 0.3);
  });
  crown.add(new THREE.Mesh(domeG, bellMat));

  // Inner lining, seen through the glass and from below.
  const liningProfile = [[3.7, -0.2], [3.3, 1.0], [1.9, 1.9], [0.001, 2.25]].map(([r, y]) => new THREE.Vector2(r, y));
  const liningG = paintFaces(new THREE.LatheGeometry(liningProfile, SECTORS), (x, y, z, c) => {
    const s = Math.floor(((Math.atan2(x, z) + TAU) % TAU) / (TAU / SECTORS) + 0.5);
    c.copy(s % 2 ? plum : rose).lerp(bone, y < 0.5 ? 0.35 : 0);
  });
  crown.add(new THREE.Mesh(liningG, fleshMat));

  // Brood-buds riding the crown (they become chimelings).
  const budParts: THREE.BufferGeometry[] = [];
  const budTips: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 6; k++) {
    const a = (k + 0.5) * (TAU / 6);
    const r = k % 2 ? 2.9 : 1.9, y = k % 2 ? 2.4 : 2.85, s = k % 2 ? 0.62 : 0.48;
    const g = new THREE.IcosahedronGeometry(s, 0);
    g.scale(1, 0.8, 1);
    g.rotateY(k * 1.3);
    g.translate(Math.sin(a) * r, y, Math.cos(a) * r);
    budParts.push(paint(g, (_x, py) => (py > y + s * 0.2 ? bone : rose)));
    const tip = new THREE.OctahedronGeometry(s * 0.3, 0);
    tip.translate(Math.sin(a) * r, y + s * 0.85, Math.cos(a) * r);
    budTips.push(tip);
  }
  crown.add(new THREE.Mesh(mergeGeometries(budParts), fleshMat));
  crown.add(new THREE.Mesh(mergeGeometries(budTips), glowMat));

  // ── lappets: hinged glass petals round the rim, with a lamp at every joint ──
  const hw = RIM_R * Math.sin(Math.PI / SECTORS) * 0.97;
  const lappetBase = triGeometry(
    [[-hw, 0, 0], [hw, 0, 0], [hw * 0.8, -1.6, 0.1], [0, -3.1, 0], [-hw * 0.8, -1.6, 0.1], [0, -1.2, 0.5]],
    [[0, 5, 1], [1, 5, 2], [2, 5, 3], [3, 5, 4], [4, 5, 0]],
  );
  const lappetGs = [0, 1].map((odd) => paintFaces(lappetBase.clone(), (_x, y, _z, c) => {
    c.copy(odd ? deep : mid).lerp(pale, THREE.MathUtils.clamp(-y / 1.9, 0.25, 1));
  }));
  const lampG = new THREE.OctahedronGeometry(0.3, 0);
  lampG.scale(1, 1.5, 1);
  const lappetPivots: THREE.Group[] = [];
  const lappetHinges: THREE.Group[] = [];
  const lamps: THREE.Mesh[] = [];
  const rimMid = RIM_R * Math.cos(Math.PI / SECTORS);
  for (let k = 0; k < SECTORS; k++) {
    const pivot = new THREE.Group();
    pivot.rotation.y = (k + 0.5) * (TAU / SECTORS);
    const hinge = new THREE.Group();
    hinge.add(new THREE.Mesh(lappetGs[k % 2], bellMat));
    pivot.add(hinge);
    body.add(pivot);
    lappetPivots.push(pivot);
    lappetHinges.push(hinge);
    const lamp = new THREE.Mesh(lampG, glowMat);
    body.add(lamp);
    lamps.push(lamp);
  }

  // ── chains: long stinging chimes and the four knotted bell-ropes ──
  const segG = paint(new THREE.CylinderGeometry(0.2, 0.15, 1, 4, 1).translate(0, -0.5, 0), (_x, y) => (y > -0.25 ? rose : plum));
  const ropeG = paint(new THREE.CylinderGeometry(0.34, 0.34, 1, 5, 1).translate(0, -0.5, 0), (_x, y) => (y > -0.33 ? bone : y > -0.66 ? plum : rose));
  const beadG = new THREE.OctahedronGeometry(0.26, 0);
  const stingG = new THREE.ConeGeometry(0.22, 1.1, 4).rotateX(Math.PI).translate(0, -0.55, 0);
  const knotG = new THREE.IcosahedronGeometry(0.62, 0);
  const tasselG = paint(new THREE.ConeGeometry(0.5, 1.3, 5).translate(0, -0.65, 0), (_x, y) => (y > -0.5 ? bone : rose));

  function chain(n: number, len: number, geo: THREE.BufferGeometry, angle: number, radius: number, taper: number): Chain {
    const base = new THREE.Group();
    base.rotation.y = angle;
    body.add(base);
    const joints: THREE.Group[] = [];
    let parent: THREE.Object3D = base;
    for (let j = 0; j < n; j++) {
      const joint = new THREE.Group();
      if (j > 0) joint.position.y = -len;
      const w = 1 - (j / n) * taper;
      const m = new THREE.Mesh(geo, fleshMat);
      m.scale.set(w, len, w);
      joint.add(m);
      parent.add(joint);
      joints.push(joint);
      parent = joint;
    }
    return { base, joints, phase: angle * 2.7 + radius, angle, radius };
  }

  const longs: Chain[] = [];
  for (let k = 0; k < LONG_N; k++) {
    const c = chain(LONG_SEGS, LONG_LEN, segG, k * (TAU / LONG_N) + TAU / 24, 4.35, 0.6);
    for (let j = 2; j < LONG_SEGS; j += 2) c.joints[j].add(new THREE.Mesh(beadG, glowMat));
    const sting = new THREE.Mesh(stingG, glowMat);
    sting.position.y = -LONG_LEN;
    c.joints[LONG_SEGS - 1].add(sting);
    longs.push(c);
  }
  const ropes: Chain[] = [];
  for (let k = 0; k < ROPE_N; k++) {
    const c = chain(ROPE_SEGS, ROPE_LEN, ropeG, k * (TAU / ROPE_N) + TAU / 8, 2.7, 0.25);
    c.joints[5].add(new THREE.Mesh(knotG, knotMat));
    const tassel = new THREE.Mesh(tasselG, fleshMat);
    tassel.position.y = -ROPE_LEN;
    c.joints[ROPE_SEGS - 1].add(tassel);
    ropes.push(c);
  }

  // ── the Clapper Heart: a core in a bud of petals on a stalk ──
  const stalkG = paint(new THREE.CylinderGeometry(0.42, 0.28, 5.8, 5, 1).translate(0, -0.7, 0), plum);
  body.add(new THREE.Mesh(stalkG, fleshMat));
  const bud = new THREE.Group();
  bud.position.y = -3.6;
  body.add(bud);
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 0), coreMat);
  core.position.y = -1.45;
  bud.add(core);
  const petalBase = triGeometry(
    [[0, 0.1, 0.15], [-0.6, -1.3, 1.2], [0.6, -1.3, 1.2], [0, -1.2, 1.5], [0, -3.0, 0.1]],
    [[0, 1, 3], [0, 3, 2], [1, 4, 3], [3, 4, 2]],
  );
  const petalG = paintFaces(petalBase, (x, y, _z, c) => { c.copy(y > -1 ? plum : rose).lerp(bone, x > 0 ? 0.3 : 0); });
  const petals: THREE.Group[] = [];
  for (let k = 0; k < PETALS; k++) {
    const pivot = new THREE.Group();
    pivot.rotation.y = k * (TAU / PETALS);
    const hinge = new THREE.Group();
    hinge.add(new THREE.Mesh(petalG, fleshMat));
    pivot.add(hinge);
    bud.add(pivot);
    petals.push(hinge);
  }

  // The Toll's shock ring.
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.05, 4, 28).rotateX(Math.PI / 2), ringMat);
  ring.scale.setScalar(0.01);
  ring.position.y = RIM_Y;
  ring.visible = false;
  root.add(ring);

  // ── animation state (smoothed towards per-pose targets) ──
  const s = { clench: 0, hot: 0, open: 0, raise: 0, spread: 0, limp: 0, fade: 0, tilt: 0, roll: 0, sink: 0, spin: 0, phase: 0 };
  const cCool = new THREE.Color('#7ff6ff'), cHot = new THREE.Color('#ff2f6a'), cDead = new THREE.Color('#33424a');
  const cCore = new THREE.Color('#ffab3d'), cCoreHot = new THREE.Color('#fff7d6'), cCoreDead = new THREE.Color('#4a2f3a');
  const cKnot = new THREE.Color('#d4ff4f'), cFlush = new THREE.Color('#c81e58'), cWhite = new THREE.Color('#ffffff'), cGrey = new THREE.Color('#5d6b78');
  const tmp = new THREE.Color();
  const approach = (cur: number, target: number, k: number) => cur + (target - cur) * k;

  function animate(dt: number, time: number, pose: MonsterPose, poseTime: number): void {
    // Per-pose targets.
    let rate = 5, pulseSpeed = 2.1, pulseAmp = 0.3;
    let tClench = 0, tHot = 0, tOpen = 0.1, tRaise = 0, tSpread = 0, tLimp = 0, tFade = 0, tTilt = 0, tRoll = 0, tSink = 0;
    let flash = 0, shake = 0, lift = 0, squeeze = 1, spinSpeed = 0, ringT = -1;
    if (pose === 'move') {
      pulseSpeed = 4.2; pulseAmp = 0.6; tTilt = -0.42;
    } else if (pose === 'tell') {
      const p = Math.min(1, poseTime / 0.9);
      rate = 7; pulseAmp = 0;
      tClench = 0.95; tRaise = 1; tOpen = 0.3;
      tHot = p * (0.8 + 0.2 * Math.sin(time * 34));
      shake = 0.09 * p; lift = 0.7 * p;
    } else if (pose === 'attack') {
      const t = poseTime % 3;
      rate = 16; pulseAmp = 0;
      const burst = Math.exp(-t * 2.2);
      tClench = -1 * burst + 0.15 * (1 - burst);
      tHot = Math.max(0.25, 1 - t * 0.45);
      tOpen = 1;
      tSpread = t < 2.3 ? 1 : 0;
      spinSpeed = t < 2.3 ? 3.4 * Math.min(1, t * 4) : 0.4;
      ringT = t / 0.9;
      lift = 0.5 * burst;
    } else if (pose === 'hurt') {
      const h = Math.exp(-poseTime * 5);
      rate = 12; pulseAmp = 0.3 * (1 - h);
      flash = h; shake = 0.16 * h; squeeze = 1 - 0.13 * h;
      tClench = 0.7 * h; tOpen = 0.04;
    } else if (pose === 'dead') {
      const d = Math.min(1, poseTime / 3);
      rate = 2.5; pulseAmp = 0;
      tClench = -0.55; tLimp = 1; tFade = d; tOpen = 0.75; tRoll = 0.55; tTilt = 0.2;
      tSink = -Math.min(poseTime * 0.9, 5);
      rate = 2;
    }

    const k = 1 - Math.exp(-dt * rate);
    s.phase += dt * pulseSpeed;
    const beat = Math.sin(s.phase), lag = Math.sin(s.phase - 0.9);
    s.clench = approach(s.clench, tClench + beat * pulseAmp, k);
    s.hot = approach(s.hot, tHot, k);
    s.open = approach(s.open, tOpen, k);
    s.raise = approach(s.raise, tRaise, k);
    s.spread = approach(s.spread, tSpread, k);
    s.limp = approach(s.limp, tLimp, k);
    s.fade = approach(s.fade, tFade, k);
    s.tilt = approach(s.tilt, tTilt, k);
    s.roll = approach(s.roll, tRoll, k);
    s.sink = pose === 'dead' ? tSink : approach(s.sink, 0, k);
    s.spin += dt * spinSpeed;
    const live = 1 - s.limp;

    // Body: tilt, shudder, breathing bob.
    body.rotation.x = s.tilt;
    body.rotation.z = s.roll;
    body.rotation.y = s.spin * 0.12;
    body.position.set(Math.sin(time * 57) * shake, s.sink + lift + Math.sin(time * 0.7) * 0.25 * live - beat * pulseAmp * 0.4, Math.cos(time * 49) * shake);
    body.scale.setScalar(squeeze);

    // Bell: clench narrows and heightens it, the burst flattens it wide.
    const sxz = 1 - 0.2 * s.clench, sy = 1 + 0.24 * s.clench;
    crown.scale.set(sxz, sy, sxz);
    const rimY = RIM_Y * sy;
    const flapBase = s.clench > 0 ? 0.12 + 0.95 * s.clench : 0.12 + 0.85 * s.clench;
    for (let i = 0; i < SECTORS; i++) {
      const a = (i + 0.5) * (TAU / SECTORS);
      const pivot = lappetPivots[i];
      pivot.position.set(Math.sin(a) * rimMid * sxz, rimY, Math.cos(a) * rimMid * sxz);
      pivot.scale.x = sxz;
      lappetHinges[i].rotation.x = flapBase + lag * pulseAmp * 0.5 + Math.sin(time * 1.7 + i * 1.9) * 0.07 * live + s.limp * 0.5;
      const la = i * (TAU / SECTORS);
      const lamp = lamps[i];
      lamp.position.set(Math.sin(la) * RIM_R * sxz, rimY - 0.15, Math.cos(la) * RIM_R * sxz);
      lamp.scale.setScalar(1 + 0.9 * s.hot + 0.15 * Math.sin(time * 3 + i));
    }

    // Long chimes: sway at rest, hauled up into a crown of hooks for the tell, flung flat to sweep.
    for (let i = 0; i < longs.length; i++) {
      const c = longs[i];
      const a = c.angle + s.spin;
      c.base.rotation.y = a;
      c.base.position.set(Math.sin(c.angle + s.spin) * c.radius * sxz, rimY - 0.2, Math.cos(a) * c.radius * sxz);
      const calm = live * (1 - 0.7 * s.raise);
      for (let j = 0; j < LONG_SEGS; j++) {
        const sway = Math.sin(time * 1.15 + c.phase - j * 0.6) * (0.09 + 0.022 * j) * calm;
        let rx = sway + s.clench * 0.035 * live;
        if (j === 0) rx += -2.05 * s.raise - 1.42 * s.spread + 0.12 * s.limp;
        else if (j < 4) rx += -0.1 * s.raise + Math.sin(time * 9 - j * 0.9 + i) * 0.1 * s.spread;
        else rx += 0.4 * s.raise + Math.sin(time * 9 - j * 0.9 + i) * 0.14 * s.spread;
        const joint = c.joints[j];
        joint.rotation.x = rx;
        joint.rotation.z = Math.cos(time * 0.9 + c.phase * 1.7 - j * 0.5) * 0.07 * calm + (j > 0 ? -0.16 * s.spread : 0);
      }
    }
    // Bell-ropes: heavier, slower; they tense outward a little in the tell.
    for (let i = 0; i < ropes.length; i++) {
      const c = ropes[i];
      c.base.position.set(Math.sin(c.angle) * c.radius * sxz, 0.9 * sy, Math.cos(c.angle) * c.radius * sxz);
      for (let j = 0; j < ROPE_SEGS; j++) {
        const sway = Math.sin(time * 0.8 + c.phase - j * 0.5) * (0.04 + 0.012 * j) * live;
        let rx = sway;
        if (j === 0) rx += -0.1 - 0.3 * s.raise - 0.25 * s.spread;
        else if (j < 3) rx += -0.12 * s.raise;
        else rx += 0.16 * s.raise + 0.08 * s.spread;
        c.joints[j].rotation.x = rx;
        c.joints[j].rotation.z = Math.cos(time * 0.7 + c.phase - j * 0.4) * 0.04 * live;
      }
      c.joints[5].children[1].scale.setScalar(1 + 0.12 * Math.sin(time * 4 + i * 1.6) * live);
    }

    // The heart and its bud.
    const openAng = -1.75 * s.open + Math.sin(time * 1.3) * 0.02 * live;
    for (let i = 0; i < PETALS; i++) petals[i].rotation.x = openAng + Math.sin(time * 2.1 + i * 2.2) * 0.03 * live;
    core.rotation.y = time * 0.8;
    core.rotation.x = time * 0.5;
    core.scale.setScalar((0.82 + 0.06 * Math.sin(time * 3.2) + 0.5 * s.hot) * (1 - 0.35 * s.fade));
    bud.rotation.z = Math.sin(time * 0.9) * 0.05 * live;

    // Light: sea-blue at rest, hot rose in the tell, white on a hit, ash when dead.
    const dim = 1 - 0.85 * s.fade;
    glowMat.color.copy(cCool).lerp(cHot, s.hot).lerp(cWhite, flash).lerp(cDead, s.fade);
    knotMat.color.copy(cKnot).lerp(cWhite, flash).lerp(cDead, s.fade);
    coreMat.color.copy(cCore).lerp(cCoreHot, Math.min(1, s.hot * 1.2 + flash)).lerp(cCoreDead, s.fade);
    tmp.copy(cFlush).multiplyScalar(s.hot * 0.85 * dim).lerp(cWhite, flash * 0.8);
    bellMat.emissive.copy(tmp);
    fleshMat.emissive.copy(tmp).multiplyScalar(0.7);
    bellMat.color.copy(cWhite).lerp(cGrey, s.fade);
    fleshMat.color.copy(cWhite).lerp(cGrey, s.fade * 0.8);
    bellMat.opacity = 0.8 - 0.25 * s.fade;

    // Shock ring.
    if (ringT >= 0 && ringT < 1) {
      ring.visible = true;
      ring.scale.setScalar(4 + 12 * ringT);
      ring.scale.y = 4 + 10 * (1 - ringT);
      ringMat.opacity = 0.9 * (1 - ringT);
    } else if (ring.visible) {
      ring.visible = false;
      ringMat.opacity = 0;
    }
  }

  animate(0, 0, 'idle', 0);
  return { root, radius: 5.5, animate };
}

const knellbloom: MonsterModule = { info, build };
export default knellbloom;
