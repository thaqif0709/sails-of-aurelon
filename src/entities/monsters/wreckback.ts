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
const DEEP = col('#55203a'), ROPE = col('#b9a26a'), ROPE_D = col('#84744c'), RUSTY = col('#8a4a2a');
const CORAL = col('#ff7f6a'), CORAL_L = col('#ffc2a0'), AMBER = col('#ffab3d'), VIOLET = col('#a85cc8'), VIOLET_L = col('#dba6ee');
const ANEM = col('#e8559c'), ANEM_L = col('#ffd0e4'), KELP = col('#3f7d4e'), KELP_L = col('#7fb86a');
const tmpC = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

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
type Paint = (x: number, y: number, z: number) => THREE.Color;

/** A square bar from a to b (ropes, rails, net strands). */
function beam(a: number[], b: number[], t: number, fn: Paint): THREE.BufferGeometry {
  const va = new THREE.Vector3(a[0], a[1], a[2]), vb = new THREE.Vector3(b[0], b[1], b[2]);
  const g = new THREE.BoxGeometry(t, va.distanceTo(vb), t);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, vb.clone().sub(va).normalize()));
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return facet(g, fn);
}

/** A little branching coral growing along +Y, then tilted about Z and moved into place. */
function coral(out: THREE.BufferGeometry[], x: number, y: number, z: number, s: number, c1: THREE.Color, c2: THREE.Color, tilt = 0) {
  for (let i = 0; i < 5; i++) {
    const h = (1.0 - i * 0.13) * s;
    const g = new THREE.ConeGeometry(0.12 * s, h, 4);
    g.translate(0, h * 0.45, 0);
    if (i) g.rotateZ(0.55 + (i % 2) * 0.25);
    g.rotateY(i * 1.65 + x);
    g.rotateZ(tilt);
    g.translate(x, y, z);
    out.push(facet(g, mix(c1, c2)));
  }
}

/** A sea anemone: a stub with a ring of pale-tipped tentacles. */
function anemone(out: THREE.BufferGeometry[], x: number, y: number, z: number, s: number, tilt = 0) {
  const parts: THREE.BufferGeometry[] = [facet(place(new THREE.CylinderGeometry(0.17 * s, 0.22 * s, 0.3 * s, 5), 0, 0.15 * s, 0), mix(ANEM, VIOLET))];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const g = new THREE.ConeGeometry(0.055 * s, 0.45 * s, 3);
    g.translate(0, 0.22 * s, 0);
    g.rotateZ(-0.6);
    g.translate(0.1 * s, 0.28 * s, 0);
    g.rotateY(a);
    parts.push(facet(g, mix(ANEM_L, ANEM)));
  }
  for (const g of parts) out.push(place(g, x, y, z, 0, 0, tilt));
}

