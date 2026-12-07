/**
 * The Wreckback: a colossal crab that wears the broken stern of a galleon as its shell.
 * One oversized hammer claw, one small shear claw, eight planted legs (two-bone IK),
 * and a soft glowing belly and elbow joint for the divers to work on together.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { paint } from '../creatures';
import { toonMaterial } from '../../render/materials';
import type { MonsterInfo, MonsterModule, MonsterPose, MonsterRig } from './types';

const info: MonsterInfo = {
  id: 'wreckback',
  name: 'Wreckback',
  title: 'the Galleon That Walks',
  blurb:
    'A crab the size of a longboat that outgrew every shell on the seabed, so it tore the stern off a sunken galleon and wore that instead. ' +
    'The stern lanterns still burn. Divers see the windows glowing in the murk and swim toward the wreck, and then the wreck stands up.',
  habitat: 'Sandy seabed around sunken galleons and the fallen gold of Aurelon',
  depth: [15, 30],
  length: 11,
  hp: 40,
  party: 4,
  attacks: [
    {
      name: 'Keel Hammer',
      tell: 'It rears back on its hind legs, lifts the great claw high above the mast with the pincer gaping, and its eyes and stern lanterns flare from amber to red for a full second.',
      effect: 'The claw comes down on whoever it was watching: 3 damage in a 3 m circle and a ring of flying sand. The claw then stays buried in the seabed for about 4 seconds.',
    },
    {
      name: 'Silt Broadside',
      tell: 'It drops flat, drums all eight legs on the sand and the old cannon on its back coughs a string of bubbles.',
      effect: 'A blast of silt rolls out 8 m in every direction: 1 damage, a hard shove away, and a blinding cloud that hangs for 5 seconds.',
    },
    {
      name: 'Splinter Charge',
      tell: 'It lowers the broken keel beam over its face like a ram, scrapes its front legs twice and folds both claws in tight.',
      effect: 'A 14 m scuttle in a straight line: 2 damage and a knock-back to anyone in the lane. It cannot turn, and skids to a stop side-on.',
    },
    {
      name: 'Shear Snip',
      tell: 'The small claw opens wide and clacks twice, sweeping low toward anyone lingering under its belly.',
      effect: '1 damage and it cuts the harpoon line of whoever it catches, so they must swim back for their harpoon.',
    },
  ],
  weakPoint:
    'The wreck and the shell turn every harpoon. One diver baits the Keel Hammer and dodges at the last moment so the great claw buries itself; while it is stuck, ' +
    'the soft glowing elbow joint is open to the others. Three hits on the joint before it pulls free and the Wreckback staggers back onto its hind legs, ' +
    'baring the pale glowing tide-belly, where every harpoon does double damage for a few seconds. Whoever stays under it too long meets the Shear Snip, so take turns as bait.',
  loot: [
    { id: 'keelHammerClaw', name: 'Keel-hammer claw', value: 320, blurb: 'Heavier than an anchor. Shipwrights pay well for something that breaks hulls on purpose.' },
    { id: 'starGoldTransom', name: 'Star-gold transom plate', value: 260, blurb: 'A star of Aurelon gold prised from the stern it wore. It hums faintly at night.' },
    { id: 'drownedLantern', name: 'Drowned stern lantern', value: 180, blurb: 'Still burning after all those years under water, and nobody can say on what.' },
    { id: 'tideBellyPlate', name: 'Tide-belly plate', value: 90, blurb: 'Soft, pale and faintly glowing. Makes a diving vest that turns a Fangfin bite.' },
  ],
};

// ───────────────────────── helpers ─────────────────────────

const GROUND = -2.4; // seabed, relative to the body centre
const L1 = 2.7, L2 = 3.1; // leg bones
const TIP = 0.3; // how far the leg tips sink into the sand

const col = (h: string) => new THREE.Color(h);
const WINE = col('#7a2c3c'), RUST = col('#b5483a'), RIM = col('#e9b877'), BONE = col('#e2d0a8'), BONE_D = col('#c2a67c');
const DARK = col('#3a1620'), WOOD = col('#7a5632'), WOOD_D = col('#57391f'), WOOD_L = col('#a07c4c'), ALGAE = col('#4c8f62');
const GOLD = col('#f0b534'), GOLD_L = col('#ffe38a'), IRON = col('#2b3038'), IRON_L = col('#4a525e'), BARN = col('#d5cfb8'), SAIL = col('#cfc6a4');
const tmpC = new THREE.Color();

function hash(x: number, y: number, z: number): number {
  const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
  return s - Math.floor(s);
}

/** Paint one flat colour per triangle (fn gets the face centre), for the faceted look. */
function facet(g: THREE.BufferGeometry, fn: (x: number, y: number, z: number) => THREE.Color): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  const p = geo.getAttribute('position');
  let k = 0;
  return paint(geo, () => {
    const f = Math.floor(k++ / 3) * 3;
    return fn((p.getX(f) + p.getX(f + 1) + p.getX(f + 2)) / 3, (p.getY(f) + p.getY(f + 1) + p.getY(f + 2)) / 3, (p.getZ(f) + p.getZ(f + 1) + p.getZ(f + 2)) / 3);
  });
}

