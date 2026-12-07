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
const LONG_LEN = 1.6, THREAD_LEN = 1.15;
const ROPE_N = 4, ROPE_SEGS = 7, ROPE_LEN = 1.5;
const PETALS = 6;
const FISH = 8, MOTES = 7, FILAMENTS = 5, DRIFT = 90;
/** Bell profile from rim to crown, as [radius, height]. */
const PROFILE = [[RIM_R, RIM_Y], [4.95, 0.2], [4.6, 1.0], [3.9, 1.8], [2.9, 2.45], [1.6, 2.9], [0.001, 3.05]];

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

/** A flat ribbon (facing +Z) through points, used for veins and ribs. */
function ribbon(pts: number[][], w: number, off: number): THREE.BufferGeometry {
  const verts: number[][] = [], tris: number[][] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const p = pts[i], q = pts[i + 1];
    const dx = q[0] - p[0], dy = q[1] - p[1];
    const l = Math.hypot(dx, dy) || 1;
    const lx = (dy / l) * w, ly = (-dx / l) * w;
    const b = verts.length;
    verts.push([p[0] - lx, p[1] - ly, p[2] + off], [p[0] + lx, p[1] + ly, p[2] + off], [q[0] + lx * 0.6, q[1] + ly * 0.6, q[2] + off], [q[0] - lx * 0.6, q[1] - ly * 0.6, q[2] + off]);
    tris.push([b, b + 1, b + 2], [b, b + 2, b + 3]);
  }
  return triGeometry(verts, tris);
}

function hash(x: number, y: number, z: number): number {
  const v = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
  return v - Math.floor(v);
}

/** Height of the bell's skin at a given radius. */
function domeY(r: number): number {
  for (let i = 0; i + 1 < PROFILE.length; i++) {
    const a = PROFILE[i], b = PROFILE[i + 1];
    if (r <= a[0] && r >= b[0]) return a[1] + ((a[0] - r) / (a[0] - b[0])) * (b[1] - a[1]);
  }
  return PROFILE[PROFILE.length - 1][1];
}

interface Chain { base: THREE.Group; joints: THREE.Group[]; phase: number; angle: number; radius: number; lift: number; flex: number }