const shellY = (x: number, z: number) => 1.15 * Math.sqrt(Math.max(0.02, 1 - (x / 3.1) ** 2 - (z / 2.6) ** 2));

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
  // Deck seams, a broken rail and the ship's wheel.
  for (const x of [-1.05, -0.35, 0.35, 1.05]) wood.push(facet(place(new THREE.BoxGeometry(0.05, 0.03, 3.05), x, 1.94, 0.5), () => WOOD_D));
  for (const s of [-1, 1]) {
    const zs = s > 0 ? [-0.3, 0.5, 1.3] : [0.9, 1.6];
    for (const z of zs) wood.push(facet(place(new THREE.BoxGeometry(0.09, 0.5, 0.09), s * 1.6, 2.18, z), mix(WOOD, WOOD_D)));
    wood.push(facet(place(new THREE.BoxGeometry(0.11, 0.09, s > 0 ? 2.5 : 1.3), s * 1.6, 2.46, s > 0 ? 0.75 : 1.4), mix(WOOD_L, WOOD)));
  }
  wood.push(facet(place(new THREE.BoxGeometry(0.13, 0.75, 0.13), -0.75, 2.3, 1.35), mix(WOOD_D, WOOD)));
  wood.push(facet(place(new THREE.TorusGeometry(0.42, 0.055, 4, 8), -0.75, 2.75, 1.22), mix(WOOD_L, WOOD)));
  for (let i = 0; i < 4; i++) wood.push(facet(place(new THREE.BoxGeometry(1.08, 0.05, 0.05), -0.75, 2.75, 1.22, 0, 0, (i * Math.PI) / 4), mix(WOOD, WOOD_D)));
  wood.push(facet(place(new THREE.OctahedronGeometry(0.09, 0), -0.75, 2.75, 1.17), () => GOLD));
  // Window mullions (one pane cracked), and an iron strap with rivets across the transom.
  for (const x of [-1.05, 0, 1.05]) {
    wood.push(facet(place(new THREE.BoxGeometry(0.05, 0.62, 0.05), x, 1.35, 2.28), () => DARK));
    wood.push(facet(place(new THREE.BoxGeometry(0.57, 0.05, 0.05), x, 1.38, 2.28), () => DARK));
  }
  wood.push(beam([-1.3, 1.08, 2.28], [-0.85, 1.62, 2.28], 0.05, () => DARK));
  wood.push(beam([-1.12, 1.3, 2.28], [-0.82, 1.2, 2.28], 0.04, () => DARK));
  wood.push(facet(place(new THREE.BoxGeometry(2.5, 0.12, 0.06), 0, 0.12, 2.23), mix(IRON, IRON_L)));
  for (const x of [-1.05, -0.5, 0.5, 1.05]) wood.push(facet(place(new THREE.OctahedronGeometry(0.07, 0), x, 0.12, 2.28), () => IRON_L));
  // Rigging: shrouds from the mast to the rails, ratlines, and one rope hanging loose.
  const top = [-0.36, 4.55, 0.4];
  const rope = mix(ROPE, ROPE_D);
  wood.push(beam(top, [1.6, 2.5, 1.7], 0.06, rope));
  wood.push(beam(top, [1.6, 2.5, 0.3], 0.06, rope));
  wood.push(beam(top, [-1.6, 2.5, 1.7], 0.06, rope));
  for (const f of [0.45, 0.7, 0.92]) {
    wood.push(beam([top[0] + (1.6 - top[0]) * f, top[1] + (2.5 - top[1]) * f, top[2] + (1.7 - top[2]) * f], [top[0] + (1.6 - top[0]) * f, top[1] + (2.5 - top[1]) * f, top[2] + (0.3 - top[2]) * f], 0.045, rope));
  }
  wood.push(beam(top, [-1.1, 3.2, -0.9], 0.055, rope));
  wood.push(beam([-1.1, 3.2, -0.9], [-1.25, 2.0, -1.0], 0.055, rope));
  // A torn fishing net draped down the port side, with cork floats.
  const net = mix(ROPE_D, KELP);
  const nt = (z: number) => [-1.86, 1.95, z], nb = (z: number) => [-1.2 - (z < 0 ? 0 : 0.05), 0.45 + (z < -0.6 ? 0.5 : 0), z + 0.15];
  for (const z of [-1.3, -0.9, -0.5, -0.1, 0.3, 0.7]) {
    wood.push(beam(nt(z), nb(z), 0.04, net));
    wood.push(facet(place(new THREE.OctahedronGeometry(0.1, 0), -1.9, 2.0, z), () => AMBER));
  }
  for (const f of [0.05, 0.38, 0.7]) {
    const a = nt(-1.3), b = nb(-1.3), c2 = nt(0.7), d = nb(0.7);
    wood.push(beam([a[0] + (b[0] - a[0]) * f - 0.02, a[1] + (b[1] - a[1]) * f, a[2]], [c2[0] + (d[0] - c2[0]) * f - 0.02, c2[1] + (d[1] - c2[1]) * f, c2[2]], 0.04, net));
  }
  // A rusty chain sagging across the torn end.
  for (let i = 0; i < 10; i++) {
    const u = i / 9;
    const g = new THREE.OctahedronGeometry(0.13, 0).scale(i % 2 ? 0.55 : 1, 1.25, i % 2 ? 1 : 0.55);
    wood.push(facet(place(g, 1.45 - u * 2.9, 2.0 - Math.sin(u * Math.PI) * 0.95, -1.05 - Math.sin(u * Math.PI) * 0.35, 0, 0, (u - 0.5) * 2.2), mix(RUSTY, IRON_L)));
  }
  // A treasure chest wedged at the broken end of the deck, lid sprung.
  wood.push(facet(place(new THREE.BoxGeometry(0.8, 0.42, 0.5), 0.95, 2.12, -0.6, 0, 0.5, 0.12), mix(WOOD_D, WOOD)));
  wood.push(facet(place(new THREE.BoxGeometry(0.84, 0.1, 0.54), 0.95, 2.52, -0.42, -0.9, 0.5, 0.12), mix(WOOD, WOOD_L)));
  for (const dx of [-0.25, 0.25]) wood.push(facet(place(new THREE.BoxGeometry(0.09, 0.46, 0.54), 0.95 + dx * 0.88, 2.12 + dx * 0.1, -0.6 - dx * 0.48, 0, 0.5, 0.12), mix(GOLD, GOLD_L)));
  glow.push(place(new THREE.BoxGeometry(0.62, 0.1, 0.34), 0.95, 2.36, -0.6, 0, 0.5, 0.12));
  glow.push(place(new THREE.OctahedronGeometry(0.09, 0), 0.6, 2.02, -1.05));
  glow.push(place(new THREE.OctahedronGeometry(0.07, 0), 1.25, 2.0, -1.0));
  // Growth on the timber: coral, anemones, extra barnacles.
  coral(wood, 1.78, 1.6, 1.75, 0.8, CORAL, CORAL_L, -1.2);
  coral(wood, -1.55, 1.2, 1.75, 0.7, VIOLET, VIOLET_L, 1.2);
  coral(wood, -1.2, 1.95, -0.3, 0.75, AMBER, CORAL_L);
  coral(wood, 1.2, 1.95, 1.6, 0.6, CORAL, AMBER);
  anemone(wood, 1.72, 1.45, -0.35, 1.0, -1.2);
  anemone(wood, 0.3, 1.95, -0.7, 0.9);
  anemone(wood, -1.2, 1.95, 0.5, 0.75);
  anemone(wood, 1.55, 1.05, 1.6, 0.8, -1.2);
  for (const [x, y, z, rr] of [[1.5, 0.85, -0.6, -1.2], [1.68, 1.35, 0.9, -1.2], [1.4, 0.6, 1.3, -1.2], [-1.45, 0.9, 1.55, 1.2], [0.5, 1.4, 2.24, 0], [-0.5, 0.9, 2.24, 0], [1.2, 0.75, 2.24, 0]]) {
    const g = new THREE.CylinderGeometry(0.09, 0.18, 0.24, 5);
    if (!rr) g.rotateX(Math.PI / 2);
    wood.push(facet(place(g, x, y, z, 0, 0, rr), mix(BARN, BONE_D)));
  }
  // Barnacles on the hull.
  for (const [x, y, z, r] of [[1.75, 1.5, 1.4, -1.2], [1.6, 1.2, 1.0, -1.2], [-1.8, 1.55, 0.2, 1.2], [-1.6, 1.1, 1.3, 1.2], [-1.75, 1.5, -0.4, 1.2]]) {
    wood.push(facet(place(new THREE.CylinderGeometry(0.1, 0.2, 0.26, 5), x, y, z, 0, 0, r), mix(BARN, BONE_D)));
  }
  return { wood, glow };
}

