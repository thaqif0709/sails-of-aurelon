import * as THREE from 'three';
import { toonMaterial } from '../render/materials';
import { surfaceMaterial } from '../render/surfaces';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { heightAt } from '../world/waves';
import { terrainHeight } from '../world/islands';
import { platformHit } from '../world/collide';
import type { Look } from '../world/daycycle';

export const HULL_COLORS = ['#5a3a26', '#2f3a4a', '#6a2a2a', '#2e4a38', '#3a2a44', '#d8d0c0', '#1c1c22', '#8a5a2e', '#2a5a6a', '#b8862e', '#6a6e72', '#4a2418'];
export const SAIL_COLORS = ['#f2ead8', '#e8c88a', '#c84a3a', '#2c2c34', '#5a8ac8', '#8ac89a', '#d88aa8', '#e8a83a', '#8a6ac8', '#3a6a5a', '#a8a8a0', '#7a3a2a'];
export const TRIM_COLORS = ['#c8a24a', '#e8e0d0', '#3a8a8a', '#a83a3a', '#6a4aa8', '#e8a83a', '#2a2a30', '#4a8a3a', '#3a5aa8', '#d86a8a', '#7ad0d8', '#8a8a8a'];

/** Ship-local geometry. Forward is -z. The main deck is at y = 1.6, the quarterdeck at y = 2.8. */
export const DECK_Y = 1.6;
export const QUARTER_Y = 2.8;
export const QUARTER_Z = 3.6;
export const HELM_POS = new THREE.Vector3(0, QUARTER_Y, 5.2);
export const HALF_LEN = 8;

/** The six guns, three a side: which side (+1 starboard, -1 port) and where along the deck. */
export const GUNS: { side: number; z: number }[] = [-1, 1].flatMap((side) => [-3.0, -0.6, 1.8].map((z) => ({ side, z })));
const GUN_Y = 0.37; // barrel axis above the deck
/** Where the trunnions sit in a gun's own frame (x out through the side). */
const TRUNNION_X = 0.18;
export const GUN_RELOAD = 3;
/** Where a gunner stands to work gun `i`, in ship-local coordinates. */
export function gunStation(i: number): { x: number; z: number } {
  const g = GUNS[i];
  return { x: g.side * (halfWidth(g.z) - 1.95), z: g.z };
}
/** Where planks can spring in a fight, on the main deck clear of the guns and the hatch. */
export const HOLE_SPOTS: { x: number; z: number }[] = [
  { x: -1.3, z: -4.4 }, { x: 1.2, z: -1.8 }, { x: -1.4, z: 0.6 }, { x: 1.3, z: 2.9 }, { x: 0.2, z: -5.6 }, { x: -0.2, z: 2.6 },
];

const HULL_SAMPLES = [-HALF_LEN - 0.3, -6.5, -5, -3.5, -1.5, 0.5, 2.5, 4.5, 6, 7.5];

export function halfWidth(lz: number): number {
  if (lz < -3.5) {
    const t = (-3.5 - lz) / (HALF_LEN - 3.5);
    return Math.max(0.05, 2.55 * (1 - t * t * 0.95));
  }
  if (lz > 6) return 2.55 - (lz - 6) * 0.25;
  return 2.55;
}

export function deckHeight(lz: number): number {
  return lz > QUARTER_Z ? QUARTER_Y : DECK_Y;
}

export interface ShipStyle { hull: number; sail: number; trim: number }

export interface ShipState {
  x: number; z: number; heading: number; speed: number;
  sail: number; rudder: number;
}

/** Surface kinds for the hull's planking (see render/surfaces): 4 strakes, 5 deck planks. */
const STRAKES = 4, DECKING = 5;
let faceKind = STRAKES;
let surfs: number[] = [];
function faceColored(positions: number[], colors: number[], a: number[], b: number[], c: number[], col: THREE.Color) {
  positions.push(...a, ...b, ...c);
  for (let k = 0; k < 3; k++) { colors.push(col.r, col.g, col.b); surfs.push(faceKind, 0, 0, 1); }
}

