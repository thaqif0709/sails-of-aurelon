import * as THREE from 'three';
import { toonMaterial } from '../render/materials';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const SKIN = ['#f3d2b4', '#e0ac84', '#c68a62', '#9a6440', '#6e4428', '#4a2e1c'];
export const HAIR = ['#2a1e16', '#5a3a1e', '#a86a2a', '#d8b46a', '#b84a2a', '#d8d8d0', '#3a3a5a'];
export const CLOTH = ['#b63a32', '#2f4f8a', '#2e6a46', '#d8a23a', '#5a3a6a', '#e8e0d0', '#2a2a30', '#c8743a', '#3a8a8a'];
export const HATS = ['Tricorn', 'Bandana', 'Captain', 'Bare head', 'Straw hat'];
export const HAIR_STYLES = ['Short', 'Long', 'Ponytail', 'Braids', 'Bun', 'Curls', 'Cropped'];

export interface CharacterLook {
  skin: number;
  hair: number;
  beard: number; // 0 none, 1 beard
  coat: number;
  pants: number;
  sash: number;
  hat: number;
  hatColor: number;
  /** Hair style, an index into HAIR_STYLES (older saves have none: short). */
  style?: number;
}

export const DEFAULT_LOOK: CharacterLook = { skin: 1, hair: 0, beard: 1, coat: 0, pants: 6, sash: 3, hat: 0, hatColor: 6 };

export function randomLook(): CharacterLook {
  const r = (n: number) => Math.floor(Math.random() * n);
  return { skin: r(SKIN.length), hair: r(HAIR.length), beard: r(2), coat: r(CLOTH.length), pants: r(CLOTH.length), sash: r(CLOTH.length), hat: r(HATS.length), hatColor: r(CLOTH.length), style: r(HAIR_STYLES.length) };
}

const mat = (hex: string) => toonMaterial({ color: hex });
let bakedMat: THREE.MeshToonMaterial | null = null;
const baked = () => (bakedMat ??= toonMaterial({ vertexColors: true }));

/** A chunky low-poly pirate, about 1.8 units tall, feet at the origin, facing -z. */
export class Character {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private legL = new THREE.Group();
  private legR = new THREE.Group();
  private armL = new THREE.Group();
  private armR = new THREE.Group();
  private head = new THREE.Group();
  private hatGroup = new THREE.Group();
  private walkPhase = 0;
  /** Own clock for idle motion, started at a random point so a crowd doesn't move in step. */
  private idleT = Math.random() * 100;
  private idleSeed = Math.random() * 10;
  look: CharacterLook;

  constructor(look: CharacterLook = DEFAULT_LOOK) {
    this.look = { ...look };
    this.root.add(this.body);
    this.build();
  }

  setLook(look: CharacterLook) {
    this.look = { ...look };
    this.body.clear();
    this.legL = new THREE.Group();
    this.legR = new THREE.Group();
    this.armL = new THREE.Group();
    this.armR = new THREE.Group();
    this.head = new THREE.Group();
    this.hatGroup = new THREE.Group();
    this.build();
  }