function bodyGeometry(): { shell: THREE.BufferGeometry; glow: THREE.BufferGeometry } {
  const parts: THREE.BufferGeometry[] = [];
  // Carapace: a wide flattened dome.
  const dome = new THREE.IcosahedronGeometry(1, 2);
  const dp = dome.getAttribute('position');
  for (let i = 0; i < dp.count; i++) {
    const x = dp.getX(i), y = dp.getY(i), z = dp.getZ(i);
    if (y < 0.02) { dp.setY(i, y * 0.5); continue; }
    // Lumpy on top, with two long ridges and a cross furrow.
    const n = hash(Math.round(x * 40), Math.round(y * 40), Math.round(z * 40));
    const k = 1 + (n - 0.5) * 0.1 * Math.min(1, y * 3) + 0.09 * Math.exp(-(((Math.abs(x) - 0.4) / 0.09) ** 2)) * y - 0.05 * Math.exp(-(((z + 0.45) / 0.07) ** 2)) * y;
    dp.setXYZ(i, x * k, y * k, z * k);
  }
  dome.scale(3.1, 1.15, 2.6);
  parts.push(facet(dome, (x, y, z) => {
    if (y < -0.12) return tmpC.copy(BONE_D).lerp(BONE, hash(Math.round(x * 2), 1, Math.round(z * 2)));
    const n = hash(Math.round(x * 2.3), Math.round(y * 5), Math.round(z * 2.3));
    tmpC.copy(WINE).lerp(RUST, n);
    if (y > 0.7) tmpC.lerp(DEEP, 0.3 + n * 0.5);
    if (n > 0.88) tmpC.lerp(BONE, 0.3);
    if (y < 0.3) tmpC.lerp(RIM, 0.35 + n * 0.4);
    return tmpC;
  }));
  // Knobs along the ridges and a row of warts behind the eyes.
  for (const s of [-1, 1]) {
    for (let j = 0; j < 4; j++) {
      const x = s * (1.2 + j * 0.08), z = -2.0 + j * 0.42;
      parts.push(facet(place(new THREE.ConeGeometry(0.2, 0.42 + (j % 2) * 0.14, 4), x, shellY(x, z) + 0.12, z, -0.5), mix(RUST, RIM)));
    }
    for (let j = 0; j < 3; j++) {
      const x = s * (2.0 + j * 0.3), z = -1.35 + j * 0.5;
      parts.push(facet(place(new THREE.TetrahedronGeometry(0.2, 0), x, shellY(x, z) + 0.05, z), mix(DEEP, WINE)));
    }
  }
  coral(parts, -2.3, shellY(-2.3, 0.7) - 0.05, 0.7, 0.9, VIOLET, VIOLET_L, 0.5);
  coral(parts, 2.45, shellY(2.45, -0.5) - 0.05, -0.5, 0.75, AMBER, CORAL_L, -0.5);
  coral(parts, -0.2, shellY(-0.2, -2.0) - 0.05, -2.0, 0.55, CORAL, CORAL_L);
  anemone(parts, -1.75, shellY(-1.75, -1.55) - 0.05, -1.55, 1.0, 0.3);
  anemone(parts, 2.3, shellY(2.3, 1.0) - 0.05, 1.0, 1.1, -0.5);
  anemone(parts, 0.75, shellY(0.75, -2.1) - 0.05, -2.1, 0.8);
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
  f.push(facet(place(new THREE.CylinderGeometry(0.3, 0.46, L1, 5), L1 / 2, 0, 0, 0, 0, -Math.PI / 2), (x, y, z) => {
    tmpC.copy(WINE).lerp(RUST, hash(Math.round(x * 3), 2, Math.round(z * 5)));
    if (y > 0.12) tmpC.lerp(DEEP, 0.45);
    else if (y < -0.12) tmpC.lerp(RIM, 0.45);
    return tmpC;
  }));
  f.push(facet(place(new THREE.OctahedronGeometry(0.5, 0), L1, 0, 0), mix(RUST, RIM)));
  f.push(facet(place(new THREE.ConeGeometry(0.2, 0.9, 4), L1 - 0.1, 0.6, 0, 0, 0, -0.3), () => BONE));
  // Hip socket, a pale band, and a row of spines along the top of the thigh.
  f.push(facet(place(new THREE.OctahedronGeometry(0.56, 0), 0, 0, 0), mix(DEEP, WINE)));
  f.push(facet(place(new THREE.CylinderGeometry(0.33, 0.36, 0.22, 5), L1 * 0.72, 0, 0, 0, 0, -Math.PI / 2), mix(RIM, BONE_D)));
  for (let i = 0; i < 4; i++) f.push(facet(place(new THREE.ConeGeometry(0.1, 0.42 - i * 0.04, 3), 0.55 + i * 0.5, 0.42 - i * 0.03, (i % 2 ? 0.1 : -0.1), 0, 0, -0.25), mix(BONE, RIM)));
  for (const z of [-1, 1]) f.push(facet(place(new THREE.BoxGeometry(L1 * 0.7, 0.06, 0.05), L1 * 0.42, -0.02, z * 0.34), () => DEEP));
  const len = L2 + TIP;
  const t: THREE.BufferGeometry[] = [];
  t.push(facet(place(new THREE.ConeGeometry(0.36, len, 4), len / 2, 0, 0, 0, 0, -Math.PI / 2), (x, y) => {
    tmpC.copy(y > 0 ? WINE : RUST).lerp(BONE, clamp((x - 1.2) / 1.2, 0, 1));
    return tmpC;
  }));
  // Bristles down the shin.
  for (let i = 0; i < 6; i++) {
    const x = 0.35 + i * 0.36;
    t.push(facet(place(new THREE.ConeGeometry(0.035, 0.5, 3), x, 0.3 - x * 0.07, (i % 2 ? 0.12 : -0.12), (i % 2 ? 0.5 : -0.5), 0, -0.5), mix(DARK, DEEP)));
  }
  t.push(facet(place(new THREE.ConeGeometry(0.09, 0.4, 3), 0.25, -0.34, 0, 0, 0, Math.PI + 0.3), () => BONE));
  return { femur: mergeGeometries(f), tibia: mergeGeometries(t) };
}