function buildHull(style: ShipStyle): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  surfs = [];
  faceKind = STRAKES;
  const hull = new THREE.Color(HULL_COLORS[style.hull % HULL_COLORS.length]);
  const hullLight = hull.clone().multiplyScalar(1.25);
  const trim = new THREE.Color(TRIM_COLORS[style.trim % TRIM_COLORS.length]);
  const bottom = new THREE.Color('#7a2e22');
  const deck = new THREE.Color('#a8865a');
  const deck2 = new THREE.Color('#9a7a50');

  const stations: number[] = [];
  for (let z = -HALF_LEN; z <= HALF_LEN + 0.001; z += 1) stations.push(z);
  const top = (z: number) => deckHeight(z) + 0.55 + 0.35 * Math.pow(Math.max(0, -z - 3) / 5, 2);
  const ring = (z: number) => {
    const w = halfWidth(z);
    const yt = top(z);
    return [
      [-w, yt, z], [-w * 0.98, 0.9, z], [-w * 0.82, -0.2, z], [-w * 0.45, -1.0, z], [0, -1.45, z],
      [w * 0.45, -1.0, z], [w * 0.82, -0.2, z], [w * 0.98, 0.9, z], [w, yt, z],
    ];
  };
  for (let s = 0; s < stations.length - 1; s++) {
    const A = ring(stations[s]);
    const B = ring(stations[s + 1]);
    for (let k = 0; k < A.length - 1; k++) {
      const y = (A[k][1] + A[k + 1][1]) / 2;
      let c = y < -0.15 ? bottom : y > 1.5 ? (k === 0 || k === A.length - 2 ? trim : hullLight) : hull;
      if (y > 0.4 && y < 0.95) c = hullLight;
      // Port side winds one way, starboard the other, so all faces point outward.
      faceColored(pos, col, A[k], B[k], B[k + 1], c);
      faceColored(pos, col, A[k], B[k + 1], A[k + 1], c);
    }
  }
  // Stem: the sides narrow to a point at the bow but don't quite meet, so close the gap.
  {
    const P = ring(-HALF_LEN);
    const c0 = [0, 0.2, -HALF_LEN - 0.12];
    for (let k = 0; k < P.length - 1; k++) faceColored(pos, col, c0, P[k], P[k + 1], P[k][1] < -0.15 ? bottom : hull);
    faceColored(pos, col, c0, P[P.length - 1], P[0], hullLight);
  }
  // Transom (stern face).
  const S = ring(HALF_LEN);
  const center = [0, 0.6, HALF_LEN];
  for (let k = 0; k < S.length - 1; k++) faceColored(pos, col, center, S[k + 1], S[k], k < 2 || k > 5 ? hullLight : S[k][1] < -0.15 ? bottom : hull);
  faceColored(pos, col, center, S[0], S[S.length - 1], hullLight);
  // Decks. Split at the quarterdeck step so its floor meets the front wall exactly.
  const deckStations = [...stations, QUARTER_Z].sort((a, b) => a - b);
  faceKind = DECKING;
  for (let s = 0; s < deckStations.length - 1; s++) {
    const z0 = deckStations[s], z1 = deckStations[s + 1];
    const zm = (z0 + z1) / 2;
    const y = deckHeight(zm);
    const w0 = halfWidth(z0) * 0.97, w1 = halfWidth(z1) * 0.97;
    const c = deck;
    faceColored(pos, col, [-w0, y, z0], [w1, y, z1], [w0, y, z0], c);
    faceColored(pos, col, [-w0, y, z0], [-w1, y, z1], [w1, y, z1], c);
  }
  // Quarterdeck front wall.
  faceKind = STRAKES;
  const wq = halfWidth(QUARTER_Z) * 0.97;
  faceColored(pos, col, [-wq, DECK_Y, QUARTER_Z], [wq, DECK_Y, QUARTER_Z], [wq, QUARTER_Y, QUARTER_Z], hullLight);
  faceColored(pos, col, [-wq, DECK_Y, QUARTER_Z], [wq, QUARTER_Y, QUARTER_Z], [-wq, QUARTER_Y, QUARTER_Z], hullLight);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('surf', new THREE.Float32BufferAttribute(surfs, 4));
  g.computeVertexNormals();
  void deck2;
  return g;
}

/**
 * Collects the ship's small fittings (guns, ports, rails, rigging, hatch) as coloured
 * pieces, merged into one mesh so a ship stays a handful of draws.
 */
class Fittings {
  private geos: THREE.BufferGeometry[] = [];
  private m = new THREE.Matrix4();
  add(geo: THREE.BufferGeometry, hex: string, matrix: THREE.Matrix4, kind = 0, grain = new THREE.Vector3(1, 0, 0)) {
    const g = (geo.index ? geo.toNonIndexed() : geo).applyMatrix4(matrix);
    const n = g.attributes.position.count;
    const c = new THREE.Color(hex);
    const col = new Float32Array(n * 3), sf = new Float32Array(n * 4);
    const gd = grain.clone().transformDirection(matrix);
    for (let k = 0; k < n; k++) { col.set([c.r, c.g, c.b], k * 3); sf.set([kind, gd.x, gd.y, gd.z], k * 4); }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('surf', new THREE.BufferAttribute(sf, 4));
    for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'color', 'surf'].includes(a)) g.deleteAttribute(a);
    this.geos.push(g);
  }
  /** A box (w along x, h along y, d along z) placed by a parent matrix and a local offset. */
  box(w: number, h: number, d: number, hex: string, parent: THREE.Matrix4, x = 0, y = 0, z = 0, kind = 0) {
    this.add(new THREE.BoxGeometry(w, h, d), hex, this.m.copy(parent).multiply(new THREE.Matrix4().makeTranslation(x, y, z)), kind);
  }
  /** A cylinder along local x (rt at +x end) placed by a parent matrix. */
  cylX(rt: number, rb: number, len: number, seg: number, hex: string, parent: THREE.Matrix4, x = 0, y = 0, z = 0) {
    const g = new THREE.CylinderGeometry(rt, rb, len, seg).rotateZ(-Math.PI / 2);
    this.add(g, hex, this.m.copy(parent).multiply(new THREE.Matrix4().makeTranslation(x, y, z)));
  }
  /** A wheel on an axle along local z. */
  wheel(r: number, t: number, hex: string, parent: THREE.Matrix4, x: number, y: number, z: number) {
    const g = new THREE.CylinderGeometry(r, r, t, 8).rotateX(Math.PI / 2);
    this.add(g, hex, this.m.copy(parent).multiply(new THREE.Matrix4().makeTranslation(x, y, z)));
  }
  /** A thin beam from a to b (rope, rail, spar). */
  beam(a: THREE.Vector3, b: THREE.Vector3, t: number, hex: string, kind = 0) {
    const d = new THREE.Vector3().subVectors(b, a);
    const len = d.length();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), d.normalize());
    const m = new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
    this.add(new THREE.BoxGeometry(len, t, t), hex, m, kind);
  }
  mesh(mat: THREE.Material): THREE.Mesh {
    return new THREE.Mesh(mergeGeometries(this.geos)!, mat);
  }
}

