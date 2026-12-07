import * as THREE from 'three';
import { heightAt } from '../world/waves';
import { toonMaterial } from '../render/materials';
import { paint, type Target } from './creatures';
import { SharkPack, STATES, SHARK_LOOT, type SharkEvent, type SharkSnap, type SharkState } from '../shared/sharks';
import { SHARK_HOMES } from '../shared/sites';

/**
 * The Fangfins as you see them. Their brains live in shared/sharks.ts: in an online sea
 * the server runs them for everyone and this draws its updates, smoothed; sailing
 * offline, this runs the same brains itself.
 */

const DELAY = 120; // ms behind the server, so there are always two updates to blend

interface Snap { t: number; s: SharkSnap }

class SharkModel {
  readonly root = new THREE.Group();
  readonly pos = new THREE.Vector3();
  private body = new THREE.Group();
  private tail = new THREE.Group();
  private eyeMat = new THREE.MeshBasicMaterial({ color: '#ffe9a0' });
  private skinMat: THREE.MeshToonMaterial;
  flash = 0;
  state: SharkState = 'patrol';
  hp = 4;
  snaps: Snap[] = [];

  constructor() {
    this.skinMat = toonMaterial({ vertexColors: true });
    const top = new THREE.Color('#5d6f82'), belly = new THREE.Color('#d9dfe6');
    const bodyG = new THREE.IcosahedronGeometry(1, 1);
    bodyG.scale(0.62, 0.7, 2.1);
    this.body.add(new THREE.Mesh(paint(bodyG, (_x, y) => (y < -0.18 ? belly : top)), this.skinMat));
    const snout = new THREE.ConeGeometry(0.5, 1.2, 6);
    snout.rotateX(-Math.PI / 2);
    snout.scale(1, 0.75, 1);
    snout.translate(0, -0.05, -2.4);
    this.body.add(new THREE.Mesh(paint(snout, (_x, y) => (y < -0.12 ? belly : top)), this.skinMat));
    const dorsal = new THREE.ConeGeometry(0.55, 1.4, 3);
    dorsal.scale(0.25, 1, 1);
    dorsal.translate(0, 1.15, 0.1);
    dorsal.rotateX(0.35);
    this.body.add(new THREE.Mesh(paint(dorsal, top.clone().multiplyScalar(0.85)), this.skinMat));
    for (const side of [-1, 1]) {
      const pec = new THREE.ConeGeometry(0.4, 1.3, 3);
      pec.scale(0.25, 1, 1);
      pec.rotateZ(side * 1.9);
      pec.translate(side * 0.85, -0.35, -0.5);
      this.body.add(new THREE.Mesh(paint(pec, top), this.skinMat));
      const eye = new THREE.Mesh(new THREE.OctahedronGeometry(0.1, 0), this.eyeMat);
      eye.position.set(side * 0.38, 0.12, -1.9);
      this.body.add(eye);
    }
    const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.07, 0.5), new THREE.MeshBasicMaterial({ color: '#f4efe6' }));
    jaw.position.set(0, -0.32, -2.05);
    this.body.add(jaw);
    const tailG = new THREE.ConeGeometry(0.6, 1.6, 3);
    tailG.scale(0.2, 1.2, 1);
    tailG.rotateX(Math.PI / 2 + 0.3);
    tailG.translate(0, 0.25, 0.6);
    this.tail.add(new THREE.Mesh(paint(tailG, top), this.skinMat));
    this.tail.position.z = 1.9;
    this.body.add(this.tail);
    this.root.add(this.body);
    this.root.rotation.order = 'YXZ';
    this.root.scale.setScalar(1.1);
  }

  /** Pose the model from a (possibly blended) state. */
  show(s: SharkSnap, yaw: number, pitch: number, dt: number, time: number) {
    const [, x, y, z, , , st, flags, hp] = s;
    this.state = STATES[st];
    this.hp = hp;
    // The server keeps them under a calm sea; the waves you see may sit lower.
    const surface = heightAt(x, z, time);
    this.pos.set(x, this.state === 'dead' ? Math.min(y, surface - 0.4) : Math.min(y, surface - 0.55), z);
    this.root.position.copy(this.pos);
    this.root.rotation.y = yaw;
    this.root.rotation.x = pitch;
    this.root.visible = (flags & 2) !== 0;
    const enraged = (flags & 1) !== 0 && this.state !== 'dead';
    // Belly-up when dead; a shudder during its tell.
    this.body.rotation.z = this.state === 'dead' ? Math.min(Math.PI, this.body.rotation.z + dt * 1.5) : 0;
    this.body.position.x = this.state === 'tell' ? Math.sin(time * 60) * 0.06 : 0;
    this.tail.rotation.y = this.state === 'dead' ? 0 : Math.sin(time * (this.state === 'lunge' ? 22 : 7)) * 0.45;
    this.flash = Math.max(0, this.flash - dt);
    const red = this.state === 'tell' || this.state === 'lunge' || enraged;
    this.eyeMat.color.set(red ? '#ff3b2a' : '#ffe9a0');
    this.skinMat.emissive.setRGB(this.flash > 0 ? 0.8 : enraged ? 0.12 : 0, this.flash > 0 ? 0.2 : 0, 0);
  }
}

