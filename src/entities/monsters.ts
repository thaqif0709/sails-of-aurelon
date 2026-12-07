import * as THREE from 'three';
import { terrainHeight } from '../world/islands';
import { heightAt } from '../world/waves';
import type { Target } from './creatures';
import type { MonsterModule, MonsterRig } from './monsters/types';
import knellbloom from './monsters/knellbloom';
import gallowmane from './monsters/gallowmane';
import vesperwick from './monsters/vesperwick';
import wreckback from './monsters/wreckback';
import hushveil from './monsters/hushveil';
import { MonsterPack, MONSTER_HOMES, POSE_LIST, SPECS, type MonsterEvent, type MonsterKind, type MonsterSnap, type Pose } from '../shared/monsters';

/**
 * The great sea monsters as you see them. Their brains live in shared/monsters.ts: online
 * the sea server runs them for everyone and this draws its updates, smoothed; offline,
 * this runs the same brains itself.
 */

const MODULES: Record<MonsterKind, MonsterModule> = { knellbloom, gallowmane, vesperwick, wreckback, hushveil };
const DELAY = 120;

interface Snap { t: number; s: MonsterSnap }

class MonsterView {
  readonly kind: MonsterKind;
  readonly rig: MonsterRig;
  /** The middle of its body: what harpoons aim at. */
  readonly pos = new THREE.Vector3();
  snaps: Snap[] = [];
  pose: Pose = 'idle';
  poseT = 0;
  hp: number;
  exposed = false;
  /** The attack it last wound up. */
  attack = '';
  visible = true;
  /** How far the model's lowest point sits below its origin, and its middle above it. */
  private foot: number;
  private mid: number;

  constructor(kind: MonsterKind) {
    this.kind = kind;
    this.rig = MODULES[kind].build();
    this.hp = SPECS[kind].hp;
    this.rig.animate(0, 0, 'idle', 0);
    this.rig.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.rig.root);
    this.foot = -box.min.y;
    this.mid = (box.min.y + box.max.y) / 2;
    this.rig.root.traverse((o) => { o.frustumCulled = true; });
  }

  show(s: MonsterSnap, yaw: number, dt: number, time: number) {
    const [, x, y, z, , poseIdx, hp, flags] = s;
    const pose = POSE_LIST[poseIdx] ?? 'idle';
    if (pose !== this.pose) { this.pose = pose; this.poseT = 0; }
    this.poseT += dt;
    this.hp = hp;
    this.exposed = (flags & 4) !== 0;
    this.visible = (flags & 2) !== 0;
    const layer = SPECS[this.kind].layer;
    let py = y;
    // Walkers stand on the sand you see; the serpent rides the waves you see.
    if (layer === 'floor') py = terrainHeight(x, z) + this.foot;
    else if (layer === 'surface') py = Math.min(y, heightAt(x, z, time) - 0.6);
    const root = this.rig.root;
    root.position.set(x, py, z);
    root.rotation.y = yaw;
    root.visible = this.visible;
    this.pos.set(x, py + this.mid, z);
    if (this.visible) this.rig.animate(dt, time, this.pose, this.poseT, this.attack);
  }
}