/** One gun barrel, built about its trunnions with the muzzle along +x: shared by every gun. */
let barrelGeo: THREE.BufferGeometry | null = null;
function barrelGeometry(): THREE.BufferGeometry {
  if (barrelGeo) return barrelGeo;
  const F = new Fittings();
  const iron = '#2a2a30', ironL = '#3c3c44';
  const g = new THREE.Matrix4().makeTranslation(-TRUNNION_X, 0, 0);
  // Tapered, with reinforcing rings, a muzzle swell and the cascabel.
  F.cylX(0.105, 0.165, 1.5, 10, iron, g, 0.5, 0, 0);
  F.cylX(0.17, 0.17, 0.07, 10, ironL, g, -0.2, 0, 0);
  F.cylX(0.15, 0.15, 0.06, 10, ironL, g, 0.38, 0, 0);
  F.cylX(0.135, 0.12, 0.12, 10, ironL, g, 1.2, 0, 0);
  F.cylX(0.05, 0.05, 0.1, 6, iron, g, -0.3, 0, 0);
  F.add(new THREE.SphereGeometry(0.075, 8, 6), iron, new THREE.Matrix4().multiplyMatrices(g, new THREE.Matrix4().makeTranslation(-0.38, 0, 0)));
  barrelGeo = F.mesh(new THREE.MeshBasicMaterial()).geometry;
  return barrelGeo;
}
const MUZZLE_X = 1.26 - TRUNNION_X;
const HOLE_GEO = new THREE.CircleGeometry(0.42, 7).rotateX(-Math.PI / 2);
const SPLINTER_GEO = new THREE.BoxGeometry(0.5, 0.05, 0.11);
const SPOUT_GEO = new THREE.ConeGeometry(0.16, 1, 6).translate(0, 0.5, 0);

function box(w: number, h: number, d: number, color: string) {
  return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), toonMaterial({ color }));
}

export class Ship {
  readonly group = new THREE.Group();
  readonly hull: THREE.Group = new THREE.Group();
  readonly state: ShipState = { x: 0, z: 0, heading: 0, speed: 0, sail: 0, rudder: 0 };
  sailTarget = 0;
  y = 0;
  pitch = 0;
  roll = 0;
  private sailMesh!: THREE.Mesh;
  private sailBase!: Float32Array;
  private sailMat!: THREE.MeshToonMaterial;
  private wheel!: THREE.Group;
  private flag!: THREE.Mesh;
  private lanternMat!: THREE.MeshBasicMaterial;
  readonly light: THREE.PointLight | null;
  private wake: Wake;
  style: ShipStyle;
  grounded = 0;
  /** Each gun's barrel, pivoting on its trunnions, and how long until it is loaded again. */
  private barrels: { pivot: THREE.Group; mesh: THREE.Mesh; recoil: number }[] = [];
  readonly reload = GUNS.map(() => 0);
  /** Sprung planks, as a bitmask over HOLE_SPOTS. */
  holes = 0;
  private holeMeshes: (THREE.Group | null)[] = HOLE_SPOTS.map(() => null);

  constructor(style: ShipStyle, withLight: boolean) {
    this.style = { ...style };
    this.group.add(this.hull);
    this.build();
    this.light = withLight ? new THREE.PointLight('#ffb766', 0, 26, 1.5) : null;
    if (this.light) {
      this.light.position.set(-1.7, 4.4, 7.1);
      this.hull.add(this.light);
    }
    this.wake = new Wake();
  }

  get wakeObject() { return this.wake.points; }

  setStyle(style: ShipStyle) {
    if (style.hull === this.style.hull && style.sail === this.style.sail && style.trim === this.style.trim) return;
    // A copy: the customizer edits the profile's style in place, so keeping that same
    // object would make every later change look like no change at all.
    this.style = { ...style };
    const keep = this.light;
    this.hull.clear();
    this.build();
    if (keep) this.hull.add(keep);
  }