const lerpAngle = (a: number, b: number, f: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * f;

export interface SharkHooks {
  /** Send a strike to the sea server (online only). */
  send(msg: unknown): void;
  /** Our sailor id in the sea, or 0 offline. */
  myId(): number;
  online(): boolean;
  onTell(pos: THREE.Vector3): void;
  onBite(dmg: number): void;
  onHit(): void;
  onKill(mine: boolean, pos: THREE.Vector3): void;
  onLoot(items: string[], bestiary: string): void;
}

export class Sharks {
  readonly group = new THREE.Group();
  readonly targets: Target[] = [];
  private models: SharkModel[] = [];
  private local = new SharkPack();

  constructor(private hooks: SharkHooks) {
    this.group.name = 'sharks';
    SHARK_HOMES.forEach((home, id) => {
      const m = new SharkModel();
      // Until the first update, rest where the brains start.
      m.snaps.push({ t: 0, s: [id, home.x + 8, home.y, home.z, 0, 0, 0, 2, 4] });
      this.models.push(m);
      this.group.add(m.root);
      this.targets.push({
        pos: m.pos,
        radius: 1.6,
        alive: () => m.state !== 'dead',
        strike: (dmg, from) => {
          if (m.state === 'dead') return null;
          m.flash = 0.4;
          if (this.hooks.online()) this.hooks.send({ t: 'hitShark', id, dmg });
          else this.apply(this.local.hit(id, dmg, 0, from));
          // The catch, if it dies, comes as an event (for everyone who struck it).
          return null;
        },
      });
    });
  }

  /** Server updates: the sharks some sailor is near. */
  receive(list: SharkSnap[]) {
    const t = performance.now();
    for (const s of list) {
      const m = this.models[s[0]];
      if (!m) continue;
      m.snaps.push({ t, s });
      if (m.snaps.length > 12) m.snaps.shift();
    }
  }

  /** Something a shark did, from the server or the local brains. */
  apply(events: SharkEvent[]) {
    const me = this.hooks.myId();
    for (const ev of events) {
      const m = this.models[ev.shark];
      if (!m) continue;
      if (ev.e === 'tell') this.hooks.onTell(m.pos);
      else if (ev.e === 'bite') { if (ev.prey === me) this.hooks.onBite(ev.dmg); }
      else if (ev.e === 'hit') { m.flash = 0.4; if (ev.by !== me) this.hooks.onHit(); }
      else if (ev.e === 'kill') {
        m.flash = 0.4;
        const mine = ev.by.includes(me);
        this.hooks.onKill(mine, m.pos);
        if (mine) this.hooks.onLoot(SHARK_LOOT.items, SHARK_LOOT.bestiary);
      }
    }
  }

  update(dt: number, time: number, me: { pos: THREE.Vector3; inWater: boolean }) {
    const now = performance.now();
    if (!this.hooks.online()) {
      // Offline: run the brains here, with you as the only prey.
      const events = this.local.step(dt, [{ id: 0, x: me.pos.x, y: me.pos.y, z: me.pos.z, inWater: me.inWater }]);
      this.apply(events);
      for (const s of this.local.snapshot()) {
        const m = this.models[s[0]];
        m.snaps = [{ t: now, s }];
      }
    }
    const at = this.hooks.online() ? now - DELAY : now;
    for (const m of this.models) {
      const list = m.snaps;
      let a = list[0], b = list[0];
      for (let k = 0; k < list.length - 1; k++) {
        if (list[k].t <= at && list[k + 1].t >= at) { a = list[k]; b = list[k + 1]; break; }
        if (list[k + 1].t < at) { a = b = list[k + 1]; }
      }
      const f = b.t > a.t ? (at - a.t) / (b.t - a.t) : 1;
      const s = [...b.s] as SharkSnap;
      // A respawn jumps; anything else blends.
      if (a !== b && Math.hypot(a.s[1] - b.s[1], a.s[3] - b.s[3]) < 20) {
        for (const k of [1, 2, 3]) s[k] = a.s[k] + (b.s[k] - a.s[k]) * f;
      }
      m.show(s, lerpAngle(a.s[4], b.s[4], f), a.s[5] + (b.s[5] - a.s[5]) * f, dt, time);
    }
  }
}