  private build() {
    const L = this.look;
    const skin = SKIN[L.skin % SKIN.length];
    const coat = CLOTH[L.coat % CLOTH.length];
    const pants = CLOTH[L.pants % CLOTH.length];
    const sash = CLOTH[L.sash % CLOTH.length];
    const hair = HAIR[L.hair % HAIR.length];
    const hatC = CLOTH[L.hatColor % CLOTH.length];
    const add = (parent: THREE.Object3D, w: number, h: number, d: number, x: number, y: number, z: number, hex: string) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(hex));
      m.position.set(x, y, z);
      parent.add(m);
      return m;
    };

    // Legs (pivot at the hip).
    for (const [leg, x] of [[this.legL, -0.17], [this.legR, 0.17]] as const) {
      leg.position.set(x, 0.82, 0);
      add(leg, 0.24, 0.6, 0.26, 0, -0.3, 0, pants);
      add(leg, 0.28, 0.24, 0.36, 0, -0.7, -0.04, '#2a1e18');
      this.body.add(leg);
    }
    // Torso and coat.
    add(this.body, 0.62, 0.62, 0.38, 0, 1.12, 0, coat);
    add(this.body, 0.64, 0.12, 0.4, 0, 0.86, 0, sash);
    add(this.body, 0.6, 0.26, 0.36, 0, 0.7, 0.02, coat); // coat tail
    add(this.body, 0.2, 0.44, 0.02, 0, 1.12, -0.2, '#e8e0d0'); // shirt front
    // Arms (pivot at the shoulder).
    for (const [arm, x] of [[this.armL, -0.41], [this.armR, 0.41]] as const) {
      arm.position.set(x, 1.38, 0);
      add(arm, 0.2, 0.56, 0.22, 0, -0.26, 0, coat);
      add(arm, 0.18, 0.16, 0.18, 0, -0.6, 0, skin);
      this.body.add(arm);
    }
    // Head.
    this.head.position.set(0, 1.46, 0);
    add(this.head, 0.44, 0.44, 0.42, 0, 0.24, 0, skin);
    add(this.head, 0.08, 0.08, 0.02, -0.1, 0.28, -0.215, '#1a1414'); // eyes
    add(this.head, 0.08, 0.08, 0.02, 0.1, 0.28, -0.215, '#1a1414');
    add(this.head, 0.08, 0.1, 0.06, 0, 0.2, -0.24, skin); // nose
    this.hair(add, hair, (L.style ?? 0) % HAIR_STYLES.length);
    if (L.beard) {
      add(this.head, 0.44, 0.16, 0.06, 0, 0.06, -0.21, hair);
      add(this.head, 0.26, 0.12, 0.06, 0, -0.04, -0.2, hair);
    }
    this.body.add(this.head);
    this.head.add(this.hatGroup);
    this.hatGroup.position.y = 0.48;

    switch (L.hat % HATS.length) {
      case 0: { // tricorn
        const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.08, 3), mat(hatC));
        brim.rotation.y = Math.PI;
        this.hatGroup.add(brim);
        add(this.hatGroup, 0.36, 0.22, 0.34, 0, 0.12, 0.02, hatC);
        add(this.hatGroup, 0.38, 0.04, 0.36, 0, 0.04, 0.02, '#d8b46a');
        break;
      }
      case 1: // bandana
        add(this.hatGroup, 0.48, 0.14, 0.46, 0, -0.02, 0, hatC);
        add(this.hatGroup, 0.12, 0.2, 0.08, 0.1, -0.14, 0.26, hatC);
        break;
      case 2: { // captain's hat with a plume
        add(this.hatGroup, 0.7, 0.06, 0.5, 0, 0.02, 0, hatC);
        add(this.hatGroup, 0.44, 0.26, 0.4, 0, 0.16, 0, hatC);
        const plume = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.6, 4), mat('#f2ece0'));
        plume.rotation.z = -1.1;
        plume.position.set(0.26, 0.3, 0.05);
        this.hatGroup.add(plume);
        break;
      }
      case 3: break;
      case 4: { // straw hat
        const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.05, 8), mat('#e0c070'));
        this.hatGroup.add(brim);
        add(this.hatGroup, 0.36, 0.16, 0.36, 0, 0.1, 0, '#e0c070');
        add(this.hatGroup, 0.37, 0.05, 0.37, 0, 0.06, 0, hatC);
        break;
      }
    }
  }

  /**
   * Merge each moving part's boxes into one vertex-coloured mesh: 5 draw calls instead of
   * about 20. For crowds; a baked character can't change its look.
   */
  bake() {
    const parts = [this.body, this.legL, this.legR, this.armL, this.armR];
    const limbs = new Set<THREE.Object3D>(parts.slice(1));
    const shared = baked();
    for (const g of parts) {
      g.updateMatrixWorld(true);
      const inv = g.matrixWorld.clone().invert();
      const geos: THREE.BufferGeometry[] = [];
      const drop: THREE.Mesh[] = [];
      g.traverse((o) => {
        if (o === g || !(o instanceof THREE.Mesh)) return;
        for (let a = o.parent; a && a !== g; a = a.parent) if (limbs.has(a)) return;
        if (limbs.has(o)) return;
        const geo = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone());
        geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
        const c = (o.material as THREE.MeshToonMaterial).color;
        const n = geo.attributes.position.count;
        const col = new Float32Array(n * 3);
        for (let k = 0; k < n; k++) { col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b; }
        geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
        for (const name of Object.keys(geo.attributes)) if (!['position', 'normal', 'color'].includes(name)) geo.deleteAttribute(name);
        geos.push(geo);
        drop.push(o);
      });
      for (const m of drop) m.parent!.remove(m);
      if (geos.length) g.add(new THREE.Mesh(mergeGeometries(geos)!, shared));
    }
    // The head's group is empty now; keep it for nodding.
  }

  /** The hair on the head (front is -Z, the crown at y 0.46 of the head). */
  private hair(add: (p: THREE.Object3D, w: number, h: number, d: number, x: number, y: number, z: number, hex: string) => THREE.Mesh, hair: string, style: number) {
    const H = this.head;
    const tie = '#3a2a22';
    if (style === 6) { add(H, 0.45, 0.04, 0.43, 0, 0.47, 0.01, hair); return; } // cropped close
    if (style === 5) {
      // Curls: a big soft mop with puffs over the ears and at the back.
      add(H, 0.54, 0.2, 0.52, 0, 0.47, 0.02, hair);
      for (const x of [-0.25, 0.25]) add(H, 0.12, 0.26, 0.3, x, 0.3, 0.06, hair);
      add(H, 0.5, 0.34, 0.14, 0, 0.3, 0.22, hair);
      add(H, 0.3, 0.1, 0.1, -0.06, 0.4, -0.24, hair); // a curl over the brow
      return;
    }
    add(H, 0.46, 0.12, 0.44, 0, 0.44, 0.02, hair); // cap
    switch (style) {
      case 1: // long, past the shoulders
        add(H, 0.48, 0.66, 0.1, 0, 0.13, 0.21, hair);
        for (const x of [-0.24, 0.24]) add(H, 0.05, 0.5, 0.3, x, 0.2, 0.05, hair);
        add(H, 0.46, 0.06, 0.06, 0, 0.38, -0.22, hair); // fringe
        break;
      case 2: { // ponytail
        add(H, 0.46, 0.3, 0.1, 0, 0.3, 0.2, hair);
        add(H, 0.12, 0.06, 0.12, 0, 0.34, 0.28, tie);
        const tail = add(H, 0.14, 0.46, 0.12, 0, 0.12, 0.33, hair);
        tail.rotation.x = 0.25;
        break;
      }
      case 3: // two braids over the shoulders
        add(H, 0.46, 0.3, 0.1, 0, 0.3, 0.2, hair);
        for (const x of [-0.2, 0.2]) {
          add(H, 0.1, 0.5, 0.1, x, -0.02, 0.1, hair);
          add(H, 0.08, 0.05, 0.08, x, -0.29, 0.1, tie);
          add(H, 0.07, 0.08, 0.07, x, -0.35, 0.1, hair);
        }
        break;
      case 4: // bun at the back of the crown
        add(H, 0.46, 0.3, 0.1, 0, 0.3, 0.2, hair);
        add(H, 0.24, 0.2, 0.2, 0, 0.44, 0.27, hair);
        add(H, 0.26, 0.04, 0.04, 0, 0.36, 0.25, tie);
        break;
      default: // short
        add(H, 0.46, 0.3, 0.1, 0, 0.3, 0.2, hair);
    }
  }

  /** Simple procedural animation. speed in units/s. */
  animate(dt: number, opts: { speed: number; airborne?: boolean; swimming?: boolean; steering?: number; wave?: number; sit?: boolean; carry?: boolean; fiddle?: boolean; pole?: boolean; rod?: boolean; talk?: number; drink?: boolean }) {
    const sp = Math.min(opts.speed, 6);
    this.walkPhase += dt * (3 + sp * 2.2);
    const swing = Math.min(1, sp / 3) * 0.7;
    let legSwing = Math.sin(this.walkPhase) * swing;
    let armSwing = -legSwing * 0.8;
    this.body.position.y = Math.abs(Math.sin(this.walkPhase)) * 0.05 * Math.min(1, sp);
    this.body.rotation.x = 0;
    if (opts.airborne) { legSwing = 0.5; armSwing = -1.2; }
    if (opts.swimming) {
      this.body.rotation.x = -1.1;
      this.body.position.y = 0.4;
      legSwing = Math.sin(this.walkPhase * 2) * 0.4;
      armSwing = Math.sin(this.walkPhase) * 1.2;
    }
    this.legL.rotation.x = legSwing;
    this.legR.rotation.x = -legSwing;
    this.armL.rotation.x = armSwing;
    this.armR.rotation.x = -armSwing;
    this.armL.rotation.z = 0;
    this.armR.rotation.z = 0;
    if (opts.steering !== undefined) {
      // Both hands forward on the wheel's rim; turning lifts one and drops the other.
      this.armL.rotation.x = 1.35 + opts.steering * 0.35;
      this.armR.rotation.x = 1.35 - opts.steering * 0.35;
      this.armL.rotation.z = -0.18;
      this.armR.rotation.z = 0.18;
      this.legL.rotation.x = this.legR.rotation.x = 0;
    }
    if (opts.sit) {
      // Root at the seat's height: hips on it, shins hanging over the edge.
      this.body.position.y = -0.78;
      this.legL.rotation.x = this.legR.rotation.x = 1.45;
      this.armL.rotation.x = this.armR.rotation.x = 0.5;
    }
    if (opts.carry) { this.armL.rotation.x = this.armR.rotation.x = 1.35; this.armL.rotation.z = -0.25; this.armR.rotation.z = 0.25; }
    if (opts.pole) { this.armR.rotation.x = 2.5; }
    if (opts.rod) { this.armL.rotation.x = this.armR.rotation.x = 1.0; }
    if (opts.fiddle) {
      // Fiddle under the chin, bow arm sawing.
      this.armL.rotation.x = 1.9; this.armL.rotation.z = -0.5;
      this.armR.rotation.x = 1.3; this.armR.rotation.z = 0.6 + Math.sin(this.walkPhase * 2.2) * 0.35;
      this.head.rotation.z = 0.25;
    } else this.head.rotation.z = 0;
    if (opts.wave) {
      this.armR.rotation.x = Math.PI;
      this.armR.rotation.z = Math.sin(this.walkPhase * 4) * 0.3;
    }
    this.idle(dt, opts, sp);
  }

  /**
   * Standing or sitting still: breathe, shift weight, look about. talk > 0.5 is talking
   * (hands going, head bobbing); 0 < talk <= 0.5 is listening (the odd nod); drink raises a mug.
   */
  private idle(dt: number, opts: { airborne?: boolean; swimming?: boolean; steering?: number; wave?: number; sit?: boolean; carry?: boolean; fiddle?: boolean; pole?: boolean; rod?: boolean; talk?: number; drink?: boolean }, sp: number) {
    this.head.rotation.x = 0;
    this.head.rotation.y = 0;
    this.body.rotation.z = 0;
    if (sp > 0.15 || opts.airborne || opts.swimming || opts.steering !== undefined || opts.wave) return;
    const t = (this.idleT += dt), s = this.idleSeed;
    const busy = opts.carry || opts.pole || opts.rod || opts.fiddle;
    // Breathing, and (standing) a slow shift of weight from foot to foot.
    this.body.position.y += Math.sin(t * 1.7 + s) * 0.012;
    if (!opts.sit) this.body.rotation.z = Math.sin(t * 0.45 + s) * 0.03;
    if (!busy) {
      this.armL.rotation.z = -0.07 - 0.03 * Math.sin(t * 1.7 + s);
      this.armR.rotation.z = 0.07 + 0.03 * Math.sin(t * 1.7 + s);
      if (!opts.sit) { this.armL.rotation.x = 0.05 * Math.sin(t * 0.6 + s); this.armR.rotation.x = 0.05 * Math.sin(t * 0.7 + s + 1); }
    }
    // Looking about: two slow waves, so the glances don't repeat.
    const look = Math.sin(t * 0.31 + s) + 0.6 * Math.sin(t * 0.73 + s * 2.3);
    this.head.rotation.y = (opts.fiddle ? 0.15 : 0.32) * look;
    this.head.rotation.x = 0.06 * Math.sin(t * 0.4 + s * 1.7);
    const talk = opts.talk ?? 0;
    if (talk > 0.5 && !busy) {
      // Hands that explain, a head that bobs along.
      const g = Math.max(0, Math.sin(t * 0.9 + s)) ** 0.5;
      this.armR.rotation.x = (opts.sit ? 0.7 : 0.35) + g * (0.55 + 0.25 * Math.sin(t * 4.3 + s));
      this.armR.rotation.z = 0.25 + 0.15 * Math.sin(t * 3.1);
      this.armL.rotation.x = (opts.sit ? 0.6 : 0.2) + g * 0.35 * Math.max(0, Math.sin(t * 2.6 + 1));
      this.armL.rotation.z = -0.2;
      this.head.rotation.x = 0.06 * Math.sin(t * 6.5) - 0.04;
      this.head.rotation.y *= 0.3;
    } else if (talk > 0) {
      // Listening: nods now and then.
      this.head.rotation.y *= 0.25;
      this.head.rotation.x = Math.max(0, Math.sin(t * 0.8 + s)) ** 6 * 0.25 * (0.5 + 0.5 * Math.sin(t * 7));
    }
    if (opts.drink) {
      this.armR.rotation.x = 2.2;
      this.armR.rotation.z = 0.45;
      this.head.rotation.x = -0.3;
    }
  }

  setVisible(v: boolean) { this.root.visible = v; }

  /**
   * Give them something to hold: on the body (fixed to the torso, e.g. a fiddle under the
   * chin) or in a hand (moves with that arm; the hand is at (0, -0.62, 0) of the arm).
   */
  hold(prop: THREE.Object3D, where: 'body' | 'left' | 'right') {
    (where === 'body' ? this.body : where === 'left' ? this.armL : this.armR).add(prop);
  }
}