/** Two colours mixed per face by a hash, with an optional third "patch" colour. */
function mix(a: THREE.Color, b: THREE.Color, patch?: THREE.Color, patchAt = 0.82) {
  return (x: number, y: number, z: number) => {
    const n = hash(Math.round(x * 3.1), Math.round(y * 3.7), Math.round(z * 2.9));
    tmpC.copy(a).lerp(b, n);
    if (patch && hash(Math.round(x * 1.7) + 5, Math.round(y * 1.9), Math.round(z * 1.3)) > patchAt) tmpC.lerp(patch, 0.75);
    return tmpC;
  };
}

function place<T extends THREE.BufferGeometry>(g: T, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): T {
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

// ───────────────────────── static geometry ─────────────────────────

/** The stern of a galleon, in its own space: keel at y=0, transom at +Z, broken end at -Z. */
function wreckGeometry(): { wood: THREE.BufferGeometry[]; glow: THREE.BufferGeometry[] } {
  const wood: THREE.BufferGeometry[] = [], glow: THREE.BufferGeometry[] = [];
  const planks = mix(WOOD, WOOD_D, ALGAE);
  const lens = [[4.3, 3.3, 3.9, 2.6], [3.7, 4.5, 2.9, 3.5]];
  [-1, 1].forEach((s, si) => {
    for (let r = 0; r < 4; r++) {
      const len = lens[si][r];
      const g = place(new THREE.BoxGeometry(0.16, 0.47, len), s * (1.05 + r * 0.2), 0.25 + r * 0.45, 2.05 - len / 2, 0, 0, -s * 0.38);
      wood.push(facet(g, r % 2 ? mix(WOOD_D, WOOD, ALGAE) : planks));
    }
    // Broken ribs sticking out of the torn end.
    wood.push(facet(place(new THREE.BoxGeometry(0.17, 1.9, 0.2), s * 1.25, 0.95, -1.5 - si * 0.7, s * 0.25, 0, -s * 0.45), mix(WOOD_D, WOOD)));
    // Stern lantern posts.
    wood.push(facet(place(new THREE.BoxGeometry(0.13, 1.1, 0.13), s * 1.5, 2.45, 2.05), mix(WOOD_D, IRON)));
    glow.push(place(new THREE.OctahedronGeometry(0.3, 0), s * 1.5, 3.2, 2.05));
    wood.push(facet(place(new THREE.ConeGeometry(0.3, 0.3, 4), s * 1.5, 3.6, 2.05), () => GOLD));
  });
  wood.push(facet(place(new THREE.BoxGeometry(3.35, 0.14, 3.1), 0, 1.86, 0.5), mix(WOOD_L, WOOD, ALGAE, 0.7)));
  // Transom: a trapezoid of planks with gilded trim, a star of Aurelon and three lit windows.
  const transom = new THREE.BoxGeometry(3.7, 2.0, 0.2);
  const tp = transom.getAttribute('position');
  for (let i = 0; i < tp.count; i++) tp.setX(i, tp.getX(i) * (tp.getY(i) > 0 ? 1 : 0.6));
  wood.push(facet(place(transom, 0, 0.95, 2.1), mix(WOOD_D, WOOD)));
  wood.push(facet(place(new THREE.BoxGeometry(3.9, 0.14, 0.34), 0, 1.98, 2.1), mix(GOLD, GOLD_L)));
  for (const x of [-1.05, 0, 1.05]) {
    glow.push(place(new THREE.BoxGeometry(0.55, 0.6, 0.08), x, 1.35, 2.23));
    wood.push(facet(place(new THREE.BoxGeometry(0.7, 0.09, 0.14), x, 1.0, 2.24), () => GOLD));
  }
  wood.push(facet(place(new THREE.OctahedronGeometry(0.5, 0).scale(1, 1, 0.16), 0, 0.5, 2.24), mix(GOLD, GOLD_L)));
  wood.push(facet(place(new THREE.OctahedronGeometry(0.34, 0).scale(1, 1, 0.2), 0, 0.5, 2.25, 0, 0, Math.PI / 4), () => GOLD_L));

  // Mast stump with a yard, a rag of sail and a hanging star-lantern.
  const mast: THREE.BufferGeometry[] = [], mastGlow: THREE.BufferGeometry[] = [];
  mast.push(facet(place(new THREE.CylinderGeometry(0.24, 0.34, 3.4, 6), 0, 1.7, 0), mix(WOOD, WOOD_L, ALGAE, 0.86)));
  for (const y of [0.7, 2.2]) mast.push(facet(place(new THREE.CylinderGeometry(0.34, 0.36, 0.16, 6), 0, y, 0), () => IRON));
  mast.push(facet(place(new THREE.ConeGeometry(0.2, 0.9, 4), 0.08, 3.75, 0, 0, 0, -0.15), mix(WOOD_L, WOOD)));
  mast.push(facet(place(new THREE.ConeGeometry(0.12, 0.5, 3), -0.1, 3.6, 0.08, 0, 0, 0.3), () => WOOD_L));
  mast.push(facet(place(new THREE.BoxGeometry(3.0, 0.15, 0.15), 0.1, 2.6, 0.2, 0, 0, 0.2), mix(WOOD_D, WOOD)));
  mast.push(facet(place(new THREE.ConeGeometry(0.75, 1.7, 3).scale(1, 1, 0.06), -0.75, 1.6, 0.22, 0, 0, Math.PI), mix(SAIL, BARN, ALGAE, 0.7)));
  mast.push(facet(place(new THREE.ConeGeometry(0.4, 1.0, 3).scale(1, 1, 0.06), 0.55, 2.2, 0.22, 0, 0, Math.PI), mix(SAIL, BARN)));
  mast.push(facet(place(new THREE.BoxGeometry(0.04, 0.5, 0.04), 1.45, 2.6, 0.2), () => IRON));
  mastGlow.push(place(new THREE.OctahedronGeometry(0.3, 0), 1.45, 2.15, 0.2));
  const mastM = new THREE.Matrix4().compose(new THREE.Vector3(0.1, 1.85, -0.2), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.22, 0, 0.17)), new THREE.Vector3(1, 1, 1));
  for (const g of mast) wood.push(g.applyMatrix4(mastM));
  for (const g of mastGlow) glow.push(g.applyMatrix4(mastM));

  // A cannon still poking out of its gunport, and an empty port on the other side.
  wood.push(facet(place(new THREE.CylinderGeometry(0.19, 0.28, 1.9, 6), 2.15, 0.85, 0.5, 0, 0.12, -Math.PI / 2 + 0.08), mix(IRON, IRON_L)));
  wood.push(facet(place(new THREE.CylinderGeometry(0.27, 0.27, 0.18, 6), 3.0, 0.92, 0.4, 0, 0.12, -Math.PI / 2 + 0.08), () => IRON_L));
  wood.push(facet(place(new THREE.BoxGeometry(0.12, 0.7, 0.8), 1.42, 0.85, 0.5, 0, 0, -0.38), () => DARK));
  wood.push(facet(place(new THREE.BoxGeometry(0.12, 0.7, 0.8), -1.42, 0.85, 0.5, 0, 0, 0.38), () => DARK));
  // The broken keel beam juts forward over the face like a ram.
  wood.push(facet(place(new THREE.BoxGeometry(0.34, 0.34, 3.0), 0.15, 1.55, -2.3, 0.1, 0.05, 0.3), mix(WOOD_D, WOOD, ALGAE)));
  wood.push(facet(place(new THREE.ConeGeometry(0.24, 0.9, 4), 0.25, 1.36, -4.2, -Math.PI / 2 + 0.1, 0.05, 0), mix(WOOD_L, WOOD)));
  // Barnacles on the hull.
  for (const [x, y, z, r] of [[1.75, 1.5, 1.4, -1.2], [1.6, 1.2, 1.0, -1.2], [-1.8, 1.55, 0.2, 1.2], [-1.6, 1.1, 1.3, 1.2], [-1.75, 1.5, -0.4, 1.2]]) {
    wood.push(facet(place(new THREE.CylinderGeometry(0.1, 0.2, 0.26, 5), x, y, z, 0, 0, r), mix(BARN, BONE_D)));
  }
  return { wood, glow };
}

