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

// ───────────────────────── proportions ─────────────────────────
const SEG_LEN = [1.75, 1.75, 1.65, 1.55, 1.45, 1.35, 1.25, 1.15, 1.05];
/** Half-height of the body at each joint (one more than segments). */
const SEG_R = [2.05, 2.3, 2.2, 1.95, 1.65, 1.35, 1.05, 0.8, 0.58, 0.36];
const SIDE = 0.78; // bodies are a little taller than wide
const CHAIN_Z = -4.2; // where the head meets the body
const STALK_SEGS = 5;
const HEAD_W = 1.22; // the head is broader than the body, like a gulper's

const smooth = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

function cone(r: number, h: number, sides: number): THREE.BufferGeometry { return new THREE.ConeGeometry(r, h, sides, 1); }

function build(): MonsterRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.rotation.order = 'YXZ';
  root.add(body);

  const skin = toonMaterial({ vertexColors: true });
  const glowMat = new THREE.MeshBasicMaterial({ color: GLOW_COLD });
  const lureMat = new THREE.MeshBasicMaterial({ color: LURE_COLD });
  const cropMat = new THREE.MeshBasicMaterial({ color: CROP_HOT });
  const haloMat = new THREE.MeshBasicMaterial({ color: LURE_COLD, transparent: true, opacity: 0.2, depthWrite: false });

  const hide = (r: number) => (x: number, y: number, z: number) => {
    if (y > r * 0.42) return BACK;
    if (y < -r * 0.5) return BELLY;
    // a broken stripe down the flank
    return Math.sin(z * 2.4 + x) > 0.55 && y > -r * 0.1 ? STRIPE : FLANK;
  };

  // ── body chain ──
  const segs: THREE.Group[] = [];
  const lights: THREE.Mesh[] = [];
  let parent: THREE.Object3D = body;
  for (let i = 0; i < SEG_LEN.length; i++) {
    const g = new THREE.Group();
    g.position.z = i === 0 ? CHAIN_Z : SEG_LEN[i - 1];
    parent.add(g);
    parent = g;
    segs.push(g);
    const L = SEG_LEN[i], r0 = SEG_R[i], r1 = SEG_R[i + 1], rm = (r0 + r1) / 2;
    const parts: THREE.BufferGeometry[] = [];
    const tube = new THREE.CylinderGeometry(r1, r0, L + 0.5, 8, 1);
    tube.rotateY(Math.PI / 8);
    tube.rotateX(Math.PI / 2);
    tube.scale(SIDE, 1, 1);
    tube.translate(0, 0, L / 2);
    parts.push(paint(tube, hide(rm)));
    // an armour plate over the spine and a swept sail spine
    const plate = new THREE.BoxGeometry(rm * 0.9, rm * 0.3, L * 0.72);
    plate.rotateX(-0.12);
    plate.translate(0, rm * 0.93, L * 0.5);
    parts.push(paint(plate, (_x, y) => (y > rm * 1.0 ? BONE_DARK : BACK)));
    const spineH = rm * (i < 2 ? 1.5 : 1.25) + 0.3;
    const spine = cone(0.42 + rm * 0.12, spineH, 4);
    spine.scale(0.22, 1, 1.5);
    spine.translate(0, spineH / 2, 0);
    spine.rotateX(0.75);
    spine.translate(0, rm * 0.95, L * 0.35);
    parts.push(paint(spine, (_x, y) => (y > rm * 0.95 + spineH * 0.42 ? FIN_TIP : FIN)));
    if (i > 1) {
      const keel = cone(0.3 + rm * 0.1, rm * 0.8, 3);
      keel.scale(0.25, 1, 1.4);
      keel.rotateX(Math.PI - 0.6);
      keel.translate(0, -rm * 1.15, L * 0.6);
      parts.push(paint(keel, FIN));
    }
    g.add(new THREE.Mesh(mergeGeometries(parts), skin));

    // porthole lights: two a side, sunk into the flank when dark
    const ports: THREE.BufferGeometry[] = [];
    const pr = 0.14 + rm * 0.085;
    for (const side of [-1, 1]) for (const k of [0.28, 0.74]) {
      if (i === 0 && k < 0.5) continue; // the gill shutters sit here
      const o = new THREE.OctahedronGeometry(pr, 0);
      o.scale(0.7, 1, 1);
      const rr = r0 + (r1 - r0) * k;
      o.translate(side * rr * SIDE * 0.9, -rr * 0.12, L * k);
      ports.push(paint(o, GLOW_COLD));
    }
    const lm = new THREE.Mesh(mergeGeometries(ports), glowMat);
    g.add(lm);
    lights.push(lm);
  }

  // ── gill shutters and ember crops on the shoulder ──
  const shoulder = segs[0];
  const crops: THREE.Mesh[] = [];
  const shutters: THREE.Group[] = [];
  const shutterSide: number[] = [];
  const cropG = new THREE.IcosahedronGeometry(1, 0);
  cropG.scale(0.5, 1.15, 0.85);
  const slatG = new THREE.BoxGeometry(0.14, 2.5, 0.62);
  slatG.translate(0.02, 0, 0.3);
  const slat = paint(slatG, (_x, y) => (Math.abs(y) > 1.05 ? BACK : BONE_DARK));
  for (const side of [-1, 1]) {
    const crop = new THREE.Mesh(cropG, cropMat);
    crop.position.set(side * 1.42, 0.05, 0.75);
    shoulder.add(crop);
    crops.push(crop);
    for (let k = 0; k < 3; k++) {
      const s = new THREE.Group();
      s.position.set(side * (1.66 + k * 0.05), 0.05, 0.02 + k * 0.5);
      s.add(new THREE.Mesh(slat, skin));
      shoulder.add(s);
      shutters.push(s);
      shutterSide.push(side);
    }
  }

  // ── fins ──
  const fins: THREE.Group[] = [];
  const finSide: number[] = [];
  const finGeo = (len: number) => {
    const blades: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 4; k++) {
      const l = len * (1 - k * 0.17);
      const b = cone(0.34, l, 3);
      b.scale(1, 1, 0.16);
      b.translate(0, l / 2, 0);
      b.rotateZ(-Math.PI / 2 - 0.1); // lie along +X
      b.rotateY(-0.25 - k * 0.42); // fan backwards
      blades.push(b);
    }
    return paint(mergeGeometries(blades), (x) => (Math.abs(x) > len * 0.55 ? FIN_TIP : FIN));
  };
  const addFin = (seg: number, len: number, y: number, z: number) => {
    const geo = finGeo(len);
    for (const side of [-1, 1]) {
      const f = new THREE.Group();
      f.position.set(side * SEG_R[seg] * SIDE * 0.85, y, z);
      const m = new THREE.Mesh(geo, skin);
      if (side < 0) m.scale.x = -1;
      f.add(m);
      segs[seg].add(f);
      fins.push(f);
      finSide.push(side);
    }
  };
  addFin(1, 3.6, -1.0, 0.5);
  addFin(4, 1.9, -0.8, 0.5);

  // ── tail: a forked fluke with a stern light ──
  const last = segs[segs.length - 1];
  const tailEnd = SEG_LEN[SEG_LEN.length - 1];
  {
    const parts: THREE.BufferGeometry[] = [];
    for (const up of [-1, 1]) {
      const f = cone(0.6, 3.0, 3);
      f.scale(0.2, 1, 1);
      f.translate(0, 1.5, 0);
      f.rotateX(up > 0 ? 0.95 : Math.PI - 0.95);
      f.translate(0, 0, tailEnd - 0.2);
      parts.push(paint(f, (_x, y) => (Math.abs(y) > 1.0 ? FIN_TIP : FIN)));
    }
    last.add(new THREE.Mesh(mergeGeometries(parts), skin));
  }
  const stern = new THREE.Mesh(new THREE.OctahedronGeometry(0.38, 0), glowMat);
  stern.position.set(0, 0, tailEnd + 0.45);
  last.add(stern);

  // ── head ──
  const head = new THREE.Group();
  head.position.z = CHAIN_Z + 0.2;
  body.add(head);
  {
    const parts: THREE.BufferGeometry[] = [];
    const skull = new THREE.IcosahedronGeometry(1, 1);
    skull.scale(1.75, 1.45, 2.3);
    skull.translate(0, 0.75, -1.5);
    parts.push(paint(skull, (_x, y) => (y > 1.25 ? BACK : y < 0.1 ? GUM : FLANK)));
    const snout = cone(1.5, 3.0, 6);
    snout.rotateX(-Math.PI / 2);
    snout.scale(1.02, 0.5, 1);
    snout.translate(0, 0.72, -3.7);
    parts.push(paint(snout, (_x, y) => (y > 0.85 ? BACK : y < 0.45 ? GUM : FLANK)));
    // bone brow plates over each eye and a swept crest of horns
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
      // upper needle teeth, clear as saltglass
      for (let k = 0; k < 6; k++) {
        const t = k / 5;
        const len = 1.25 - t * 0.5 + (k % 2) * 0.25;
        const tooth = cone(0.13, len, 4);
        tooth.rotateX(Math.PI);
        tooth.translate(side * (1.38 * (1 - t * 0.82) + 0.05), 0.52 - len / 2, -2.25 - t * 2.6);
        parts.push(paint(tooth, (_x, y) => (y < 0.0 ? GLASS : BONE)));
      }
    }
    const hg = mergeGeometries(parts);
    hg.scale(HEAD_W, 1, 1);
    head.add(new THREE.Mesh(hg, skin));
  }
  // small, cold eyes
  {
    const eyes: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1]) {
      const e = new THREE.OctahedronGeometry(0.3, 0);
      e.translate(side * 1.42, 1.08, -2.75);
      eyes.push(e);
    }
    const eg = mergeGeometries(eyes);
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
    const scoop = new THREE.IcosahedronGeometry(1, 1);
    scoop.scale(1.8, 0.8, 2.2);
    scoop.translate(0, -0.55, -1.6);
    parts.push(paint(scoop, (_x, y) => (y > -0.25 ? GUM : y < -0.85 ? BELLY : FLANK)));
    const chin = cone(1.62, 3.6, 6);
    chin.rotateX(-Math.PI / 2);
    chin.scale(1.04, 0.42, 1);
    chin.translate(0, -0.45, -4.1);
    parts.push(paint(chin, (_x, y) => (y > -0.35 ? GUM : y < -0.72 ? BELLY : FLANK)));
    for (const side of [-1, 1]) {
      for (let k = 0; k < 7; k++) {
        const t = k / 6;
        const len = (k === 5 ? 2.1 : 1.35 - t * 0.3) + (k % 2) * 0.3;
        const tooth = cone(0.15, len, 4);
        tooth.rotateZ(side * 0.12);
        tooth.translate(side * (1.5 * (1 - t * 0.86) + 0.06), -0.25 + len / 2, -2.2 - t * 3.3);
        parts.push(paint(tooth, (_x, y) => (y > 0.25 ? GLASS : BONE)));
      }
      // chin barbels
      const barb = cone(0.12, 1.6, 3);
      barb.rotateX(Math.PI - 0.35);
      barb.translate(side * 0.7, -1.7, -2.4);
      parts.push(paint(barb, FIN_TIP));
    }
    const jg = mergeGeometries(parts);
    jg.scale(HEAD_W, 1, 1);
    jaw.add(new THREE.Mesh(jg, skin));
  }

  // ── three lantern stalks ──
  interface Stalk { base: THREE.Group; joints: THREE.Group[]; lantern: THREE.Group; glow: THREE.Mesh; halo: THREE.Mesh; side: number; phase: number }
  const stalks: Stalk[] = [];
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
  const addStalk = (side: number, segLen: number, r: number, x: number, y: number, z: number) => {
    const base = new THREE.Group();
    base.position.set(x, y, z);
    head.add(base);
    const joints: THREE.Group[] = [];
    const rodG = new THREE.CylinderGeometry(0.1, 0.15, segLen + 0.1, 5, 1);
    rodG.translate(0, segLen / 2, 0);
    const rod = paint(rodG, (_x, yy) => (yy > segLen * 0.8 ? FIN_TIP : BACK));
    let p: THREE.Object3D = base;
    for (let k = 0; k < STALK_SEGS; k++) {
      const j = new THREE.Group();
      j.position.y = k === 0 ? 0 : segLen;
      j.add(new THREE.Mesh(rod, skin));
      p.add(j);
      p = j;
      joints.push(j);
    }
    const lantern = new THREE.Group();
    lantern.position.y = segLen + r * 1.5;
    p.add(lantern);
    lantern.add(new THREE.Mesh(cageGeo(r), skin));
    const glow = new THREE.Mesh(new THREE.IcosahedronGeometry(r * 0.8, 0), lureMat);
    lantern.add(glow);
    const halo = new THREE.Mesh(new THREE.IcosahedronGeometry(r * 1.9, 1), haloMat);
    lantern.add(halo);
    stalks.push({ base, joints, lantern, glow, halo, side, phase: stalks.length * 2.1 });
  };
  addStalk(0, 1.7, 0.62, 0, 2.05, -1.9);
  addStalk(-1, 1.2, 0.44, -0.95, 1.85, -1.3);
  addStalk(1, 1.2, 0.44, 0.95, 1.85, -1.3);

  // ── animation state (smoothed towards per-pose targets) ──
  const s = { jaw: 0.12, pitch: 0, heat: 0, bright: 1, gill: 0, curl: 0.36, lean: -0.25, spread: 0, amp: 0.05, roll: 0, z: 0, y: 0, fin: 0.2, droop: 0, flash: 0 };
  let phase = 0;
  let lastPose: MonsterPose = 'idle';

  const pose0 = () => {
    for (const st of stalks) {
      st.base.rotation.set(s.lean, 0, -st.side * 0.55);
      for (const j of st.joints) j.rotation.x = -s.curl;
    }
    jaw.rotation.x = s.jaw;
    for (let i = 0; i < crops.length; i++) crops[i].scale.setScalar(0.55);
  };
  pose0();

  function animate(dt: number, time: number, pose: MonsterPose, poseTime: number): void {
    if (pose !== lastPose) { lastPose = pose; if (pose === 'hurt') s.flash = 1; }
    // targets
    let jawT = 0.12 + Math.sin(time * 1.3) * 0.05, pitchT = Math.sin(time * 0.7) * 0.025, heatT = 0, brightT = 0.9 + Math.sin(time * 2.1) * 0.12;
    let gillT = 0.04 + Math.max(0, Math.sin(time * 1.3)) * 0.08, curlT = 0.36, leanT = -0.25, spreadT = 0, ampT = 0.05, speed = 1.3;
    let rollT = 0, zT = 0, yT = Math.sin(time * 0.9) * 0.18, finT = 0.2, droopT = 0, rate = 5, shudder = 0, chase = 0, sway = 1;
    if (pose === 'move') {
      jawT = 0.06; pitchT = -0.04; ampT = 0.13; speed = 5; curlT = 0.2; leanT = 0.75; finT = -0.35; yT = 0;
    } else if (pose === 'tell') {
      const p = smooth(poseTime / 0.8);
      pitchT = 0.3 * p; yT = 0.9 * p; zT = 1.6 * p; jawT = 0.2 + 0.55 * p; heatT = p;
      brightT = 1.05 + (Math.sin(time * 34) > 0 ? 0.45 : 0) * p;
      gillT = p; curlT = 0.27; leanT = 0.1; spreadT = p; ampT = 0.03; speed = 2; finT = 0.75; shudder = p; chase = 1; sway = 0.3; rate = 7;
    } else if (pose === 'attack') {
      const ph = poseTime % 1.8;
      const out = smooth(ph / 0.2) * (1 - smooth((ph - 1.05) / 0.7));
      zT = -4.2 * out; pitchT = -0.1 * out; yT = 0;
      jawT = ph < 0.22 ? 0.95 : ph < 1.15 ? 0.0 : 0.3;
      heatT = 1; brightT = ph > 0.22 && ph < 0.6 ? 1.7 : 1.25; gillT = ph < 1.3 ? 1 : 0.4;
      curlT = 0.5; leanT = -0.5; spreadT = 0.4; ampT = 0.1; speed = 9; finT = -0.5; sway = 0.3; rate = 16;
    } else if (pose === 'hurt') {
      const e = Math.exp(-poseTime * 2.2);
      zT = 1.4; yT = 0.3; pitchT = 0.2 + 0.1 * e; jawT = 0.65; heatT = 0.5;
      brightT = Math.sin(time * 41) * Math.sin(time * 17) > 0 ? 0.25 : 1.1;
      gillT = 0.45; curlT = 0.62; leanT = 0.5; ampT = 0.07 + 0.1 * e; speed = 11; finT = 0.9; rollT = Math.sin(time * 24) * 0.12 * e + 0.08; rate = 10;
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

    // gill shutters fan open over the ember crops
    for (let i = 0; i < shutters.length; i++) {
      shutters[i].rotation.y = shutterSide[i] * (0.06 + s.gill * (0.95 + (i % 3) * 0.12));
    }
    const cropS = 0.55 + s.gill * 0.65 + (s.gill > 0.5 ? Math.sin(time * 9) * 0.05 : 0);
    for (let i = 0; i < crops.length; i++) crops[i].scale.setScalar(cropS);

    // fins scull; flare wide in the tell
    for (let i = 0; i < fins.length; i++) {
      const big = i < 2 ? 1 : 0.7;
      const flap = Math.sin(time * (pose === 'move' ? 3.2 : 1.5) - (i < 2 ? 0 : 1.2)) * 0.16 * sway;
      fins[i].rotation.z = finSide[i] * (s.fin * 0.6 * big + flap) - finSide[i] * 0.35;
      fins[i].rotation.y = finSide[i] * (s.fin < 0 ? s.fin * 1.2 : 0);
    }

    // lantern stalks
    for (let i = 0; i < stalks.length; i++) {
      const st = stalks[i];
      const w = Math.sin(time * 1.1 + st.phase) * 0.07 * sway;
      st.base.rotation.x = s.lean + w + (st.side === 0 ? 0 : 0.18);
      st.base.rotation.z = -st.side * (0.55 + s.spread * 0.35) + Math.sin(time * 0.8 + st.phase) * 0.06 * sway;
      for (let j = 0; j < st.joints.length; j++) {
        st.joints[j].rotation.x = -s.curl * (st.side === 0 ? 1 : 0.85) + Math.sin(time * 1.4 + st.phase - j * 0.6) * 0.06 * sway;
        st.joints[j].rotation.z = Math.sin(time * 0.9 + st.phase - j * 0.5) * 0.04 * sway + shudder * Math.sin(time * 50 + j) * 0.03;
      }
      const pulse = 1 + Math.sin(time * 3 + st.phase) * 0.06 + s.heat * 0.3;
      st.glow.scale.setScalar(pulse * (0.35 + Math.min(1, s.bright) * 0.65));
      st.glow.rotation.y = time * 0.8;
      st.halo.scale.setScalar((0.8 + s.heat * 0.3) * (0.4 + Math.min(1.5, s.bright) * 0.6));
    }

    // colours
    const b = Math.max(0, s.bright);
    glowMat.color.copy(GLOW_COLD).lerp(GLOW_HOT, s.heat).multiplyScalar(Math.min(1.3, b));
    lureMat.color.copy(LURE_COLD).lerp(LURE_HOT, s.heat).multiplyScalar(Math.min(1.4, 0.15 + b));
    haloMat.color.copy(LURE_COLD).lerp(LURE_HOT, s.heat);
    haloMat.opacity = Math.min(0.3, (0.16 + s.heat * 0.08) * b);
    cropMat.color.copy(CROP_COLD).lerp(CROP_HOT, Math.min(1, s.gill * 1.2 + s.jaw * 0.4)).multiplyScalar(Math.min(1.2, 0.2 + b));
    skin.emissive.setRGB(s.flash * 0.9 + s.heat * 0.1, s.flash * 0.3, s.flash * 0.22 + s.heat * 0.02);
  }

  return { root, radius: 5, animate };
}

const vesperwick: MonsterModule = { info, build };
export default vesperwick;
