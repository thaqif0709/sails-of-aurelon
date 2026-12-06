import * as THREE from 'three';
import { toonMaterial } from '../render/materials';

export const SKIN = ['#f3d2b4', '#e0ac84', '#c68a62', '#9a6440', '#6e4428', '#4a2e1c'];
export const HAIR = ['#2a1e16', '#5a3a1e', '#a86a2a', '#d8b46a', '#b84a2a', '#d8d8d0', '#3a3a5a'];
export const CLOTH = ['#b63a32', '#2f4f8a', '#2e6a46', '#d8a23a', '#5a3a6a', '#e8e0d0', '#2a2a30', '#c8743a', '#3a8a8a'];
export const HATS = ['Tricorn', 'Bandana', 'Captain', 'Bare head', 'Straw hat'];

export interface CharacterLook {
  skin: number;
  hair: number;
  beard: number; // 0 none, 1 beard
  coat: number;
  pants: number;
  sash: number;
  hat: number;
  hatColor: number;
}

export const DEFAULT_LOOK: CharacterLook = { skin: 1, hair: 0, beard: 1, coat: 0, pants: 6, sash: 3, hat: 0, hatColor: 6 };

export function randomLook(): CharacterLook {
  const r = (n: number) => Math.floor(Math.random() * n);
  return { skin: r(SKIN.length), hair: r(HAIR.length), beard: r(2), coat: r(CLOTH.length), pants: r(CLOTH.length), sash: r(CLOTH.length), hat: r(HATS.length), hatColor: r(CLOTH.length) };
}

const mat = (hex: string) => toonMaterial({ color: hex });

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
    add(this.head, 0.46, 0.12, 0.44, 0, 0.44, 0.02, hair); // hair cap
    add(this.head, 0.46, 0.3, 0.1, 0, 0.3, 0.2, hair); // back hair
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

  /** Simple procedural animation. speed in units/s. */
  animate(dt: number, opts: { speed: number; airborne?: boolean; swimming?: boolean; steering?: number; wave?: number }) {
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
      this.armL.rotation.x = -1.2 + opts.steering * 0.3;
      this.armR.rotation.x = -1.2 - opts.steering * 0.3;
    }
    if (opts.wave) {
      this.armR.rotation.x = Math.PI;
      this.armR.rotation.z = Math.sin(this.walkPhase * 4) * 0.3;
    }
  }

  setVisible(v: boolean) { this.root.visible = v; }
}