function bodyGeometry(): { shell: THREE.BufferGeometry; glow: THREE.BufferGeometry } {
  const parts: THREE.BufferGeometry[] = [];
  // Carapace: a wide flattened dome.
  const dome = new THREE.IcosahedronGeometry(1, 1);
  const dp = dome.getAttribute('position');
  for (let i = 0; i < dp.count; i++) if (dp.getY(i) < 0) dp.setY(i, dp.getY(i) * 0.5);
  dome.scale(3.1, 1.15, 2.6);
  parts.push(facet(dome, (x, y, z) => {
    if (y < -0.12) return tmpC.copy(BONE_D).lerp(BONE, hash(Math.round(x * 2), 1, Math.round(z * 2)));
    tmpC.copy(WINE).lerp(RUST, hash(Math.round(x * 1.4), Math.round(y * 3), Math.round(z * 1.4)));
    if (y < 0.28) tmpC.lerp(RIM, 0.6);
    return tmpC;
  }));
  // Soft pale underside.
  parts.push(facet(place(new THREE.IcosahedronGeometry(1, 0).scale(2.35, 0.5, 1.95), 0, -0.55, 0), mix(BONE, BONE_D)));
  // Dark face and mouth.
  parts.push(facet(place(new THREE.BoxGeometry(1.5, 0.55, 0.4), 0, -0.42, -2.2), () => DARK));
  // Rim spikes round the front, cream-tipped.
  for (const a of [-1.45, -1.05, -0.65, 0.65, 1.05, 1.45]) {
    const big = Math.abs(a) > 0.9 ? 1.25 : 1;
    const g = new THREE.ConeGeometry(0.32, 1.2 * big, 4);
    g.rotateZ(-Math.PI / 2).rotateY(Math.PI / 2 - a).translate(Math.sin(a) * 3.2, 0.05, -Math.cos(a) * 2.7);
    parts.push(facet(g, (x, _y, z) => tmpC.copy(RUST).lerp(BONE, clamp((Math.hypot(x / 3.1, z / 2.6) - 1.05) * 6, 0, 1))));
  }
  // Two brow horns between the eyes.
  for (const s of [-1, 1]) parts.push(facet(place(new THREE.ConeGeometry(0.2, 0.9, 4), s * 0.42, 0.35, -2.75, -1.2, 0, 0), mix(BONE, RIM)));
  // Barnacles on the bare shell.
  for (let i = 0; i < 16; i++) {
    const a = i * 2.4, r = 0.5 + 0.42 * hash(i, 3, 7);
    const x = Math.sin(a) * r * 3.1, z = Math.cos(a) * r * 2.6;
    if (Math.abs(x - 0.15) < 2.1 && z > -1.5) continue;
    const y = 1.15 * Math.sqrt(Math.max(0.02, 1 - (x / 3.1) ** 2 - (z / 2.6) ** 2));
    const s = 0.8 + hash(i, 1, 1) * 0.9;
    parts.push(facet(place(new THREE.CylinderGeometry(0.11 * s, 0.22 * s, 0.3 * s, 5), x, y, z, z * 0.15, 0, -x * 0.12), mix(BARN, BONE_D)));
  }
  // A broken arch of Aurelon gold, set with stars, grown into the shell.
  const arch: THREE.BufferGeometry[] = [facet(new THREE.TorusGeometry(0.95, 0.13, 4, 7, Math.PI), mix(GOLD, GOLD_L))];
  for (const a of [0.5, 1.57, 2.6]) arch.push(facet(place(new THREE.OctahedronGeometry(0.22, 0).scale(1, 1, 0.5), Math.cos(a) * 0.95, Math.sin(a) * 0.95, 0.12), () => GOLD_L));
  const archM = new THREE.Matrix4().compose(new THREE.Vector3(-2.05, 0.5, -0.9), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.15, 0.75, 0.25)), new THREE.Vector3(1, 1, 1));
  for (const g of arch) parts.push(g.applyMatrix4(archM));

  // The wreck, sunk into the back of the shell and listing.
  const wreck = wreckGeometry();
  const wreckM = new THREE.Matrix4().compose(new THREE.Vector3(0.15, 0.62, 0.55), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.09, 0.08, 0.1)), new THREE.Vector3(1, 1, 1));
  for (const g of wreck.wood) parts.push(g.applyMatrix4(wreckM));
  const glowParts = wreck.glow.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    n.deleteAttribute('uv');
    n.deleteAttribute('normal');
    return n.applyMatrix4(wreckM);
  });
  return { shell: mergeGeometries(parts), glow: mergeGeometries(glowParts) };
}