const lerpAngle = (a: number, b: number, f: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * f;

export interface MonsterHooks {
  send(msg: unknown): void;
  myId(): number;
  online(): boolean;
  /** A monster winds up an attack: warn whoever is near. */
  onTell(name: string, attack: string, pos: THREE.Vector3): void;
  onHurt(dmg: number): void;
  /** Our ship was crushed or rammed: hull damage. */
  onRam(dmg: number): void;
  /** A blinding flash from the Vesperwick's lanterns. */
  onFlare(pos: THREE.Vector3): void;
  /** The Hushveil lets go its ink: the water goes dark for anyone close. */
  onInk(pos: THREE.Vector3): void;
  onStruck(mine: boolean, exposed: boolean): void;
  onKill(mine: boolean, name: string, pos: THREE.Vector3): void;
  onLoot(items: string[], bestiary: string): void;
}

export const ATTACK_NAMES: Record<string, string> = {
  toll: 'The Toll', chimes: 'Reaping Chimes', strike: 'Bellows Strike', noose: 'Wake Noose', fluke: 'Fluke Scythe',
  gulp: 'Tidal Gulp', lash: 'Stern Lash', flare: 'Snuff and Flare', hammer: 'Keel Hammer', broadside: 'Silt Broadside', charge: 'Splinter Charge',
  shroud: 'Ink Shroud', grasp: 'Votive Grasp', bolt: 'Hood Bolt',
};

export class Monsters {
  readonly group = new THREE.Group();
  readonly targets: Target[] = [];
  private views: MonsterView[] = [];
  private local = new MonsterPack();

  constructor(private hooks: MonsterHooks) {
    this.group.name = 'monsters';
    MONSTER_HOMES.forEach(({ kind, home }, id) => {
      const v = new MonsterView(kind);
      v.snaps.push({ t: 0, s: [id, home.x, home.y, home.z, 0, 0, SPECS[kind].hp, 2] });
      v.pos.set(home.x, home.y, home.z);
      this.views.push(v);
      this.group.add(v.rig.root);
      this.targets.push({
        pos: v.pos,
        radius: SPECS[kind].radius,
        alive: () => v.pose !== 'dead' && v.visible,
        strike: (dmg) => {
          if (v.pose === 'dead') return null;
          if (this.hooks.online()) this.hooks.send({ t: 'hitMon', id, dmg });
          else this.apply(this.local.hit(id, dmg, 0));
          return null;
        },
      });
    });
  }

  receive(list: MonsterSnap[]) {
    const t = performance.now();
    for (const s of list) {
      const v = this.views[s[0]];
      if (!v) continue;
      v.snaps.push({ t, s });
      if (v.snaps.length > 12) v.snaps.shift();
    }
  }

  apply(events: MonsterEvent[]) {
    const me = this.hooks.myId();
    for (const ev of events) {
      const v = this.views[ev.mon];
      if (!v) continue;
      const spec = SPECS[v.kind];
      if (ev.e === 'tell') { v.attack = ev.attack; this.hooks.onTell(spec.name, ATTACK_NAMES[ev.attack] ?? ev.attack, v.pos); }
      else if (ev.e === 'hurt') { if (ev.prey === me) this.hooks.onHurt(ev.dmg); }
      else if (ev.e === 'ram') { if (ev.prey === me) this.hooks.onRam(ev.dmg); }
      else if (ev.e === 'flare') this.hooks.onFlare(v.pos);
      else if (ev.e === 'ink') this.hooks.onInk(v.pos);
      else if (ev.e === 'struck') this.hooks.onStruck(ev.by === me, ev.dmg > 3);
      else if (ev.e === 'kill') {
        const mine = ev.by.includes(me);
        this.hooks.onKill(mine, spec.name, v.pos);
        if (mine) this.hooks.onLoot(spec.loot.map((l) => l.id), spec.name);
      }
    }
  }

  /** The awake monster nearest to `at`, for the health bar. */
  nearest(at: THREE.Vector3, range = 70): { name: string; title: string; hp: number; max: number; exposed: boolean } | null {
    let best: MonsterView | null = null, bd = range;
    for (const v of this.views) {
      if (!v.visible || v.pose === 'dead') continue;
      const d = v.pos.distanceTo(at);
      if (d < bd) { bd = d; best = v; }
    }
    if (!best) return null;
    const s = SPECS[best.kind];
    return { name: s.name, title: s.title, hp: best.hp, max: s.hp, exposed: best.exposed };
  }

  /** The nearest monster still alive, wherever it is: for the barkeep's rumours. */
  rumour(at: THREE.Vector3): { name: string; title: string; dx: number; dz: number; dist: number } | null {
    let best: MonsterView | null = null, bd = Infinity;
    for (const v of this.views) {
      if (!v.visible || v.pose === 'dead') continue;
      const d = Math.hypot(v.pos.x - at.x, v.pos.z - at.z);
      if (d < bd) { bd = d; best = v; }
    }
    if (!best) return null;
    const s = SPECS[best.kind];
    return { name: s.name, title: s.title, dx: best.pos.x - at.x, dz: best.pos.z - at.z, dist: bd };
  }

  update(dt: number, time: number, me: { pos: THREE.Vector3; inWater: boolean; onShip: boolean }, eye: THREE.Vector3) {
    const now = performance.now();
    if (!this.hooks.online()) {
      this.apply(this.local.step(dt, [{ id: 0, x: me.pos.x, y: me.pos.y, z: me.pos.z, inWater: me.inWater, onShip: me.onShip }]));
      for (const s of this.local.snapshot()) this.views[s[0]].snaps = [{ t: now, s }];
    }
    const at = this.hooks.online() ? now - DELAY : now;
    for (const v of this.views) {
      const list = v.snaps;
      let a = list[0], b = list[0];
      for (let k = 0; k < list.length - 1; k++) {
        if (list[k].t <= at && list[k + 1].t >= at) { a = list[k]; b = list[k + 1]; break; }
        if (list[k + 1].t < at) { a = b = list[k + 1]; }
      }
      const f = b.t > a.t ? (at - a.t) / (b.t - a.t) : 1;
      const s = [...b.s] as MonsterSnap;
      if (a !== b && Math.hypot(a.s[1] - b.s[1], a.s[3] - b.s[3]) < 30) for (const k of [1, 2, 3]) s[k] = a.s[k] + (b.s[k] - a.s[k]) * f;
      // Far away monsters aren't drawn or animated at all.
      const far = Math.hypot(s[1] - eye.x, s[3] - eye.z) > 260;
      v.rig.root.visible = !far;
      if (far) {
        // Not drawn, but keep what it is and where for the harpoon and the health bar.
        v.pose = POSE_LIST[s[5]] ?? 'idle'; v.hp = s[6]; v.visible = (s[7] & 2) !== 0;
        v.pos.set(s[1], s[2], s[3]);
        continue;
      }
      v.show(s, lerpAngle(a.s[4], b.s[4], f), dt, time);
    }
  }
}