/** Arm pieces, all pointing along -Z from their joint. */
function armGeometry(): { upper: THREE.BufferGeometry; fore: THREE.BufferGeometry; palm: THREE.BufferGeometry; dactyl: THREE.BufferGeometry } {
  const upper = facet(place(new THREE.CylinderGeometry(0.44, 0.36, 2.0, 5), 0, 0, -1.0, Math.PI / 2), mix(WINE, RUST));
  const fore = mergeGeometries([
    facet(place(new THREE.CylinderGeometry(0.36, 0.52, 1.8, 5), 0, 0, -0.9, Math.PI / 2), mix(WINE, RUST)),
    facet(place(new THREE.ConeGeometry(0.18, 0.7, 4), 0, 0.55, -1.0, -0.4), () => BONE),
    facet(place(new THREE.ConeGeometry(0.13, 0.5, 4), 0, 0.5, -0.45, -0.4), () => BONE),
    facet(place(new THREE.ConeGeometry(0.14, 0.5, 4), 0, 0.58, -1.5, -0.4), () => BONE),
    facet(place(new THREE.CylinderGeometry(0.56, 0.5, 0.2, 5), 0, 0, -1.72, Math.PI / 2), mix(RIM, BONE_D)),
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
  for (let i = 0; i < 5; i++) palmParts.push(facet(place(new THREE.ConeGeometry(0.13 - i * 0.012, 0.42 - i * 0.04, 3), (i % 2 ? 0.07 : -0.07), -0.16 - i * 0.03, -2.2 - i * 0.3), () => BONE));
  // Old scars and knuckle warts.
  for (const s of [-1, 1]) {
    palmParts.push(beam([s * 0.78, 0.55, -0.9], [s * 0.84, -0.15, -1.7], 0.07, () => BONE));
    palmParts.push(beam([s * 0.72, 0.6, -1.35], [s * 0.8, 0.05, -2.0], 0.06, () => RIM));
    palmParts.push(facet(place(new THREE.TetrahedronGeometry(0.2, 0), s * 0.62, 0.75, -1.0), mix(DEEP, WINE)));
    palmParts.push(facet(place(new THREE.TetrahedronGeometry(0.17, 0), s * 0.55, 0.7, -1.9), mix(DEEP, WINE)));
  }
  palmParts.push(facet(place(new THREE.CylinderGeometry(0.7, 0.7, 0.08, 6), 0, 0, -0.4, Math.PI / 2), () => GOLD_L));
  for (let i = 0; i < 6; i++) palmParts.push(facet(place(new THREE.OctahedronGeometry(0.09, 0), Math.cos(i * 1.047) * 0.68, Math.sin(i * 1.047) * 0.68, -0.18), () => GOLD_L));
  // Moving upper finger, pivoting at its base.
  const dParts: THREE.BufferGeometry[] = [];
  dParts.push(facet(place(new THREE.ConeGeometry(0.5, 2.2, 4).scale(0.7, 1, 1), 0, 0.05, -0.95, -Math.PI / 2 - 0.14), tipC(-0.8)));
  for (let i = 0; i < 5; i++) dParts.push(facet(place(new THREE.ConeGeometry(0.13 - i * 0.012, 0.42 - i * 0.04, 3), (i % 2 ? -0.07 : 0.07), -0.3 + i * 0.035, -0.4 - i * 0.3, Math.PI), () => BONE));
  dParts.push(beam([0.3, 0.3, -0.3], [0.2, 0.05, -1.1], 0.06, () => BONE));
  dParts.push(facet(place(new THREE.OctahedronGeometry(0.3, 0), 0, 0.05, 0.05), mix(RIM, BONE_D)));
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
  const puffMat = toonMaterial({ color: '#efdcb0' });
  const bubbleMat = new THREE.MeshBasicMaterial({ color: '#d4f1ff', transparent: true, opacity: 0.75 });

  const bg = bodyGeometry();
  body.add(new THREE.Mesh(bg.shell, shellMat));
  body.add(new THREE.Mesh(bg.glow, lampMat));
  // The soft tide-belly, forward under the face so it shows when the beast rears.
  const belly = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0).scale(1.5, 0.45, 1.6), softMat);
  belly.position.set(0, -0.92, -0.5);
  body.add(belly);

  // Eyes on stalks.
  const stalkG = mergeGeometries([
    facet(place(new THREE.CylinderGeometry(0.13, 0.2, 1.1, 4), 0, 0.55, 0), mix(DARK, WINE)),
    facet(place(new THREE.CylinderGeometry(0.24, 0.24, 0.12, 5), 0, 1.02, 0), mix(RIM, BONE_D)),
    // Slit pupil and a heavy brow.
    facet(place(new THREE.OctahedronGeometry(1, 0).scale(0.13, 0.3, 0.12), 0, 1.35, -0.4), () => DARK),
    facet(place(new THREE.ConeGeometry(0.3, 0.5, 4).scale(1, 1, 0.5), 0, 1.85, 0.12, 0.5), mix(WINE, DEEP)),
  ]);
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
  const antParts: THREE.BufferGeometry[] = [facet(place(new THREE.ConeGeometry(0.09, 3.4, 3), 0, 1.7, 0), (_x, y) => tmpC.copy(RUST).lerp(RIM, clamp(y / 3.4, 0, 1)))];
  // Feathering down both sides.
  for (let i = 0; i < 9; i++) {
    for (const s of [-1, 1]) antParts.push(facet(place(new THREE.ConeGeometry(0.03, 0.42 - i * 0.025, 3), s * 0.14, 0.75 + i * 0.28, 0, 0, 0, -s * 1.0), () => RIM));
  }
  const antG = mergeGeometries(antParts);
  const antennae: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const a = new THREE.Mesh(antG, shellMat);
    a.position.set(s * 0.3, 0.05, -2.5);
    body.add(a);
    antennae.push(a);
  }
  // Short antennules that flick, and a pair of heavy mandibles.
  const flickG = facet(place(new THREE.ConeGeometry(0.06, 1.1, 3), 0, 0.55, 0), mix(RIM, BONE));
  const flicks: THREE.Mesh[] = [];
  const mandG = mergeGeometries([
    facet(place(new THREE.ConeGeometry(0.22, 1.0, 4).scale(1, 1, 0.7), 0, -0.45, 0, Math.PI), (_x, y) => tmpC.copy(BONE_D).lerp(BONE, clamp(-y, 0, 1))),
    facet(place(new THREE.ConeGeometry(0.07, 0.28, 3), 0.12, -0.5, 0, 0, 0, Math.PI / 2), () => BONE),
    facet(place(new THREE.ConeGeometry(0.06, 0.24, 3), 0.1, -0.72, 0, 0, 0, Math.PI / 2), () => BONE),
  ]);
  const mandibles: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const f = new THREE.Mesh(flickG, shellMat);
    f.position.set(s * 0.14, 0.0, -2.55);
    body.add(f);
    flicks.push(f);
    const m = new THREE.Mesh(mandG, shellMat);
    m.position.set(s * 0.95, -0.28, -2.48);
    m.scale.x = -s;
    body.add(m);
    mandibles.push(m);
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

  // Things living on the wreck, in the wreck's own tilted space.
  const wreckG = new THREE.Group();
  wreckG.position.set(0.15, 0.62, 0.55);
  wreckG.rotation.set(-0.09, 0.08, 0.1);
  body.add(wreckG);
  // Kelp streaming off the timber.
  const kelpG = mergeGeometries([
    facet(place(new THREE.ConeGeometry(0.22, 2.6, 3, 3).scale(1, 1, 0.25), 0, 1.3, 0), mix(KELP, KELP_L)),
    facet(place(new THREE.ConeGeometry(0.15, 1.5, 3).scale(1, 1, 0.25), 0.15, 0.7, 0.05, 0, 1, -0.3), mix(KELP_L, KELP)),
  ]);
  const kelp: THREE.Mesh[] = [];
  for (const [x, y, z, sc] of [[-1.75, 1.9, 1.9, 1], [1.8, 1.9, 2.0, 0.8], [-1.4, 1.9, -0.9, 0.75], [1.85, 1.3, -0.2, 0.6], [0.2, 2.6, 0.9, 0.55]]) {
    const m = new THREE.Mesh(kelpG, shellMat);
    m.position.set(x, y, z);
    m.scale.setScalar(sc);
    wreckG.add(m);
    kelp.push(m);
  }
  // Two small crabs that have moved in on the deck.
  const mini: THREE.BufferGeometry[] = [facet(new THREE.OctahedronGeometry(0.22, 0).scale(1.3, 0.55, 1), mix(AMBER, CORAL))];
  for (const s of [-1, 1]) {
    mini.push(facet(place(new THREE.OctahedronGeometry(0.1, 0), s * 0.26, 0.02, -0.2), () => CORAL));
    for (const z of [-0.06, 0.08]) mini.push(facet(place(new THREE.BoxGeometry(0.26, 0.04, 0.04), s * 0.36, -0.05, z, 0, 0, -s * 0.5), () => RUST));
    mini.push(facet(place(new THREE.BoxGeometry(0.03, 0.12, 0.03), s * 0.08, 0.16, -0.12), () => DARK));
  }
  const miniG = mergeGeometries(mini);
  const minis: THREE.Mesh[] = [];
  for (let i = 0; i < 2; i++) {
    const m = new THREE.Mesh(miniG, shellMat);
    wreckG.add(m);
    minis.push(m);
  }
  // A little school of darters circling the mast.
  const fishParts: THREE.BufferGeometry[] = [];
  const FISH = col('#4fbaff'), FISH_B = col('#ffe066');
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + hash(i, 4, 4) * 0.5, rad = 1.5 + hash(i, 8, 2) * 0.7;
    const f = mergeGeometries([
      facet(new THREE.OctahedronGeometry(1, 0).scale(0.07, 0.13, 0.3), (_x, y) => (y < 0 ? FISH_B : FISH)),
      facet(place(new THREE.ConeGeometry(0.12, 0.2, 3).scale(0.3, 1, 1), 0, 0, 0.36, -Math.PI / 2), () => FISH),
    ]);
    fishParts.push(place(f, Math.cos(a) * rad, hash(i, 1, 9) * 1.3, Math.sin(a) * rad, 0, -a));
  }
  const school = new THREE.Mesh(mergeGeometries(fishParts), shellMat);
  school.position.set(-0.2, 3.6, 0.2);
  wreckG.add(school);
  // Bubbles leaking from the cannon.
  const bubbleG = new THREE.OctahedronGeometry(0.09, 0);
  const bubbles: THREE.Mesh[] = [];
  for (let i = 0; i < 7; i++) {
    const m = new THREE.Mesh(bubbleG, bubbleMat);
    wreckG.add(m);
    bubbles.push(m);
  }
  // Sand kicked up where each foot comes down.
  const puffParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const a = i * 1.05;
    puffParts.push(place(new THREE.TetrahedronGeometry(0.2 + hash(i, 6, 6) * 0.18, 0), Math.cos(a) * 0.5, 0.2 + hash(i, 3, 3) * 0.3, Math.sin(a) * 0.5, a, a * 1.3, 0));
  }
  const puffG = mergeGeometries(puffParts);
  const puffs: THREE.Mesh[] = [];
  for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(puffG, puffMat);
    m.visible = false;
    root.add(m);
    puffs.push(m);
  }
  let swim = 0, fizz = 0;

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
    const chew = Math.max(0, Math.sin(time * 2.2)) * Math.max(0, Math.sin(time * 0.31));
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1;
      mandibles[i].rotation.set(0.25 - cur[P.eyeHot] * 0.3, 0, s * (0.15 + chew * 0.3 * life + cur[P.eyeHot] * (0.75 + Math.sin(time * 13) * 0.12) + (1 - life) * 0.35));
      flicks[i].rotation.set(-1.25 + Math.sin(time * 9 + i * 2) * 0.22 * life + (1 - life) * -0.5, 0, -s * (0.25 + Math.sin(time * 7.3 + i) * 0.15 * life));
    }
    // Life on the wreck.
    const alarm = cur[P.eyeHot];
    swim += dt * (0.55 + alarm * 2.2);
    fizz += dt * (0.3 + alarm * 1.1 + (pose === 'attack' ? 0.8 : 0));
    school.rotation.y = swim;
    school.position.y = 3.6 + Math.sin(time * 0.8) * 0.25 + alarm * 0.9;
    school.scale.set(1 + alarm * 0.7, 1, 1 + alarm * 0.7);
    for (let i = 0; i < kelp.length; i++) {
      kelp[i].rotation.set(Math.sin(time * 1.1 + i * 1.9) * 0.16 + cur[P.pitch] * 0.8, i * 1.3, Math.sin(time * 0.8 + i * 2.7) * 0.2 - cur[P.roll] * 0.8);
    }
    for (let i = 0; i < 2; i++) {
      const ph = time * (0.35 + alarm) + i * 2.4;
      const m = minis[i];
      m.position.set(i ? 0.2 + Math.sin(ph) * 1.1 : -1.0 + Math.sin(ph * 0.7) * 0.35, 2.02, i ? -0.3 + Math.sin(ph * 0.5) * 0.35 : 0.2 + Math.sin(ph) * 1.0);
      m.rotation.y = i ? (Math.cos(ph) > 0 ? 0 : Math.PI) : Math.PI / 2 * (Math.cos(ph) > 0 ? 1 : -1);
      m.position.y += Math.abs(Math.sin(ph * 9)) * 0.03;
    }
    for (let i = 0; i < bubbles.length; i++) {
      const t = fizz + i * 0.37;
      const u = t - Math.floor(t);
      const b = bubbles[i];
      const sz = (0.45 + hash(i, 2, 5) * 0.9) * Math.min(1, u * 10) * (u > 0.85 ? (1 - u) / 0.15 : 1) * (0.25 + life * 0.75);
      b.position.set(3.25 + Math.sin(time * 3 + i * 2.1) * 0.12 * u + hash(i, 7, 1) * 0.3 * u, 1.0 + u * u * 4.2 + u * 0.6, 0.4 + Math.cos(time * 2.3 + i) * 0.12 * u);
      b.scale.setScalar(sz * (1 + u * 0.8));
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
        // Dead: legs drawn up and folded, clear of the hull so they still read.
        c.set(L.hip.x + L.side * (1.9 + (L.idx % 2) * 0.3), L.hip.y - 0.5 - (L.idx % 2) * 0.4, L.hip.z * 1.25).applyMatrix4(body.matrix);
        fx += (c.x - fx) * curl; fy += (c.y - fy) * curl; fz += (c.z - fz) * curl;
        if (fy < GROUND) fy = GROUND;
      }
      // Sand puff as the foot lands (walking), or as the whole beast drops into the slam.
      let puff = 0;
      if (walk > 0.05) {
        const p = step + L.phase - Math.floor(step + L.phase);
        if (p < 0.3) puff = Math.sin((p / 0.3) * Math.PI) * walk;
      }
      if (pose === 'attack' && poseTime < 0.7) puff = Math.max(puff, Math.sin((poseTime / 0.7) * Math.PI));
      const pm = puffs[n];
      pm.visible = puff > 0.02;
      if (pm.visible) {
        pm.position.set(fx, GROUND, fz);
        pm.scale.set(0.6 + puff * 1.2, puff * 1.6, 0.6 + puff * 1.2);
        pm.rotation.y = n + puff;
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