function legGeometry(): { femur: THREE.BufferGeometry; tibia: THREE.BufferGeometry } {
  const f: THREE.BufferGeometry[] = [];
  f.push(facet(place(new THREE.CylinderGeometry(0.3, 0.46, L1, 5), L1 / 2, 0, 0, 0, 0, -Math.PI / 2), mix(WINE, RUST)));
  f.push(facet(place(new THREE.OctahedronGeometry(0.5, 0), L1, 0, 0), mix(RUST, RIM)));
  f.push(facet(place(new THREE.ConeGeometry(0.2, 0.9, 4), L1 - 0.1, 0.6, 0, 0, 0, -0.3), () => BONE));
  const len = L2 + TIP;
  const t = facet(place(new THREE.ConeGeometry(0.36, len, 4), len / 2, 0, 0, 0, 0, -Math.PI / 2), (x) => tmpC.copy(RUST).lerp(BONE, clamp((x - 1.0) / 1.2, 0, 1)));
  return { femur: mergeGeometries(f), tibia: t };
}

/** Arm pieces, all pointing along -Z from their joint. */
function armGeometry(): { upper: THREE.BufferGeometry; fore: THREE.BufferGeometry; palm: THREE.BufferGeometry; dactyl: THREE.BufferGeometry } {
  const upper = facet(place(new THREE.CylinderGeometry(0.44, 0.36, 2.0, 5), 0, 0, -1.0, Math.PI / 2), mix(WINE, RUST));
  const fore = mergeGeometries([
    facet(place(new THREE.CylinderGeometry(0.36, 0.52, 1.8, 5), 0, 0, -0.9, Math.PI / 2), mix(WINE, RUST)),
    facet(place(new THREE.ConeGeometry(0.18, 0.7, 4), 0, 0.55, -1.0, -0.4), () => BONE),
  ]);
  const tipC = (z0: number) => (_x: number, _y: number, z: number) => tmpC.copy(RUST).lerp(BONE, clamp((z0 - z) / 1.0, 0, 1));
  const palmParts: THREE.BufferGeometry[] = [];
  palmParts.push(facet(place(new THREE.IcosahedronGeometry(1, 0).scale(0.9, 1.1, 1.5), 0, 0, -1.4), (x, y, z) => {
    tmpC.copy(WINE).lerp(RUST, hash(Math.round(x * 2), Math.round(y * 2), Math.round(z * 2)));
    if (y < -0.3) tmpC.lerp(RIM, 0.6);
    return tmpC;
  }));
  // A cuff of star-gold jammed round the wrist.
  palmParts.push(facet(place(new THREE.CylinderGeometry(0.66, 0.66, 0.34, 6), 0, 0, -0.18, Math.PI / 2), mix(GOLD, GOLD_L)));
  for (const z of [-0.8, -1.5, -2.2]) palmParts.push(facet(place(new THREE.ConeGeometry(0.2, 0.7, 4), 0, 1.15 - Math.abs(z + 1.4) * 0.3, z, -0.3), () => BONE));
  // Fixed lower finger.
  palmParts.push(facet(place(new THREE.ConeGeometry(0.55, 2.0, 4).scale(0.7, 1, 1), 0, -0.5, -3.0, -Math.PI / 2 + 0.12), tipC(-2.8)));
  for (const z of [-2.6, -3.1]) palmParts.push(facet(place(new THREE.ConeGeometry(0.12, 0.35, 3), 0, -0.2, z), () => BONE));
  // Moving upper finger, pivoting at its base.
  const dParts: THREE.BufferGeometry[] = [];
  dParts.push(facet(place(new THREE.ConeGeometry(0.5, 2.2, 4).scale(0.7, 1, 1), 0, 0.05, -0.95, -Math.PI / 2 - 0.14), tipC(-0.8)));
  for (const z of [-0.6, -1.15]) dParts.push(facet(place(new THREE.ConeGeometry(0.12, 0.35, 3), 0, -0.28, z, Math.PI), () => BONE));
  return { upper, fore, palm: mergeGeometries(palmParts), dactyl: mergeGeometries(dParts) };
}