function build(): MonsterRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

  // ── materials (8) ──
  const bellMat = toonMaterial({ vertexColors: true, transparent: true, opacity: 0.8, side: THREE.DoubleSide });
  const fleshMat = toonMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const glowMat = new THREE.MeshBasicMaterial({ color: '#7ff6ff', vertexColors: true });
  const knotMat = new THREE.MeshBasicMaterial({ color: '#d4ff4f' });
  const coreMat = new THREE.MeshBasicMaterial({ color: '#ffb347' });
  const haloMat = new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending });
  const ringMat = new THREE.MeshBasicMaterial({ color: '#ffd0e0', transparent: true, opacity: 0, depthWrite: false });
  const driftMat = new THREE.PointsMaterial({ color: '#d8fbff', size: 0.24, transparent: true, opacity: 0.75, depthWrite: false });

  const deep = new THREE.Color('#2a3f9a'), mid = new THREE.Color('#3f86c9'), pale = new THREE.Color('#9be8e0'), foam = new THREE.Color('#e6fffb');
  const violet = new THREE.Color('#7a55c8'), lilac = new THREE.Color('#a98be8');
  const plum = new THREE.Color('#5b2a6e'), rose = new THREE.Color('#d9799c'), bone = new THREE.Color('#f1dcc9');
  const shell = new THREE.Color('#bdb5a0'), coral = new THREE.Color('#ff8a5c'), ink = new THREE.Color('#2c1d4f');
  const white = new THREE.Color('#ffffff');
  const sectorOf = (x: number, z: number, shift = 0) => Math.floor(((Math.atan2(x, z) + TAU) % TAU) / (TAU / SECTORS) + shift);
  const lathe = (pts: number[][], seg: number, start = 0, len = TAU) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg, start, len);

  // ── the bell: an inner violet bell inside a faceted outer one, with canals and a frilled rim ──
  const crown = new THREE.Group();
  body.add(crown);
  const glass: THREE.BufferGeometry[] = [];
  glass.push(paintFaces(lathe(PROFILE.slice(1).map(([r, y]) => [r * 0.8, y * 0.82 - 0.05]), SECTORS), (x, y, z, c) => {
    c.copy(sectorOf(x, z, 0.5) % 2 ? violet : lilac).lerp(ink, hash(x, y, z) * 0.25);
  }));
  glass.push(paintFaces(lathe(PROFILE, SECTORS), (x, y, z, c) => {
    const t = THREE.MathUtils.clamp((2.9 - y) / 3.4, 0, 1);
    const h = hash(x, y, z);
    c.copy(sectorOf(x, z) % 2 ? deep : mid).lerp(pale, t * t * 0.75);
    c.lerp(h > 0.5 ? pale : deep, Math.abs(h - 0.5) * 0.36);
    if (y > 2.95) c.copy(rose).lerp(bone, 0.3);
    else if (y < -0.1) c.lerp(foam, 0.45);
  }));
  // Short side canals that fork off halfway down each panel.
  for (let k = 0; k < SECTORS; k++) {
    const a = (k + 0.5) * (TAU / SECTORS);
    const pts = PROFILE.slice(0, 4).map(([r, y]) => [r * 1.006, y + 0.02]);
    for (const off of [-0.09, 0.09]) glass.push(paint(lathe(pts, 1, a + off - 0.012, 0.024), foam));
  }
  // Frill: a ruff of small points flaring from the rim.
  const frillV: number[][] = [], frillT: number[][] = [];
  for (let k = 0; k < SECTORS * 3; k++) {
    const a = (k + 0.5) * (TAU / (SECTORS * 3)), da = (TAU / (SECTORS * 3)) * 0.46;
    const big = k % 3 === 1;
    const rr = RIM_R + (big ? 0.95 : 0.55), yy = RIM_Y - (big ? 0.75 : 0.5);
    const b = frillV.length;
    frillV.push([Math.sin(a - da) * RIM_R, RIM_Y, Math.cos(a - da) * RIM_R], [Math.sin(a + da) * RIM_R, RIM_Y, Math.cos(a + da) * RIM_R], [Math.sin(a) * rr, yy, Math.cos(a) * rr]);
    frillT.push([b, b + 1, b + 2]);
  }
  glass.push(paintFaces(triGeometry(frillV, frillT), (x, y, z, c) => { c.copy(pale).lerp(foam, 0.3 + hash(x, y, z) * 0.6); }));
  crown.add(new THREE.Mesh(mergeGeometries(glass), bellMat));

  // Opaque growth on the bell: lining, main canals, freckles, brood-buds, barnacles and coral.
  const growth: THREE.BufferGeometry[] = [];
  const glowBits: THREE.BufferGeometry[] = [];
  growth.push(paintFaces(lathe([[3.7, -0.2], [3.3, 1.0], [1.9, 1.9], [0.001, 2.25]], SECTORS), (x, y, z, c) => {
    c.copy(sectorOf(x, z, 0.5) % 2 ? plum : rose).lerp(bone, y < 0.5 ? 0.35 : 0);
  }));
  for (let k = 0; k < SECTORS; k++) {
    const pts = PROFILE.map(([r, y]) => [r * 1.012 + 0.02, y + 0.04]);
    growth.push(paint(lathe(pts, 1, k * (TAU / SECTORS) - 0.02, 0.04), (_x, y) => (y > 2.4 ? rose : bone)));
  }
  for (let k = 0; k < 46; k++) {
    const a = rnd() * TAU, r = 1.2 + rnd() * 3.5, s = 0.1 + rnd() * 0.16;
    const g = new THREE.OctahedronGeometry(s, 0);
    g.scale(1, 0.35, 1);
    g.translate(Math.sin(a) * r, domeY(r) + 0.02, Math.cos(a) * r);
    growth.push(paint(g, rnd() > 0.35 ? ink : foam));
  }
  for (let k = 0; k < 6; k++) {
    const a = (k + 0.5) * (TAU / 6);
    const r = k % 2 ? 2.9 : 1.9, s = k % 2 ? 0.62 : 0.48, y = domeY(r) + s * 0.25;
    const g = new THREE.IcosahedronGeometry(s, 0);
    g.scale(1, 0.8, 1);
    g.rotateY(k * 1.3);
    g.translate(Math.sin(a) * r, y, Math.cos(a) * r);
    growth.push(paint(g, (_x, py) => (py > y + s * 0.2 ? bone : rose)));
    const tip = new THREE.OctahedronGeometry(s * 0.3, 0);
    tip.translate(Math.sin(a) * r, y + s * 0.85, Math.cos(a) * r);
    glowBits.push(paint(tip, white));
    // Barnacles crowd each bud; every other one carries a coral sprig.
    for (let b = 0; b < 4; b++) {
      const ba = a + (rnd() - 0.5) * 0.9, br = r + (rnd() - 0.5) * 1.5, bs = 0.7 + rnd() * 0.8;
      const bg = new THREE.CylinderGeometry(0.07 * bs, 0.2 * bs, 0.26 * bs, 5, 1);
      bg.translate(Math.sin(ba) * br, domeY(br) + 0.1 * bs, Math.cos(ba) * br);
      growth.push(paint(bg, (_x, py) => (py > domeY(br) + 0.18 * bs ? ink : shell)));
    }
    if (k % 2) {
      for (let b = 0; b < 4; b++) {
        const cg = new THREE.ConeGeometry(0.09, 0.7 + rnd() * 0.5, 4);
        cg.translate(0, 0.4, 0);
        cg.rotateZ((rnd() - 0.5) * 1.3);
        cg.rotateY(rnd() * TAU);
        const ca = a + 0.33, cr = r + 0.75;
        cg.translate(Math.sin(ca) * cr, domeY(cr), Math.cos(ca) * cr);
        growth.push(paint(cg, (_x, py) => (py > domeY(cr) + 0.55 ? bone : coral)));
      }
    }
  }
  crown.add(new THREE.Mesh(mergeGeometries(growth), fleshMat));
  crown.add(new THREE.Mesh(mergeGeometries(glowBits), glowMat));

  // ── lappets: hinged, veined glass petals round the rim, with a lamp at every joint ──
  const hw = RIM_R * Math.sin(Math.PI / SECTORS) * 0.97;
  const lappetGs = [0, 1].map((odd) => mergeGeometries([
    paintFaces(triGeometry(
      [[-hw, 0, 0], [hw, 0, 0], [hw * 0.8, -1.6, 0.1], [0, -3.1, 0], [-hw * 0.8, -1.6, 0.1], [0, -1.2, 0.5]],
      [[0, 5, 1], [1, 5, 2], [2, 5, 3], [3, 5, 4], [4, 5, 0]],
    ), (x, y, z, c) => { c.copy(odd ? deep : mid).lerp(pale, THREE.MathUtils.clamp(-y / 1.9, 0.25, 1)).lerp(foam, hash(x, y, z + odd) * 0.25); }),
    paint(ribbon([[0, -0.05, 0.03], [0, -1.2, 0.5], [0, -2.95, 0.03]], 0.11, 0.05), foam),
    paint(ribbon([[0, -1.2, 0.5], [hw * 0.72, -1.5, 0.12]], 0.07, 0.05), foam),
    paint(ribbon([[0, -1.2, 0.5], [-hw * 0.72, -1.5, 0.12]], 0.07, 0.05), foam),
    // A smaller inner petal in violet, hanging just behind.
    paintFaces(triGeometry([[-hw * 0.7, 0, -0.25], [hw * 0.7, 0, -0.25], [0, -2.1, -0.45]], [[0, 1, 2]]), (_x, _y, _z, c) => { c.copy(odd ? lilac : violet); }),
  ]));
  const lampG = new THREE.OctahedronGeometry(0.3, 0);
  lampG.scale(1, 1.5, 1);
  const lampPainted = paint(lampG, white);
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
    const lamp = new THREE.Mesh(lampPainted, glowMat);
    body.add(lamp);
    lamps.push(lamp);
  }

  // ── chains: long barbed chimes, thin threads between them, and the four knotted bell-ropes ──
  const segBase = () => new THREE.CylinderGeometry(0.2, 0.15, 1, 4, 1).translate(0, -0.5, 0);
  const segG = paint(segBase(), (_x, y) => (y > -0.25 ? rose : plum));
  const barbs: THREE.BufferGeometry[] = [paint(segBase(), (_x, y) => (y > -0.25 ? rose : plum))];
  for (let b = 0; b < 3; b++) {
    const g = new THREE.ConeGeometry(0.11, 0.6, 3);
    g.translate(0, 0.3, 0);
    g.rotateZ(-1.95);
    g.scale(1, 0.55, 1);
    g.translate(0.14, -0.86, 0);
    g.rotateY(b * (TAU / 3));
    barbs.push(paint(g, bone));
  }
  const segBarbG = mergeGeometries(barbs);
  const ropeParts: THREE.BufferGeometry[] = [paint(new THREE.CylinderGeometry(0.34, 0.34, 1, 5, 1).translate(0, -0.5, 0), (_x, y) => (y > -0.33 ? bone : y > -0.66 ? plum : rose))];
  ropeParts.push(paint(new THREE.CylinderGeometry(0.42, 0.42, 0.07, 5, 1).translate(0, -0.33, 0), ink));
  ropeParts.push(paint(new THREE.CylinderGeometry(0.42, 0.42, 0.07, 5, 1).translate(0, -0.66, 0), ink));
  const ropeG = mergeGeometries(ropeParts);
  const beadGs = ['#ffffff', '#d6ffcf', '#fff0a0'].map((c) => paint(new THREE.OctahedronGeometry(0.26, 0), new THREE.Color(c)));
  const stingG = paint(new THREE.ConeGeometry(0.22, 1.1, 4).rotateX(Math.PI).translate(0, -0.55, 0), (_x, y) => (y < -0.5 ? white : new THREE.Color('#fff0a0')));
  const stubG = paint(new THREE.ConeGeometry(0.2, 0.5, 3).rotateX(Math.PI).translate(0, -0.2, 0), bone);
  const knotG = new THREE.IcosahedronGeometry(0.62, 0);
  const collarParts: THREE.BufferGeometry[] = [];
  for (let b = 0; b < 6; b++) {
    const g = new THREE.ConeGeometry(0.14, 0.75, 3);
    g.translate(0, 0.37, 0);
    g.rotateZ(-2.2);
    g.translate(0.3, 0.55, 0);
    g.rotateY(b * (TAU / 6));
    collarParts.push(paint(g, b % 2 ? bone : rose));
  }
  const collarG = mergeGeometries(collarParts);
  const tasselParts: THREE.BufferGeometry[] = [paint(new THREE.ConeGeometry(0.5, 1.3, 5).translate(0, -0.65, 0), (_x, y) => (y > -0.5 ? bone : rose))];
  for (let b = 0; b < 5; b++) {
    const g = new THREE.ConeGeometry(0.07, 1.1, 3).rotateX(Math.PI).translate(0, -0.55, 0);
    g.rotateZ(0.22);
    g.translate(0.3, -1.2, 0);
    g.rotateY(b * (TAU / 5));
    tasselParts.push(paint(g, plum));
  }
  const tasselG = mergeGeometries(tasselParts);

  function chain(n: number, len: number, geo: (j: number) => THREE.BufferGeometry, angle: number, radius: number, taper: number, width: number): Chain {
    const base = new THREE.Group();
    base.rotation.y = angle;
    body.add(base);
    const joints: THREE.Group[] = [];
    let parent: THREE.Object3D = base;
    for (let j = 0; j < n; j++) {
      const joint = new THREE.Group();
      if (j > 0) joint.position.y = -len;
      const w = (1 - (j / n) * taper) * width;
      const m = new THREE.Mesh(geo(j), fleshMat);
      m.scale.set(w, len, w);
      joint.add(m);
      parent.add(joint);
      joints.push(joint);
      parent = joint;
    }
    return { base, joints, phase: angle * 2.7 + radius, angle, radius, lift: 1, flex: 1 };
  }

  const longs: Chain[] = [];
  const longSegs = [9, 7, 9, 5, 10, 8, 9, 6];
  for (let k = 0; k < longSegs.length; k++) {
    const n = longSegs[k], broken = k === 3 || k === 7;
    const c = chain(n, LONG_LEN, (j) => (j % 2 ? segBarbG : segG), k * (TAU / longSegs.length) + TAU / 24, 4.35, broken ? 0.3 : 0.6, 1);
    for (let j = 2; j < n; j += 2) c.joints[j].add(new THREE.Mesh(beadGs[Math.min(2, Math.floor(j / 3.4))], glowMat));
    const end = new THREE.Mesh(broken ? stubG : stingG, broken ? fleshMat : glowMat);
    end.position.y = -LONG_LEN;
    c.joints[n - 1].add(end);
    longs.push(c);
  }
  // Thin threads of uneven length, hanging just inside the chimes.
  for (let k = 0; k < 10; k++) {
    const n = 3 + Math.floor(rnd() * 4);
    const c = chain(n, THREAD_LEN, () => segG, (k + 0.5) * (TAU / 10) + (rnd() - 0.5) * 0.25, 3.5 + rnd() * 0.7, 0.5, 0.42);
    const bead = new THREE.Mesh(beadGs[k % 3], glowMat);
    bead.position.y = -THREAD_LEN;
    bead.scale.setScalar(0.6);
    c.joints[n - 1].add(bead);
    c.lift = 0.55 + rnd() * 0.25;
    c.flex = 1.6;
    longs.push(c);
  }
  const ropes: Chain[] = [];
  const knots: THREE.Mesh[] = [];
  for (let k = 0; k < ROPE_N; k++) {
    const c = chain(ROPE_SEGS, ROPE_LEN, () => ropeG, k * (TAU / ROPE_N) + TAU / 8, 2.7, 0.25, 1);
    const knot = new THREE.Mesh(knotG, knotMat);
    c.joints[5].add(knot, new THREE.Mesh(collarG, fleshMat));
    knots.push(knot);
    const tassel = new THREE.Mesh(tasselG, fleshMat);
    tassel.position.y = -ROPE_LEN;
    c.joints[ROPE_SEGS - 1].add(tassel);
    ropes.push(c);
  }

  // ── the Clapper Heart: a haloed core in a bud of ribbed petals, with dangling filaments and motes ──
  const stalkParts: THREE.BufferGeometry[] = [paint(new THREE.CylinderGeometry(0.42, 0.28, 5.8, 5, 1).translate(0, -0.7, 0), plum)];
  for (let b = 0; b < 4; b++) stalkParts.push(paint(new THREE.CylinderGeometry(0.5 - b * 0.03, 0.44 - b * 0.03, 0.16, 5, 1).translate(0, 0.6 - b * 1.05, 0), b % 2 ? bone : rose));
  body.add(new THREE.Mesh(mergeGeometries(stalkParts), fleshMat));
  const bud = new THREE.Group();
  bud.position.y = -3.6;
  body.add(bud);
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 0), coreMat);
  core.position.y = -1.45;
  bud.add(core);
  const halo = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), haloMat);
  halo.position.y = -1.45;
  bud.add(halo);
  const petalG = mergeGeometries([
    paintFaces(triGeometry(
      [[0, 0.1, 0.15], [-0.6, -1.3, 1.2], [0.6, -1.3, 1.2], [0, -1.2, 1.5], [0, -3.0, 0.1]],
      [[0, 1, 3], [0, 3, 2], [1, 4, 3], [3, 4, 2]],
    ), (x, y, _z, c) => { c.copy(y > -1 ? plum : rose).lerp(ink, x > 0 ? 0.25 : 0); }),
    paint(ribbon([[0, 0.05, 0.15], [0, -1.2, 1.5], [0, -2.95, 0.1]], 0.1, 0.06), bone),
    paint(ribbon([[0, -1.2, 1.5], [-0.52, -1.3, 1.22]], 0.06, 0.06), bone),
    paint(ribbon([[0, -1.2, 1.5], [0.52, -1.3, 1.22]], 0.06, 0.06), bone),
    paint(new THREE.ConeGeometry(0.1, 0.5, 3).rotateX(Math.PI).translate(0, -3.2, 0.1), bone),
  ]);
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
  const filamentG = new THREE.ConeGeometry(0.07, 2.1, 3).rotateX(Math.PI).translate(0, -1.05, 0);
  const filaments: THREE.Mesh[] = [];
  for (let k = 0; k < FILAMENTS; k++) {
    const f = new THREE.Mesh(filamentG, coreMat);
    const a = k * (TAU / FILAMENTS);
    f.position.set(Math.sin(a) * 0.28, -2.3, Math.cos(a) * 0.28);
    f.scale.y = 0.7 + (k % 3) * 0.25;
    bud.add(f);
    filaments.push(f);
  }
  const moteG = paint(new THREE.OctahedronGeometry(0.13, 0), new THREE.Color('#fff0a0'));
  const motes: THREE.Mesh[] = [];
  for (let k = 0; k < MOTES; k++) {
    const m = new THREE.Mesh(moteG, glowMat);
    bud.add(m);
    motes.push(m);
  }

  // ── life: bell-wrasse sheltering among the ropes, and marine snow drifting round it ──
  const fishTint = [new THREE.Color('#ff9a3c'), new THREE.Color('#ffe066'), new THREE.Color('#ff6f7d')];
  const fishGs = fishTint.map((tint) => mergeGeometries([
    paintFaces(new THREE.OctahedronGeometry(1, 0).scale(0.11, 0.2, 0.42), (_x, _y, z, c) => { c.copy(z < 0 ? tint : foam); }),
    paint(new THREE.ConeGeometry(0.2, 0.28, 3).scale(0.25, 1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5), ink),
  ]));
  const fish: THREE.Mesh[] = [];
  const fishR = new Float32Array(FISH), fishY = new Float32Array(FISH), fishV = new Float32Array(FISH), fishP = new Float32Array(FISH);
  for (let k = 0; k < FISH; k++) {
    const f = new THREE.Mesh(fishGs[k % 3], fleshMat);
    fishR[k] = 1.9 + rnd() * 1.7;
    fishY[k] = -1.6 - rnd() * 4.6;
    fishV[k] = (0.35 + rnd() * 0.35) * (k % 2 ? 1 : -1);
    fishP[k] = rnd() * TAU;
    f.scale.setScalar(1 + rnd() * 0.5);
    body.add(f);
    fish.push(f);
  }
  const driftPos = new Float32Array(DRIFT * 3);
  for (let k = 0; k < DRIFT; k++) {
    const a = rnd() * TAU, r = 2.5 + rnd() * 4.3;
    driftPos[k * 3] = Math.sin(a) * r;
    driftPos[k * 3 + 1] = 3.2 - rnd() * 13;
    driftPos[k * 3 + 2] = Math.cos(a) * r;
  }
  const driftG = new THREE.BufferGeometry();
  driftG.setAttribute('position', new THREE.BufferAttribute(driftPos, 3));
  const drift = new THREE.Points(driftG, driftMat);
  root.add(drift);

  // The Toll's shock ring.
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.05, 4, 28).rotateX(Math.PI / 2), ringMat);
  ring.scale.setScalar(0.01);
  ring.position.y = RIM_Y;
  ring.visible = false;
  root.add(ring);

  // ── animation state (smoothed towards per-pose targets) ──
  const s = { clench: 0, hot: 0, open: 0, raise: 0, spread: 0, limp: 0, fade: 0, tilt: 0, roll: 0, sink: 0, spin: 0, phase: 0, swirl: 0 };
  const cCool = new THREE.Color('#7ff6ff'), cHot = new THREE.Color('#ff2f6a'), cDead = new THREE.Color('#33424a');
  const cCore = new THREE.Color('#ffab3d'), cCoreHot = new THREE.Color('#fff7d6'), cCoreDead = new THREE.Color('#4a2f3a');
  const cKnot = new THREE.Color('#d4ff4f'), cFlush = new THREE.Color('#c81e58'), cWhite = new THREE.Color('#ffffff'), cGrey = new THREE.Color('#5d6b78');
  const cSnow = new THREE.Color('#d8fbff');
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
      rate = 2; pulseAmp = 0;
      tClench = -0.55; tLimp = 1; tFade = d; tOpen = 0.75; tRoll = 0.55; tTilt = 0.2;
      tSink = -Math.min(poseTime * 0.9, 5);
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
    const alarm = Math.min(1, s.raise + s.spread);
    s.swirl += dt * (0.5 + 3.5 * alarm) * live;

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

    // Chimes and threads: sway at rest, hauled up into a crown of hooks for the tell, flung flat to sweep.
    for (let i = 0; i < longs.length; i++) {
      const c = longs[i];
      const a = c.angle + s.spin;
      c.base.rotation.y = a;
      c.base.position.set(Math.sin(a) * c.radius * sxz, rimY - 0.2, Math.cos(a) * c.radius * sxz);
      const calm = live * (1 - 0.7 * s.raise) * c.flex;
      const n = c.joints.length;
      for (let j = 0; j < n; j++) {
        const sway = Math.sin(time * 1.15 + c.phase - j * 0.6) * (0.09 + 0.022 * j) * calm;
        let rx = sway + s.clench * 0.035 * live;
        if (j === 0) rx += (-2.05 * s.raise - 1.42 * s.spread) * c.lift + 0.12 * s.limp;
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
      knots[i].scale.setScalar(1 + 0.12 * Math.sin(time * 4 + i * 1.6) * live);
      knots[i].rotation.y = time * 0.6 + i;
    }

    // The heart, its bud, filaments and orbiting motes.
    const openAng = -1.75 * s.open + Math.sin(time * 1.3) * 0.02 * live;
    for (let i = 0; i < PETALS; i++) petals[i].rotation.x = openAng + Math.sin(time * 2.1 + i * 2.2) * 0.03 * live;
    core.rotation.y = time * 0.8;
    core.rotation.x = time * 0.5;
    const coreS = (0.82 + 0.06 * Math.sin(time * 3.2) + 0.5 * s.hot) * (1 - 0.35 * s.fade);
    core.scale.setScalar(coreS);
    halo.scale.setScalar(coreS * (1.75 + 0.12 * Math.sin(time * 2.3) + 0.5 * s.hot));
    halo.rotation.y = -time * 0.4;
    haloMat.opacity = (0.2 + 0.3 * s.hot + 0.5 * flash) * (1 - s.fade);
    bud.rotation.z = Math.sin(time * 0.9) * 0.05 * live;
    for (let i = 0; i < FILAMENTS; i++) {
      const f = filaments[i];
      f.rotation.x = Math.sin(time * 1.6 + i * 1.3) * 0.22 * live + (Math.cos(i * (TAU / FILAMENTS)) * -0.5) * s.open;
      f.rotation.z = Math.cos(time * 1.3 + i * 2.1) * 0.22 * live + (Math.sin(i * (TAU / FILAMENTS)) * 0.5) * s.open;
    }
    const moteR = 1.85 - 0.35 * s.hot + 1.1 * s.open;
    for (let i = 0; i < MOTES; i++) {
      const a = s.swirl * (1.6 + (i % 3) * 0.5) * (i % 2 ? 1 : -1) + i * 0.9;
      const m = motes[i];
      m.position.set(Math.sin(a) * moteR, -1.45 + Math.sin(a * 0.7 + i * 1.7) * 1.1, Math.cos(a) * moteR);
      m.scale.setScalar((0.8 + 0.5 * Math.sin(time * 5 + i * 2.4)) * (1 - s.fade));
    }

    // Bell-wrasse circle the ropes, and bolt outward when the bell winds up.
    for (let i = 0; i < FISH; i++) {
      const f = fish[i];
      const v = fishV[i];
      const a = fishP[i] + s.swirl * v * 2;
      const r = fishR[i] + alarm * (4.5 + (i % 3)) + Math.sin(time * 0.6 + i) * 0.3;
      f.position.set(Math.sin(a) * r, fishY[i] + Math.sin(time * 0.9 + i * 2) * 0.35 - alarm * 1.5, Math.cos(a) * r);
      f.rotation.y = a + (v > 0 ? -Math.PI / 2 : Math.PI / 2) + Math.sin(time * 9 + i) * 0.25;
      f.visible = s.fade < 0.6;
    }
    // Marine snow: turns lazily, is sucked in during the tell and blown out by the burst.
    drift.rotation.y = time * 0.05 + s.spin * 0.3;
    drift.position.y = s.sink * 0.5 + Math.sin(time * 0.3) * 0.4;
    const dxz = 1 - 0.42 * s.raise + 0.5 * s.spread;
    drift.scale.set(dxz, 1, dxz);
    driftMat.color.copy(cSnow).lerp(cHot, s.hot * 0.6);
    driftMat.opacity = 0.75 * (1 - 0.7 * s.fade);

    // Light: sea-blue at rest, hot rose in the tell, white on a hit, ash when dead.
    const dim = 1 - 0.85 * s.fade;
    glowMat.color.copy(cCool).lerp(cHot, s.hot).lerp(cWhite, flash).lerp(cDead, s.fade);
    knotMat.color.copy(cKnot).lerp(cWhite, flash).lerp(cDead, s.fade);
    coreMat.color.copy(cCore).lerp(cCoreHot, Math.min(1, s.hot * 1.2 + flash)).lerp(cCoreDead, s.fade);
    haloMat.color.copy(cCore).lerp(cHot, s.hot * 0.5);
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