  private build() {
    const mat = surfaceMaterial({ side: THREE.DoubleSide }, { local: true });
    this.hull.add(new THREE.Mesh(buildHull(this.style), mat));
    this.hull.add(this.buildFittings());
    // The barrels sit on their carriages as separate pieces, so a gunner can train them.
    const iron = surfaceMaterial({}, { local: true });
    const was = this.barrels;
    this.barrels = GUNS.map(({ side, z }, i) => {
      const mount = new THREE.Group();
      mount.position.set(side * (halfWidth(z) - 0.95), DECK_Y, z);
      mount.rotation.y = side > 0 ? 0 : Math.PI;
      const pivot = new THREE.Group();
      pivot.position.set(TRUNNION_X, GUN_Y, 0);
      pivot.rotation.order = 'YZX';
      if (was[i]) pivot.rotation.copy(was[i].pivot.rotation);
      const mesh = new THREE.Mesh(barrelGeometry(), iron);
      pivot.add(mesh);
      mount.add(pivot);
      this.hull.add(mount);
      return { pivot, mesh, recoil: 0 };
    });
    this.holeMeshes = HOLE_SPOTS.map(() => null);

    // Rails along both sides.
    const railMat = toonMaterial({ color: '#6a4a30' });
    for (const side of [-1, 1]) {
      for (let z = -6.5; z < HALF_LEN; z += 1) {
        const w = halfWidth(z + 0.5) * side * 0.97;
        const y = deckHeight(z + 0.5);
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.9, 0.16), railMat);
        post.position.set(w, y + 0.45, z + 0.5);
        this.hull.add(post);
      }
    }
    // Mast, yard and boom.
    const wood = '#7a5634';
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.26, 15, 6), toonMaterial({ color: wood }));
    mast.position.set(0, DECK_Y + 7.5, -1.2);
    this.hull.add(mast);
    const yard = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 9, 5), toonMaterial({ color: wood }));
    yard.rotation.z = Math.PI / 2;
    yard.position.set(0, DECK_Y + 13.2, -1.05);
    this.hull.add(yard);
    const crow = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.7, 0.7, 8), toonMaterial({ color: '#6a4a30' }));
    crow.position.set(0, DECK_Y + 11.6 + 3.2, -1.2);
    this.hull.add(crow);
    const sprit = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.16, 6, 5), toonMaterial({ color: wood }));
    // Tilted up and forward, its thin tip holding the jib's front corner.
    sprit.rotation.x = -(Math.PI / 2 - 0.35);
    sprit.position.set(0, DECK_Y + 2.6 - 3 * Math.sin(0.35), -HALF_LEN - 4.2 + 3 * Math.cos(0.35));
    this.hull.add(sprit);

    // Main sail: a segmented sheet that bellies out with the wind.
    const sg = new THREE.PlaneGeometry(8.4, 9.4, 6, 8);
    sg.translate(0, -4.7, 0);
    this.sailBase = Float32Array.from(sg.getAttribute('position').array as Float32Array);
    this.sailMat = toonMaterial({ color: SAIL_COLORS[this.style.sail % SAIL_COLORS.length], side: THREE.DoubleSide });
    this.sailMesh = new THREE.Mesh(sg, this.sailMat);
    this.sailMesh.position.set(0, DECK_Y + 13.1, -0.85);
    this.hull.add(this.sailMesh);

    // Jib: a fixed triangle from bowsprit to mast.
    const jg = new THREE.BufferGeometry();
    jg.setAttribute('position', new THREE.Float32BufferAttribute([0, DECK_Y + 2.6, -HALF_LEN - 4.2, 0, DECK_Y + 12.4, -1.5, 0, DECK_Y + 1.4, -3.2], 3));
    jg.computeVertexNormals();
    this.hull.add(new THREE.Mesh(jg, this.sailMat));

    // Flag.
    const fg = new THREE.PlaneGeometry(1.8, 1.1, 4, 1);
    fg.translate(0.9, 0, 0);
    this.flag = new THREE.Mesh(fg, toonMaterial({ color: TRIM_COLORS[this.style.trim % TRIM_COLORS.length], side: THREE.DoubleSide }));
    this.flag.position.set(0, DECK_Y + 15.3, -1.2);
    this.hull.add(this.flag);

    // Helm wheel.
    this.wheel = new THREE.Group();
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.07, 4, 10), toonMaterial({ color: '#7a5634' }));
    this.wheel.add(rim);
    for (let k = 0; k < 4; k++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.08, 0.08), toonMaterial({ color: '#8a6440' }));
      spoke.rotation.z = (k / 4) * Math.PI;
      this.wheel.add(spoke);
    }
    this.wheel.position.set(HELM_POS.x, HELM_POS.y + 1.15, HELM_POS.z - 0.75);
    this.hull.add(this.wheel);
    const stand = box(0.3, 1.1, 0.3, '#6a4a30');
    stand.position.set(HELM_POS.x, HELM_POS.y + 0.55, HELM_POS.z - 0.85);
    this.hull.add(stand);

    // Stern lantern.
    this.lanternMat = new THREE.MeshBasicMaterial({ color: '#ffc46a' });
    const lantern = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 0), this.lanternMat);
    lantern.position.set(-1.7, QUARTER_Y + 1.6, HALF_LEN - 0.9);
    this.hull.add(lantern);
    const pole = box(0.08, 1.3, 0.08, '#3a3a40');
    pole.position.set(-1.7, QUARTER_Y + 0.75, HALF_LEN - 0.9);
    this.hull.add(pole);

    // Barrels and a crate.
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.9, 7), toonMaterial({ color: '#8a6038' }));
    barrel.position.set(-1.6, DECK_Y + 0.45, 2.6);
    this.hull.add(barrel);
    const b2 = barrel.clone();
    b2.position.set(-1.1, DECK_Y + 0.45, 3.0);
    this.hull.add(b2);
    const crate = box(0.9, 0.9, 0.9, '#9a7448');
    crate.position.set(1.5, DECK_Y + 0.45, -4.2);
    crate.rotation.y = 0.4;
    this.hull.add(crate);
  }

  /**
   * Guns on their carriages run out through ports in the bulwarks, a cap rail along the
   * posts, shrouds and ratlines up to the masthead, and a grated hatch.
   */
  private buildFittings(): THREE.Mesh {
    const F = new Fittings();
    const hullHex = '#' + new THREE.Color(HULL_COLORS[this.style.hull % HULL_COLORS.length]).multiplyScalar(1.25).getHexString();
    const trim = TRIM_COLORS[this.style.trim % TRIM_COLORS.length];
    const iron = '#2a2a30', oak = '#8a5a34', oakD = '#5a3a22', truck = '#4a3020', rope = '#b89a68', tar = '#2e241c';
    const WOOD = 3;
    // ── guns: three a side, each through a port with its lid hinged open above.
    for (const side of [-1, 1]) {
      for (const z of [-3.0, -0.6, 1.8]) {
        const wall = halfWidth(z);
        // Local frame: x points out through the side, origin on the deck.
        const g = new THREE.Matrix4().compose(new THREE.Vector3(side * (wall - 0.95), DECK_Y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), side > 0 ? 0 : Math.PI), new THREE.Vector3(1, 1, 1));
        // Carriage: two stepped cheeks on a bed, axles and four trucks.
        for (const cz of [-0.19, 0.19]) {
          F.box(0.9, 0.24, 0.07, oak, g, -0.05, 0.26, cz, WOOD);
          F.box(0.42, 0.12, 0.07, oak, g, -0.29, 0.43, cz, WOOD);
          F.box(0.12, 0.05, 0.09, iron, g, 0.18, GUN_Y + 0.02, cz); // trunnion cap
        }
        F.box(0.86, 0.06, 0.32, oakD, g, -0.05, 0.15, 0, WOOD);
        for (const ax of [-0.36, 0.26]) {
          F.box(0.1, 0.09, 0.52, oakD, g, ax, 0.12, 0, WOOD);
          for (const wz of [-0.25, 0.25]) F.wheel(0.12, 0.07, truck, g, ax, 0.12, wz);
        }
        // Breeching ropes from the cheeks to the side.
        for (const cz of [-0.24, 0.24]) {
          const a = new THREE.Vector3(-0.1, 0.33, cz).applyMatrix4(g), b = new THREE.Vector3(0.9, 0.42, cz * 1.6).applyMatrix4(g);
          F.beam(a, b, 0.035, rope);
        }
        // The port, painted dark on the outside of the hull, and its lid hinged up.
        const port = new THREE.Matrix4().compose(new THREE.Vector3(side * (wall + 0.012), DECK_Y + GUN_Y, z), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1));
        F.box(0.025, 0.36, 0.52, tar, port);
        F.box(0.03, 0.05, 0.6, trim, port, 0, 0.2, 0);
        F.box(0.03, 0.05, 0.6, trim, port, 0, -0.2, 0);
        const lid = new THREE.Matrix4().compose(new THREE.Vector3(side * (wall + 0.02), DECK_Y + GUN_Y + 0.2, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -side * 1.15), new THREE.Vector3(1, 1, 1));
        F.box(0.05, 0.38, 0.54, hullHex, lid, 0, 0.19, 0, WOOD);
        F.box(0.06, 0.06, 0.56, trim, lid, 0.005, 0.36, 0);
      }
    }
    // ── cap rail along the tops of the posts (each deck level on its own).
    for (const side of [-1, 1]) {
      for (let z = -6.5; z < HALF_LEN - 1; z += 1) {
        const y0 = deckHeight(z + 0.5), y1 = deckHeight(z + 1.5);
        if (y0 !== y1) continue;
        const a = new THREE.Vector3(side * halfWidth(z + 0.5) * 0.97, y0 + 0.92, z + 0.5);
        const b = new THREE.Vector3(side * halfWidth(z + 1.5) * 0.97, y1 + 0.92, z + 1.5);
        F.beam(a.clone().addScaledVector(b.clone().sub(a).normalize(), -0.08), b.clone().addScaledVector(b.clone().sub(a).normalize(), 0.08), 0.13, oakD, WOOD);
      }
    }
    // ── the stem post: a timber up the bow from the keel to above the rail.
    {
      const yTop = DECK_Y + 0.55 + 0.35 * Math.pow((HALF_LEN - 3) / 5, 2) + 0.25;
      F.beam(new THREE.Vector3(0, -1.45, -HALF_LEN + 0.15), new THREE.Vector3(0, -0.4, -HALF_LEN - 0.12), 0.16, oakD, WOOD);
      F.beam(new THREE.Vector3(0, -0.4, -HALF_LEN - 0.12), new THREE.Vector3(0, yTop, -HALF_LEN - 0.14), 0.16, oakD, WOOD);
    }
    // ── shrouds from the chainplates to the masthead, with ratlines to climb.
    const MAST_Z = -1.2, HEAD_Y = DECK_Y + 11.3;
    for (const side of [-1, 1]) {
      const feet = [-2.1, -1.2, -0.3].map((z) => new THREE.Vector3(side * (halfWidth(z) + 0.08), DECK_Y + 0.6, z));
      const head = new THREE.Vector3(side * 0.28, HEAD_Y, MAST_Z);
      for (const f of feet) {
        F.beam(f, head, 0.05, tar);
        F.add(new THREE.CylinderGeometry(0.09, 0.09, 0.07, 8).rotateZ(Math.PI / 2), oakD, new THREE.Matrix4().makeTranslation(f.x, f.y, f.z)); // deadeye
        F.beam(f.clone().setY(DECK_Y - 0.1), f, 0.05, iron); // chainplate
      }
      for (let t = 0.07; t < 0.75; t += 0.06) {
        const a = feet[0].clone().lerp(head, t), b = feet[2].clone().lerp(head, t);
        F.beam(a, b, 0.025, rope);
      }
    }
    // ── a grated hatch abaft the mast.
    const hatch = new THREE.Matrix4().makeTranslation(0, DECK_Y, 1.0);
    F.box(1.3, 0.18, 1.1, oakD, hatch, 0, 0.09, 0, WOOD);
    F.box(1.1, 0.19, 0.9, '#2a1c12', hatch);
    for (let k = -2; k <= 2; k++) {
      F.box(0.05, 0.2, 0.9, oak, hatch, k * 0.2, 0.1, 0);
      F.box(1.1, 0.2, 0.05, oak, hatch, 0, 0.1, k * 0.17);
    }
    return F.mesh(surfaceMaterial({}, { local: true }));
  }

  /** Train gun `i` on a point in the world, as far as its port allows. */
  aimGun(i: number, at: THREE.Vector3) {
    const b = this.barrels[i];
    if (!b) return;
    this.group.updateMatrixWorld(true);
    const d = b.pivot.parent!.worldToLocal(at.clone()).sub(b.pivot.position);
    b.pivot.rotation.y = THREE.MathUtils.clamp(Math.atan2(-d.z, d.x), -0.62, 0.62);
    b.pivot.rotation.z = THREE.MathUtils.clamp(Math.atan2(d.y, Math.hypot(d.x, d.z)), -0.5, 0.42);
  }
  /** Gun `i`'s muzzle and the way it points, in the world. */
  muzzle(i: number, pos: THREE.Vector3, dir: THREE.Vector3) {
    const b = this.barrels[i];
    this.group.updateMatrixWorld(true);
    b.pivot.localToWorld(pos.set(MUZZLE_X, 0, 0));
    b.pivot.localToWorld(dir.set(MUZZLE_X + 1, 0, 0)).sub(pos).normalize();
  }
  /** Gun `i` goes off: it kicks back on its carriage and must be loaded again. */
  fireGun(i: number) {
    const b = this.barrels[i];
    if (!b) return;
    b.recoil = 1;
    this.reload[i] = GUN_RELOAD;
  }
  private showHoles(time: number) {
    for (let k = 0; k < HOLE_SPOTS.length; k++) {
      const open = (this.holes & (1 << k)) !== 0;
      let g = this.holeMeshes[k];
      if (!open) { if (g) g.visible = false; continue; }
      if (!g) {
        g = new THREE.Group();
        g.position.set(HOLE_SPOTS[k].x, DECK_Y + 0.02, HOLE_SPOTS[k].z);
        g.add(new THREE.Mesh(HOLE_GEO, new THREE.MeshBasicMaterial({ color: '#120c08' })));
        const wood = toonMaterial({ color: '#b08a5a' });
        for (let j = 0; j < 5; j++) {
          const sp = new THREE.Mesh(SPLINTER_GEO, wood);
          const a = (j / 5) * Math.PI * 2 + k;
          sp.position.set(Math.cos(a) * 0.42, 0.08, Math.sin(a) * 0.42);
          sp.rotation.set(0, -a, 0.5);
          g.add(sp);
        }
        const water = new THREE.MeshBasicMaterial({ color: '#cfeef2', transparent: true, opacity: 0.75, depthWrite: false });
        for (let j = 0; j < 3; j++) {
          const spout = new THREE.Mesh(SPOUT_GEO, water);
          spout.name = 'spout';
          spout.position.set((j - 1) * 0.14, 0, ((j * 7) % 3 - 1) * 0.1);
          g.add(spout);
        }
        this.hull.add(g);
        this.holeMeshes[k] = g;
      }
      g.visible = true;
      let j = 0;
      for (const c of g.children) if (c.name === 'spout') { c.scale.y = 0.5 + 0.45 * Math.abs(Math.sin(time * 7 + k + j * 2.1)); j++; }
    }
  }

  /** Owner-side sailing physics. */
  simulate(dt: number, wind: { dir: THREE.Vector2; strength: number }) {
    const s = this.state;
    s.sail += (this.sailTarget - s.sail) * Math.min(1, dt * 0.8);
    const fx = -Math.sin(s.heading), fz = -Math.cos(s.heading);
    const c = fx * wind.dir.x + fz * wind.dir.y;
    const eff = THREE.MathUtils.clamp(0.62 + 0.5 * c - 0.38 * c * c, 0.06, 1) * 1.25;
    let target = s.sail * eff * 15 * wind.strength * this.speedMul;
    if (s.sail < 0.05 && this.rowing !== 0) target = this.rowing * 2.2;
    s.speed += (target - s.speed) * Math.min(1, dt * (target > s.speed ? 0.22 : 0.4));
    const turn = s.rudder * (0.12 + Math.min(Math.abs(s.speed), 12) * 0.03);
    const oldHeading = s.heading;
    s.heading += turn * dt * Math.sign(s.speed >= -0.1 ? 1 : -1);
    // A pier or dock is solid: no turning into it, even at rest.
    const wasClear = !this.hullHits(s.x, s.z, oldHeading);
    if (wasClear && this.hullHits(s.x, s.z, s.heading)) s.heading = oldHeading;

    // Grounding: probe the keel ahead.
    const nx = s.x + fx * s.speed * dt;
    const nz = s.z + fz * s.speed * dt;
    const probeAhead = Math.sign(s.speed || 1) * (HALF_LEN + 1);
    const bowH = terrainHeight(nx + fx * probeAhead, nz + fz * probeAhead);
    const midH = terrainHeight(nx, nz);
    const pier = wasClear && this.hullHits(nx, nz, s.heading);
    if (pier && bowH <= -1.3 && midH <= -1.1) {
      // Brushing a pier: slide along it, scraping off speed, rather than stopping dead.
      if (!this.hullHits(nx, s.z, s.heading)) s.x = nx;
      else if (!this.hullHits(s.x, nz, s.heading)) s.z = nz;
      else s.speed *= -0.25;
      if (this.grounded < 0.2 && Math.abs(s.speed) > 3) this.onScrape?.(Math.abs(s.speed));
      s.speed *= 0.97;
      this.grounded = 0.3;
    } else if (bowH > -1.3 || midH > -1.1) {
      // A fresh knock (not one still bouncing off the same rock) scrapes the hull.
      if (this.grounded < 0.2 && Math.abs(s.speed) > 1.5) this.onScrape?.(Math.abs(s.speed));
      s.speed *= -0.25;
      this.grounded = 1;
    } else {
      s.x = nx;
      s.z = nz;
    }
    this.grounded = Math.max(0, this.grounded - dt * 2);
  }
  /** Does the hull at this pose overlap a pier or dock? Samples its outline. */
  hullHits(x: number, z: number, heading: number): boolean {
    const c = Math.cos(heading), sn = Math.sin(heading);
    for (const lz of HULL_SAMPLES) {
      const w = lz <= -HALF_LEN ? 0 : halfWidth(lz);
      for (const lx of w > 0.1 ? [-w, 0, w] : [0]) {
        if (platformHit(x + lx * c + lz * sn, z - lx * sn + lz * c)) return true;
      }
    }
    return false;
  }
  rowing = 0;
  /** Rigging upgrades and hull damage scale the top speed. */
  speedMul = 1;
  /** Called when the ship hits ground at speed (owner side). */
  onScrape?: (speed: number) => void;

  /** Pose the ship on the waves. Runs for every ship, local or remote. */
  float(time: number, dt: number, look: Look, wind: { dir: THREE.Vector2; strength: number }) {
    const s = this.state;
    const fx = -Math.sin(s.heading), fz = -Math.cos(s.heading);
    const rx = -fz, rz = fx;
    const hb = heightAt(s.x + fx * 6, s.z + fz * 6, time);
    const hs = heightAt(s.x - fx * 6, s.z - fz * 6, time);
    const hp = heightAt(s.x - rx * 2.2, s.z - rz * 2.2, time);
    const hr = heightAt(s.x + rx * 2.2, s.z + rz * 2.2, time);
    const k = Math.min(1, dt * 4);
    const targetY = (hb + hs + hp + hr) / 4 - 0.1;
    const targetPitch = Math.atan2(hb - hs, 12);
    const side = Math.sign(rx * wind.dir.x + rz * wind.dir.y);
    const targetRoll = Math.atan2(hp - hr, 4.4) * 0.8 + side * s.sail * 0.06 * Math.min(1, Math.abs(s.speed) / 6);
    this.y += (targetY - this.y) * k;
    this.pitch += (targetPitch - this.pitch) * k;
    this.roll += (targetRoll - this.roll) * k;

    this.group.position.set(s.x, this.y, s.z);
    this.group.rotation.set(0, s.heading, 0);
    this.hull.rotation.set(this.pitch, 0, this.roll);
    if (this.grounded > 0) this.hull.position.x = Math.sin(time * 60) * 0.05 * this.grounded;
    else this.hull.position.x = 0;

    // Sail: furl and belly.
    const pos = this.sailMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const furl = 0.12 + 0.88 * s.sail;
    const belly = (0.4 + 1.6 * wind.strength) * s.sail;
    for (let i = 0; i < pos.count; i++) {
      const bx = this.sailBase[i * 3], by = this.sailBase[i * 3 + 1];
      const u = bx / 4.2, v = -by / 9.4;
      const y = by * furl;
      const z = -belly * (1 - u * u) * Math.sin(Math.PI * Math.min(1, v * furl + 0.05)) + Math.sin(time * 2.2 + v * 3) * 0.04;
      pos.setXYZ(i, bx, y, z);
    }
    pos.needsUpdate = true;
    this.sailMesh.geometry.computeVertexNormals();
    // Backlit sails glow with the sky's tint.
    this.sailMat.emissive.copy(look.sailTint).multiplyScalar(0.18 + 0.12 * look.bloom);

    this.wheel.rotation.z = -s.rudder * 2.2;
    const windAngle = Math.atan2(wind.dir.x, wind.dir.y) - s.heading;
    this.flag.rotation.y = windAngle + Math.PI / 2 + Math.sin(time * 6) * 0.15;
    this.lanternMat.color.setRGB(1, 0.77, 0.42).multiplyScalar(0.3 + look.lanterns * (0.95 + 0.05 * Math.sin(time * 11)));
    if (this.light) this.light.intensity = look.lanterns * 7;

    for (let i = 0; i < this.barrels.length; i++) {
      const b = this.barrels[i];
      this.reload[i] = Math.max(0, this.reload[i] - dt);
      b.recoil = Math.max(0, b.recoil - dt * 2.2);
      b.mesh.position.x = -0.32 * b.recoil * b.recoil;
    }
    this.showHoles(time);
    this.wake.update(dt, this, look, time);
  }
}