// ───────────────────────── rig ─────────────────────────

// Animated pose parameters.
const enum P {
  bodyY, bodyZ, pitch, roll,
  cYaw, cPitch, cElYaw, cElPitch, cWrist, cOpen,
  kYaw, kPitch, kElYaw, kElPitch, kOpen,
  eyeHot, glow, curl, frontLift, stalk, lantern, walk, life,
  COUNT,
}

//                         bodyY  bodyZ  pitch  roll |  crusher: yaw pitch elYaw elPitch wrist open | cutter: yaw pitch elYaw elPitch open | hot glow curl lift stalk lantern walk life
const TARGETS: Record<MonsterPose, number[]> = {
  idle:   [0, 0, 0, 0,            0.95, -0.05, 1.7, -0.2, -0.1, 0.25,   1.0, 0.05, 1.6, -0.1, 0.35,   0, 0.2, 0, 0, 0, 0.6, 0, 1],
  move:   [0.1, 0, -0.03, 0,      0.9, 0.12, 1.5, -0.2, -0.1, 0.3,      1.0, 0.15, 1.5, -0.1, 0.4,    0.1, 0.2, 0, 0, 0, 0.6, 1, 1],
  tell:   [0.8, 0.8, 0.44, 0,     0.45, 1.25, 0.35, 0.3, -0.6, 1,       1.45, 0.5, 0.7, 0.2, 1,       1, 1, 0, 1, 0, 1, 0, 1],
  attack: [-0.35, -0.7, -0.14, 0, 0.3, -0.12, 0.2, -0.1, -0.3, 0.05,    1.3, 0.25, 1.2, 0, 0.6,       0.7, 1, 0, 0, 0, 0.8, 0, 1],
  hurt:   [-0.2, 0.8, 0.12, 0.09, 0.6, 0.3, 2.1, -0.1, 0, 0.1,          0.6, 0.3, 2.1, -0.1, 0.1,     0.3, 0.6, 0, 0, 1, 0.3, 0, 1],
  dead:   [-0.95, 0, -0.08, -0.5, 1.25, -0.4, 0.9, -0.3, -0.2, 0.5,     0.8, -0.3, 2.2, -0.2, 0.2,    0, 0, 1, 0, 0.85, 0.08, 0, 0],
};
const RATES: Record<MonsterPose, number> = { idle: 3.5, move: 4, tell: 6.5, attack: 20, hurt: 13, dead: 3 };

interface Leg { root: THREE.Group; femur: THREE.Group; tibia: THREE.Group; hip: THREE.Vector3; restX: number; restZ: number; side: number; idx: number; phase: number }
interface Arm { shoulder: THREE.Group; elbow: THREE.Group; claw: THREE.Group; dactyl: THREE.Group; side: number }

