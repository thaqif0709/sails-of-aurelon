import * as THREE from 'three';
import { heightAt } from '../world/waves';
import { terrainHeight } from '../world/islands';
import type { Target } from './creatures';

/** What a ship's gun does to whatever it hits: far more than a harpoon. */
export const CANNON_DAMAGE = 6;
const SPEED = 62;
const GRAVITY = 7;

interface Ball { mesh: THREE.Mesh; vel: THREE.Vector3; life: number; mine: boolean }
interface Puff { mesh: THREE.Mesh; vel: THREE.Vector3; life: number; max: number; grow: number; mat: THREE.MeshBasicMaterial }

/**
 * Round shot in flight, with the flash and smoke of the guns and the splash where a ball
 * falls short. Your own shot strikes what it meets; other crews' shot is only for show
 * (their own game reports their hits).
 */
export class Cannonade {
  readonly group = new THREE.Group();
  private balls: Ball[] = [];
  private puffs: Puff[] = [];
  private ballGeo = new THREE.SphereGeometry(0.16, 8, 6);
  private puffGeo = new THREE.SphereGeometry(1, 7, 5);
  private ballMat = new THREE.MeshBasicMaterial({ color: '#17171c' });
  onHit: (killed: boolean) => void = () => {};
  onSplash: (at: THREE.Vector3) => void = () => {};

  constructor() { this.group.name = 'cannonade'; }

  fire(from: THREE.Vector3, dir: THREE.Vector3, mine: boolean) {
    const mesh = new THREE.Mesh(this.ballGeo, this.ballMat);
    mesh.position.copy(from);
    this.group.add(mesh);
    this.balls.push({ mesh, vel: dir.clone().normalize().multiplyScalar(SPEED), life: 4, mine });
    // The flash at the muzzle, then smoke rolling out and up.
    this.puff(from, dir.clone().multiplyScalar(3), '#ffd27a', 0.12, 0.25, 9, 1);
    for (let k = 0; k < 6; k++) {
      const v = dir.clone().multiplyScalar(2.5 + k * 1.4).add(new THREE.Vector3((Math.random() - 0.5) * 1.6, 0.6 + Math.random(), (Math.random() - 0.5) * 1.6));
      this.puff(from, v, '#d8d4cc', 1.2 + Math.random() * 0.8, 0.3, 1.1, 0.7);
    }
  }

  private puff(at: THREE.Vector3, vel: THREE.Vector3, color: string, life: number, size: number, grow: number, opacity: number) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
    const mesh = new THREE.Mesh(this.puffGeo, mat);
    mesh.position.copy(at);
    mesh.scale.setScalar(size);
    this.group.add(mesh);
    this.puffs.push({ mesh, vel, life, max: life, grow, mat });
  }

  private splash(at: THREE.Vector3) {
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2;
      this.puff(at, new THREE.Vector3(Math.cos(a) * 1.6, 5 + Math.random() * 3, Math.sin(a) * 1.6), '#eef8fa', 0.7 + Math.random() * 0.3, 0.3, 0.8, 0.85);
    }
    this.onSplash(at);
  }

  update(dt: number, time: number, targets: Target[]) {
    const seg = new THREE.Line3(), closest = new THREE.Vector3(), centre = new THREE.Vector3(), step = new THREE.Vector3();
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      const p = b.mesh.position;
      b.vel.y -= GRAVITY * dt;
      step.copy(b.vel).multiplyScalar(dt);
      let done = false;
      if (b.mine) {
        seg.start.copy(p); seg.end.copy(p).add(step);
        let hit: Target | null = null, best = Infinity;
        for (const t of targets) {
          if (!t.alive()) continue;
          centre.copy(t.pos);
          centre.y += t.lift ?? 0;
          // A ball is a blunt thing: it need only come close.
          const r = t.radius + 0.8;
          if (centre.distanceToSquared(p) > (step.length() + r + 3) ** 2) continue;
          seg.closestPointToPoint(centre, true, closest);
          const d = closest.distanceTo(centre);
          if (d < r && d < best) { best = d; hit = t; }
        }
        if (hit) {
          const res = hit.strike(CANNON_DAMAGE, p);
          this.onHit(!!res);
          this.puff(p, new THREE.Vector3(0, 1.5, 0), '#fff0d0', 0.25, 0.5, 6, 0.9);
          done = true;
        }
      }
      p.add(step);
      b.life -= dt;
      if (!done && p.y < heightAt(p.x, p.z, time) - 0.4) { this.splash(p.clone().setY(heightAt(p.x, p.z, time))); done = true; }
      if (!done && p.y < terrainHeight(p.x, p.z)) { this.puff(p, new THREE.Vector3(0, 2, 0), '#c8b89a', 0.6, 0.4, 2, 0.8); done = true; }
      if (done || b.life <= 0) { this.group.remove(b.mesh); this.balls.splice(i, 1); }
    }
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const f = this.puffs[i];
      f.life -= dt;
      if (f.life <= 0) { this.group.remove(f.mesh); f.mat.dispose(); this.puffs.splice(i, 1); continue; }
      f.mesh.position.addScaledVector(f.vel, dt);
      f.vel.multiplyScalar(Math.max(0, 1 - dt * 1.8));
      f.mesh.scale.addScalar(f.grow * dt);
      f.mat.opacity = Math.min(f.mat.opacity, (f.life / f.max) * 0.85);
    }
  }
}