/** Foam (by day) or glowing plankton (by night) trailing behind a ship. */
class Wake {
  readonly points: THREE.Points;
  private N = 220;
  private pos: Float32Array;
  private life: Float32Array;
  private head = 0;
  private acc = 0;
  private mat: THREE.PointsMaterial;

  constructor() {
    this.pos = new Float32Array(this.N * 3);
    this.life = new Float32Array(this.N);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.mat = new THREE.PointsMaterial({ size: 0.9, color: '#ffffff', transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
  }

  update(dt: number, ship: Ship, look: Look, time: number) {
    const s = ship.state;
    const fx = -Math.sin(s.heading), fz = -Math.cos(s.heading);
    const spd = Math.abs(s.speed);
    this.acc += dt * spd * 3;
    while (this.acc > 1) {
      this.acc -= 1;
      const i = this.head;
      this.head = (this.head + 1) % this.N;
      const side = Math.random() < 0.5 ? -1 : 1;
      const back = Math.random() * 4;
      this.pos[i * 3] = s.x - fx * (HALF_LEN - back) + fz * side * (1.8 + Math.random());
      this.pos[i * 3 + 2] = s.z - fz * (HALF_LEN - back) - fx * side * (1.8 + Math.random());
      this.life[i] = 1;
    }
    for (let i = 0; i < this.N; i++) {
      if (this.life[i] <= 0) { this.pos[i * 3 + 1] = -999; continue; }
      this.life[i] -= dt * 0.35;
      this.pos[i * 3 + 1] = heightAt(this.pos[i * 3], this.pos[i * 3 + 2], time) + 0.15;
    }
    (this.points.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    const night = look.stars;
    this.mat.color.setRGB(1 - night * 0.75, 1 - night * 0.05, 1 - night * 0.1);
    this.mat.opacity = 0.5 + night * 0.4;
  }
}

/**
 * How far apart two hulls are, treating each as a capsule along its keel (bow to stern,
 * as wide as the beam). Returns the gap (negative when they overlap) and the direction
 * from b to a along which to push a clear.
 */
export function hullGap(a: { x: number; z: number; heading: number }, b: { x: number; z: number; heading: number }) {
  const L = HALF_LEN - 2.2, R = 2.5;
  const seg = (s: { x: number; z: number; heading: number }) => {
    const fx = -Math.sin(s.heading), fz = -Math.cos(s.heading);
    return [s.x - fx * L, s.z - fz * L, s.x + fx * L, s.z + fz * L];
  };
  const [ax0, az0, ax1, az1] = seg(a), [bx0, bz0, bx1, bz1] = seg(b);
  // Closest points between the two keel segments.
  const ux = ax1 - ax0, uz = az1 - az0, vx = bx1 - bx0, vz = bz1 - bz0, wx = ax0 - bx0, wz = az0 - bz0;
  const A = ux * ux + uz * uz, B = ux * vx + uz * vz, C = vx * vx + vz * vz, D = ux * wx + uz * wz, E = vx * wx + vz * wz;
  const den = A * C - B * B;
  let s = den > 1e-6 ? Math.min(1, Math.max(0, (B * E - C * D) / den)) : 0;
  let t = (B * s + E) / C;
  if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -D / A)); } else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (B - D) / A)); }
  let nx = ax0 + ux * s - (bx0 + vx * t), nz = az0 + uz * s - (bz0 + vz * t);
  const d = Math.hypot(nx, nz);
  if (d > 1e-4) { nx /= d; nz /= d; } else { nx = a.x - b.x || 1; nz = a.z - b.z; const m = Math.hypot(nx, nz); nx /= m; nz /= m; }
  return { gap: d - 2 * R, nx, nz };
}