function build(): MonsterRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const shellMat = toonMaterial({ vertexColors: true });
  const eyeMat = new THREE.MeshBasicMaterial({ color: '#ffb030' });
  const softMat = new THREE.MeshBasicMaterial({ color: '#2f8f86' });
  const lampMat = new THREE.MeshBasicMaterial({ color: '#ffd35a' });
  const sandMat = toonMaterial({ color: '#e6cf9c', transparent: true, opacity: 0, depthWrite: false });

  const bg = bodyGeometry();
  body.add(new THREE.Mesh(bg.shell, shellMat));
  body.add(new THREE.Mesh(bg.glow, lampMat));
  // The soft tide-belly, forward under the face so it shows when the beast rears.
  const belly = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0).scale(1.5, 0.45, 1.6), softMat);
  belly.position.set(0, -0.92, -0.5);
  body.add(belly);

  // Eyes on stalks.
  const stalkG = facet(place(new THREE.CylinderGeometry(0.13, 0.2, 1.1, 4), 0, 0.55, 0), mix(DARK, WINE));
  const eyeG = new THREE.OctahedronGeometry(0.44, 0);
  const stalks: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const g = new THREE.Group();
    g.position.set(s * 0.85, 0.3, -2.25);
    g.add(new THREE.Mesh(stalkG, shellMat));
    const eye = new THREE.Mesh(eyeG, eyeMat);
    eye.position.y = 1.35;
    g.add(eye);
    body.add(g);
    stalks.push(g);
  }
  // Antennae and mouthparts.
  const antG = facet(place(new THREE.ConeGeometry(0.08, 3.4, 3), 0, 1.7, 0), (_x, y) => tmpC.copy(RUST).lerp(RIM, clamp(y / 3.4, 0, 1)));
  const antennae: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const a = new THREE.Mesh(antG, shellMat);
    a.position.set(s * 0.3, 0.05, -2.5);
    body.add(a);
    antennae.push(a);
  }
  const mouthG = facet(place(new THREE.ConeGeometry(0.13, 0.8, 3), 0, -0.4, 0, Math.PI), mix(BONE, RIM));
  const mouth: THREE.Mesh[] = [];
  for (const x of [-0.6, -0.22, 0.22, 0.6]) {
    const m = new THREE.Mesh(mouthG, shellMat);
    m.position.set(x, -0.5, -2.42);
    body.add(m);
    mouth.push(m);
  }

  // Claws: the hammer on +X, the shear on -X.
  const ag = armGeometry();
  const jointG = new THREE.OctahedronGeometry(0.62, 0);
  const makeArm = (side: number, scale: number): Arm => {
    const shoulder = new THREE.Group(), elbow = new THREE.Group(), claw = new THREE.Group(), dactyl = new THREE.Group();
    shoulder.rotation.order = elbow.rotation.order = claw.rotation.order = 'YXZ';
    shoulder.position.set(side * 1.75, -0.3, -1.85);
    shoulder.add(new THREE.Mesh(ag.upper, shellMat));
    elbow.position.z = -2.0;
    elbow.add(new THREE.Mesh(ag.fore, shellMat));
    elbow.add(new THREE.Mesh(jointG, softMat));
    claw.position.z = -1.8;
    claw.scale.setScalar(scale);
    claw.add(new THREE.Mesh(ag.palm, shellMat));
    dactyl.position.set(0, 0.42, -2.15);
    dactyl.add(new THREE.Mesh(ag.dactyl, shellMat));
    claw.add(dactyl);
    elbow.add(claw);
    shoulder.add(elbow);
    body.add(shoulder);
    return { shoulder, elbow, claw, dactyl, side };
  };
  const hammer = makeArm(1, 1.12);
  const shear = makeArm(-1, 0.62);
  shear.shoulder.scale.setScalar(0.8);

  // Eight legs, planted on the seabed and solved each frame.
  const lg = legGeometry();
  const legs: Leg[] = [];
  const hipX = [2.0, 2.45, 2.45, 2.0], hipZ = [-1.25, -0.45, 0.5, 1.35];
  const footX = [4.7, 5.6, 5.6, 4.8], footZ = [-3.3, -1.2, 1.2, 3.4];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const lr = new THREE.Group(), femur = new THREE.Group(), tibia = new THREE.Group();
      femur.add(new THREE.Mesh(lg.femur, shellMat));
      tibia.position.x = L1;
      tibia.add(new THREE.Mesh(lg.tibia, shellMat));
      femur.add(tibia);
      lr.add(femur);
      root.add(lr);
      legs.push({ root: lr, femur, tibia, hip: new THREE.Vector3(side * hipX[i], -0.45, hipZ[i]), restX: side * footX[i], restZ: footZ[i], side, idx: i, phase: ((i + (side > 0 ? 0 : 1)) % 2) * 0.5 });
    }
  }

  // Sand thrown up by the slam: a ring on the seabed and a ring of flying clods.
  const burst = new THREE.Group();
  const clods: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2;
    clods.push(place(new THREE.TetrahedronGeometry(0.22 + hash(i, 2, 2) * 0.2, 0), Math.cos(a), 0.5 + hash(i, 5, 1) * 0.5, Math.sin(a), a, a * 2, 0));
  }
  const clodMesh = new THREE.Mesh(mergeGeometries(clods), sandMat);
  const ringMesh = new THREE.Mesh(place(new THREE.RingGeometry(0.78, 1, 12), 0, 0.42, 0, -Math.PI / 2), sandMat);
  burst.add(clodMesh, ringMesh);
  burst.position.set(1.5, GROUND, -6);
  burst.visible = false;
  root.add(burst);

  const cur = new Float32Array(P.COUNT), tgt = new Float32Array(P.COUNT);
  const v = new THREE.Vector3(), c = new THREE.Vector3();
  const EYE_A = col('#ffb030'), EYE_B = col('#ff2a1a'), EYE_W = col('#fff2c8'), EYE_D = col('#2a1c18');
  const SOFT_A = col('#2c8078'), SOFT_B = col('#9dffe6'), SOFT_D = col('#3b4f4a');
  const LAMP_A = col('#b9892e'), LAMP_B = col('#fff0a0'), LAMP_D = col('#4a3c1c');
  let first = true, flash = 0;

  function animate(dt: number, time: number, pose: MonsterPose, poseTime: number) {
    const T = TARGETS[pose];
    for (let i = 0; i < P.COUNT; i++) tgt[i] = T[i];
    const k = first ? 1 : 1 - Math.exp(-RATES[pose] * dt);
    first = false;
    for (let i = 0; i < P.COUNT; i++) cur[i] += (tgt[i] - cur[i]) * k;
    const life = cur[P.life], walk = cur[P.walk];

    const hurtNow = pose === 'hurt' ? Math.exp(-poseTime * 5) : 0;
    flash += (hurtNow - flash) * Math.min(1, dt * 25);
    shellMat.emissive.setScalar(flash * 0.75);

    const breath = Math.sin(time * 1.5) * life;
    const tense = pose === 'tell' ? Math.min(1, poseTime * 1.5) : 0;
    const stuck = pose === 'attack' && poseTime > 0.2 ? 1 : 0;
    const step = time * 0.55;
    body.position.set(
      Math.sin(time * 42) * 0.1 * hurtNow + Math.sin(step * Math.PI * 2) * 0.12 * walk,
      cur[P.bodyY] + breath * 0.08 + Math.abs(Math.sin(step * Math.PI * 2)) * 0.12 * walk,
      cur[P.bodyZ],
    );
    body.rotation.set(
      cur[P.pitch] + breath * 0.012 + Math.sin(time * 9) * 0.012 * tense,
      Math.sin(time * 0.4) * 0.03 * life * (1 - walk),
      cur[P.roll] + Math.sin(step * Math.PI * 2) * 0.035 * walk + Math.sin(time * 36) * 0.012 * tense,
    );
    body.updateMatrix();

    // Claws.
    const sway = Math.sin(time * 0.9) * 0.05 * life;
    hammer.shoulder.rotation.set(cur[P.cPitch] + breath * 0.03 + Math.sin(time * 31) * 0.02 * stuck, -cur[P.cYaw] + sway, 0);
    hammer.elbow.rotation.set(cur[P.cElPitch], cur[P.cElYaw] + sway, 0);
    hammer.claw.rotation.set(cur[P.cWrist], 0.4, Math.sin(time * 33) * 0.045 * stuck);
    hammer.dactyl.rotation.x = cur[P.cOpen] * 0.8 + Math.max(0, Math.sin(time * 1.3)) * 0.1 * life * (1 - tense);
    shear.shoulder.rotation.set(cur[P.kPitch] - breath * 0.03, cur[P.kYaw] + sway, 0);
    shear.elbow.rotation.set(cur[P.kElPitch], -cur[P.kElYaw] + sway, 0);
    shear.claw.rotation.set(0, -0.4, 0);
    const snip = Math.pow(Math.max(0, Math.sin(time * 2.1 + 1)), 6);
    shear.dactyl.rotation.x = cur[P.kOpen] * 0.8 - snip * 0.25 * life + Math.sin(time * 16) * 0.18 * tense;

    // Eyes, antennae, mouthparts.
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1;
      const st = stalks[i];
      st.scale.y = 1 - cur[P.stalk] * 0.6;
      st.rotation.set(-0.35 + Math.sin(time * 0.7 + i * 2) * 0.12 * life - cur[P.eyeHot] * 0.25 + cur[P.stalk] * 0.5, 0, -s * (0.35 + Math.sin(time * 0.53 + i) * 0.1 * life + cur[P.stalk] * 0.5));
      const tw = Math.pow(Math.max(0, Math.sin(time * 1.7 + i * 2.6)), 10);
      antennae[i].rotation.set(
        -1.05 + Math.sin(time * 1.1 + i) * 0.08 * life + tw * 0.25 * life + cur[P.eyeHot] * 0.5 - (1 - life) * 0.6,
        0,
        -s * (0.45 + Math.sin(time * 0.8 + i * 3) * 0.1 * life + tw * 0.2 * life + cur[P.eyeHot] * 0.35),
      );
    }
    for (let i = 0; i < 4; i++) mouth[i].rotation.x = 0.15 + Math.sin(time * (5 + tense * 9) + i * 1.7) * 0.3 * life;

    // Glowing parts.
    const pulse = 0.5 + 0.5 * Math.sin(time * 15);
    eyeMat.color.copy(EYE_A).lerp(EYE_B, cur[P.eyeHot]).lerp(EYE_W, cur[P.eyeHot] * pulse * 0.3).lerp(EYE_D, 1 - life);
    softMat.color.copy(SOFT_A).lerp(SOFT_B, cur[P.glow] * (0.65 + 0.35 * Math.sin(time * 7))).lerp(SOFT_D, 1 - life);
    const flicker = 0.85 + 0.15 * Math.sin(time * 11.3) * Math.sin(time * 4.1);
    lampMat.color.copy(LAMP_A).lerp(LAMP_B, clamp(cur[P.lantern] * flicker, 0, 1)).lerp(EYE_B, cur[P.eyeHot] * 0.45 * (1 - pulse * 0.4)).lerp(LAMP_D, 1 - life);

    // Legs.
    const curl = cur[P.curl], lift = cur[P.frontLift];
    for (let n = 0; n < legs.length; n++) {
      const L = legs[n];
      v.copy(L.hip).applyMatrix4(body.matrix);
      let fx = L.restX, fy = GROUND, fz = L.restZ;
      if (walk > 0.001) {
        const p = step + L.phase - Math.floor(step + L.phase);
        if (p < 0.62) fz += (p / 0.62 - 0.5) * 1.7 * walk;
        else {
          const u = (p - 0.62) / 0.38;
          fz += (0.5 - u) * 1.7 * walk;
          fy += Math.sin(u * Math.PI) * 1.0 * walk;
        }
      } else {
        // An occasional tap of one foot while it waits.
        fy += Math.max(0, Math.sin(time * 0.9 + n * 2.3) - 0.9) * 5 * life * (1 - lift);
      }
      if (L.idx === 0 && lift > 0.001) {
        fy += lift * (2.6 + Math.sin(time * 6 + L.side) * 0.35);
        fz -= lift * 0.9;
        fx += L.side * lift * 0.5;
      }
      if (pose === 'attack' && poseTime < 0.5) fy += Math.max(0, Math.sin(poseTime * Math.PI * 4 + n)) * 0.25 * (1 - poseTime * 2);
      if (curl > 0.001) {
        c.set(L.hip.x + L.side * 1.1, L.hip.y - 1.3, L.hip.z * 0.8).applyMatrix4(body.matrix);
        fx += (c.x - fx) * curl; fy += (c.y - fy) * curl; fz += (c.z - fz) * curl;
      }
      const dx = fx - v.x, dy = fy - v.y, dz = fz - v.z;
      const d = Math.hypot(dx, dz);
      const dist = clamp(Math.hypot(d, dy), L2 - L1 + 0.05, L1 + L2 - 0.05);
      L.root.position.copy(v);
      L.root.rotation.y = Math.atan2(-dz, dx);
      L.femur.rotation.z = Math.atan2(dy, d) + Math.acos(clamp((L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist), -1, 1));
      L.tibia.rotation.z = -(Math.PI - Math.acos(clamp((L1 * L1 + L2 * L2 - dist * dist) / (2 * L1 * L2), -1, 1)));
    }

    // Sand burst where the hammer lands.
    if (pose === 'attack' && poseTime < 1.3) {
      if (poseTime < 0.22) {
        hammer.shoulder.updateMatrix(); hammer.elbow.updateMatrix(); hammer.claw.updateMatrix();
        v.set(0, -0.4, -3.2).applyMatrix4(hammer.claw.matrix).applyMatrix4(hammer.elbow.matrix).applyMatrix4(hammer.shoulder.matrix).applyMatrix4(body.matrix);
        burst.position.set(v.x, GROUND, v.z);
      }
      const u = clamp((poseTime - 0.1) / 1.1, 0, 1);
      const e = 1 - (1 - u) * (1 - u);
      burst.visible = u > 0 && u < 1;
      clodMesh.scale.set(1.2 + e * 3.6, 1, 1.2 + e * 3.6);
      clodMesh.position.y = Math.sin(u * Math.PI) * 2.6;
      clodMesh.rotation.y = u * 0.8;
      ringMesh.scale.set(1 + e * 6, 1, 1 + e * 6);
      sandMat.opacity = 1 - u * u;
    } else if (burst.visible) burst.visible = false;
  }

  animate(0, 0, 'idle', 0);
  first = true;
  return { root, radius: 5.5, animate };
}

const wreckback: MonsterModule = { info, build };
export default wreckback;
