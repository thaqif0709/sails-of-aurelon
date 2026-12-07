import * as THREE from 'three';
import { heightAt } from '../world/waves';
import { terrainHeight } from '../world/islands';
import type { Target } from '../entities/creatures';

type State = 'ready' | 'flying' | 'stuck' | 'reeling';

/**
 * A thrown harpoon on a line: it flies (slower and straighter underwater), strikes the
 * first creature in its path, then reels back to your hand with whatever it caught.
 */
export class Harpoon {
  readonly root = new THREE.Group();
  private spear = new THREE.Group();
  private line: THREE.Line;
  private linePos = new Float32Array(2 * 3);
  private state: State = 'ready';
  private pos = new THREE.Vector3();
  private vel = new THREE.Vector3();
  private travelled = 0;
  private timer = 0;
  private catchMesh: THREE.Mesh;
  private carrying: { items: string[]; bestiary: string } | null = null;
  damage = 1;
  range = 18;
  /** Fired when a reeled-in catch reaches your hand. */
  onCatch: (c: { items: string[]; bestiary: string }) => void = () => {};
  onThrow: () => void = () => {};
  onStrike: (killed: boolean) => void = () => {};

  constructor() {
    const wood = new THREE.MeshBasicMaterial({ color: '#8a6a44' });
    const iron = new THREE.MeshBasicMaterial({ color: '#c8ccd2' });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.6, 4), wood);
    shaft.rotation.x = Math.PI / 2;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.35, 4), iron);
    tip.rotation.x = -Math.PI / 2;
    tip.position.z = -0.95;
    const barb = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.03, 0.08), iron);
    barb.position.z = -0.75;
    this.spear.add(shaft, tip, barb);
    this.catchMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.3, 0), new THREE.MeshBasicMaterial({ color: '#ffd27a' }));
    this.catchMesh.scale.set(0.6, 0.7, 1.2);
    this.catchMesh.position.z = -0.9;
    this.catchMesh.visible = false;
    this.spear.add(this.catchMesh);
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(this.linePos, 3));
    this.line = new THREE.Line(lg, new THREE.LineBasicMaterial({ color: '#e8dcc0' }));
    this.line.frustumCulled = false;
    this.root.add(this.spear, this.line);
    this.root.visible = false;
  }

  get ready() { return this.state === 'ready'; }

  fire(from: THREE.Vector3, dir: THREE.Vector3, time: number) {
    if (this.state !== 'ready') return;
    const under = from.y < heightAt(from.x, from.z, time);
    this.pos.copy(from);
    this.vel.copy(dir).normalize().multiplyScalar(under ? 24 : 42);
    this.travelled = 0;
    this.state = 'flying';
    this.carrying = null;
    this.catchMesh.visible = false;
    this.root.visible = true;
    this.onThrow();
  }

  update(dt: number, time: number, hand: THREE.Vector3, targets: Target[]) {
    if (this.state === 'ready') { this.root.visible = false; return; }
    if (this.state === 'flying') {
      const under = this.pos.y < heightAt(this.pos.x, this.pos.z, time);
      if (under) this.vel.multiplyScalar(1 - dt * 0.8);
      else this.vel.y -= 7 * dt;
      const step = this.vel.clone().multiplyScalar(dt);
      const len = step.length();
      // Sweep for creatures along this step.
      const seg = new THREE.Line3(this.pos.clone(), this.pos.clone().add(step));
      const closest = new THREE.Vector3();
      let hit: Target | null = null;
      let best = Infinity;
      const centre = new THREE.Vector3();
      for (const t of targets) {
        if (!t.alive()) continue;
        centre.copy(t.pos);
        centre.y += t.lift ?? 0;
        if (centre.distanceToSquared(this.pos) > (len + t.radius + 3) ** 2) continue;
        seg.closestPointToPoint(centre, true, closest);
        const d = closest.distanceTo(centre);
        if (d < t.radius && d < best) { best = d; hit = t; }
      }
      this.pos.add(step);
      this.travelled += len;
      if (hit) {
        const res = hit.strike(this.damage, hand);
        this.onStrike(!!res);
        if (res) { this.carrying = res; this.catchMesh.visible = true; }
        this.state = 'reeling';
      } else if (this.pos.y < terrainHeight(this.pos.x, this.pos.z) + 0.05) {
        this.state = 'stuck';
        this.timer = 0.35;
      } else if (this.travelled > this.range) {
        this.state = 'reeling';
      }
    } else if (this.state === 'stuck') {
      this.timer -= dt;
      if (this.timer <= 0) this.state = 'reeling';
    } else if (this.state === 'reeling') {
      const to = hand.clone().sub(this.pos);
      const d = to.length();
      const s = 30 * dt;
      if (d <= s + 0.3) {
        this.state = 'ready';
        this.root.visible = false;
        if (this.carrying) this.onCatch(this.carrying);
        this.carrying = null;
        return;
      }
      this.pos.addScaledVector(to, s / d);
      this.vel.copy(to).multiplyScalar(-1);
    }
    // Spear points along its travel; the line runs from your hand.
    this.spear.position.copy(this.pos);
    if (this.vel.lengthSq() > 0.001) this.spear.lookAt(this.pos.clone().sub(this.vel));
    this.linePos.set([hand.x, hand.y, hand.z, this.pos.x, this.pos.y, this.pos.z]);
    (this.line.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  }
}
