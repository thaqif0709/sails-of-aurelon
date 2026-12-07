import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ISLANDS, terrainHeight } from '../world/islands';
import { heightAt } from '../world/waves';
import { rng } from '../world/noise';
import { toonMaterial } from '../render/materials';

/**
 * Small things to hunt: schools of reef fish and Shellback crabs on the beaches. They are
 * scenery with a catch, so each client simulates its own; the Fangfins are shared (sharks.ts).
 */

/** Something the harpoon can strike. */
export interface Target {
  pos: THREE.Vector3;
  radius: number;
  /** Height of the body's middle above pos (pos is at the feet for walkers). */
  lift?: number;
  alive(): boolean;
  /** Returns what the strike yields, if it killed: item ids, and a bestiary name. */
  strike(damage: number, from: THREE.Vector3): { items: string[]; bestiary: string } | null;
}

export interface Prey {
  /** Where the player is, and whether they're in the water (fish flee swimmers). */
  pos: THREE.Vector3;
  inWater: boolean;
}

export function paint(g: THREE.BufferGeometry, color: THREE.Color | ((x: number, y: number, z: number) => THREE.Color)): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  geo.deleteAttribute('uv');
  geo.computeVertexNormals();
  const pos = geo.getAttribute('position');
  const arr = new Float32Array(pos.count * 3);
  for (let k = 0; k < pos.count; k++) {
    const c = typeof color === 'function' ? color(pos.getX(k), pos.getY(k), pos.getZ(k)) : color;
    arr[k * 3] = c.r; arr[k * 3 + 1] = c.g; arr[k * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

// ───────────────────────── fish ─────────────────────────

interface Species { id: string; name: string; tint: string; belly: string; size: number; minDepth: number; maxDepth: number; schools: number; per: number }

const SPECIES: Species[] = [
  { id: 'darter', name: 'Reef darter', tint: '#3fb6ff', belly: '#ffe066', size: 0.5, minDepth: 2, maxDepth: 10, schools: 3, per: 9 },
  { id: 'silverscale', name: 'Silverscale', tint: '#b8c8d8', belly: '#f4f8ff', size: 0.75, minDepth: 5, maxDepth: 16, schools: 2, per: 7 },
  { id: 'sunfin', name: 'Sunfin', tint: '#ff8a3a', belly: '#ffd27a', size: 0.9, minDepth: 9, maxDepth: 26, schools: 1, per: 5 },
];

function fishGeometry(s: Species): THREE.BufferGeometry {
  const tint = new THREE.Color(s.tint), belly = new THREE.Color(s.belly);
  const body = new THREE.OctahedronGeometry(0.5, 0);
  body.scale(0.45, 0.55, 1.1);
  const tail = new THREE.ConeGeometry(0.35, 0.5, 3, 1);
  tail.rotateX(-Math.PI / 2);
  tail.scale(0.25, 1.2, 1);
  tail.translate(0, 0, 0.75);
  const fin = new THREE.ConeGeometry(0.18, 0.4, 3, 1);
  fin.translate(0, 0.38, 0.1);
  fin.scale(0.3, 1, 1.2);
  const parts = [
    paint(body, (_x, y) => (y < -0.05 ? belly : tint)),
    paint(tail, tint.clone().multiplyScalar(0.85)),
    paint(fin, tint.clone().multiplyScalar(0.8)),
  ];
  const g = mergeGeometries(parts)!;
  g.scale(s.size, s.size, s.size);
  return g;
}

interface Fish { pos: THREE.Vector3; vel: THREE.Vector3; alive: boolean; respawn: number; phase: number }
interface School { species: Species; home: THREE.Vector3; center: THREE.Vector3; goal: THREE.Vector3; fish: Fish[]; mesh: THREE.InstancedMesh; index: number }

// ───────────────────────── the creatures module ─────────────────────────

export class Creatures {
  readonly group = new THREE.Group();
  readonly targets: Target[] = [];
  private schools: School[] = [];
  private crabs: Crab[] = [];

  constructor(reefSpots: THREE.Vector3[]) {
    this.group.name = 'creatures';
    const r = rng(2024);
    const fishMat = toonMaterial({ vertexColors: true });
    // Fish schools over the reefs.
    for (const sp of SPECIES) {
      const homes: THREE.Vector3[] = [];
      for (const isl of ISLANDS) {
        for (let k = 0; k < sp.schools; k++) {
          // A spot on this island's shelf at the right depth.
          for (let tries = 0; tries < 40; tries++) {
            const a = r() * Math.PI * 2, rad = isl.r * (0.9 + r() * 0.8);
            const x = isl.x + Math.cos(a) * rad, z = isl.z + Math.sin(a) * rad;
            const g = terrainHeight(x, z);
            if (-g > sp.minDepth + 2 && -g < sp.maxDepth + 6) {
              homes.push(new THREE.Vector3(x, Math.max(g + 2, -sp.maxDepth), z));
              break;
            }
          }
        }
      }
      for (const spot of reefSpots) if (sp.id === 'darter' && r() < 0.5) homes.push(spot.clone());
      const total = homes.length * sp.per;
      if (!total) continue;
      const mesh = new THREE.InstancedMesh(fishGeometry(sp), fishMat, total);
      mesh.frustumCulled = false;
      this.group.add(mesh);
      let index = 0;
      for (const home of homes) {
        const fish: Fish[] = [];
        for (let k = 0; k < sp.per; k++) {
          fish.push({
            pos: home.clone().add(new THREE.Vector3((r() - 0.5) * 4, (r() - 0.5) * 2, (r() - 0.5) * 4)),
            vel: new THREE.Vector3(r() - 0.5, 0, r() - 0.5),
            alive: true, respawn: 0, phase: r() * 10,
          });
        }
        const school: School = { species: sp, home, center: home.clone(), goal: home.clone(), fish, mesh, index };
        index += sp.per;
        this.schools.push(school);
        for (const f of fish) {
          this.targets.push({
            pos: f.pos,
            radius: 0.5 * sp.size + 0.25,
            alive: () => f.alive,
            strike: () => {
              if (!f.alive) return null;
              f.alive = false;
              f.respawn = 90;
              return { items: [sp.id], bestiary: sp.name };
            },
          });
        }
      }
    }
    // Shellback crabs on sandy beaches.
    for (const isl of ISLANDS) {
      if (isl.kind === 'rocky') continue;
      let made = 0;
      for (let tries = 0; tries < 200 && made < 5; tries++) {
        const a = r() * Math.PI * 2, rad = isl.r * (0.5 + r() * 0.7);
        const x = isl.x + Math.cos(a) * rad, z = isl.z + Math.sin(a) * rad;
        const g = terrainHeight(x, z);
        if (g < 0.3 || g > 1.6) continue;
        const crab = new Crab(new THREE.Vector3(x, g, z), isl.seed + tries);
        this.crabs.push(crab);
        this.group.add(crab.root);
        this.targets.push(crab.target);
        made++;
      }
    }
  }

  update(dt: number, time: number, prey: Prey, cam: THREE.Vector3) {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), zero = new THREE.Vector3(0, 0, 0);
    const fwd = new THREE.Vector3(0, 0, -1);
    const dir = new THREE.Vector3();
    // Fish can't be seen through the sea from above it: skip drawing and moving them.
    const under = cam.y < 1.5;
    for (const sc of this.schools) sc.mesh.visible = under;
    for (const sc of under ? this.schools : []) {
      const far = sc.home.distanceTo(cam) > 160;
      // Wander the goal around home; flee from the player.
      if (sc.center.distanceTo(sc.goal) < 2 || Math.random() < dt * 0.05) {
        sc.goal.copy(sc.home).add(new THREE.Vector3((Math.random() - 0.5) * 18, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 18));
        const g = terrainHeight(sc.goal.x, sc.goal.z);
        sc.goal.y = THREE.MathUtils.clamp(sc.goal.y, g + 1.2, heightAt(sc.goal.x, sc.goal.z, time) - 1.5);
      }
      const fleeing = prey.inWater && prey.pos.distanceTo(sc.center) < 6;
      if (fleeing) sc.goal.copy(sc.center).addScaledVector(dir.subVectors(sc.center, prey.pos).normalize(), 10);
      dir.subVectors(sc.goal, sc.center);
      sc.center.addScaledVector(dir, Math.min(1, dt * (fleeing ? 1.4 : 0.3)));
      for (let k = 0; k < sc.fish.length; k++) {
        const f = sc.fish[k];
        if (!f.alive) {
          f.respawn -= dt;
          if (f.respawn <= 0 && sc.home.distanceTo(cam) > 30) { f.alive = true; f.pos.copy(sc.center); }
          m4.compose(zero, q.identity(), s.set(0.0001, 0.0001, 0.0001));
          sc.mesh.setMatrixAt(sc.index + k, m4);
          continue;
        }
        if (!far) {
          // Swim toward a slot around the school's centre, with a wiggle.
          const slot = sc.center.clone().add(new THREE.Vector3(Math.sin(f.phase * 3.1 + time * 0.4) * 2.2, Math.sin(f.phase * 1.7 + time * 0.6) * 0.8, Math.cos(f.phase * 2.3 + time * 0.4) * 2.2));
          dir.subVectors(slot, f.pos);
          f.vel.addScaledVector(dir, dt * (fleeing ? 4 : 1.6));
          f.vel.multiplyScalar(1 - dt * 1.2);
          const max = fleeing ? 7 : 2.6;
          if (f.vel.length() > max) f.vel.setLength(max);
          f.pos.addScaledVector(f.vel, dt);
        }
        if (f.vel.lengthSq() > 0.001) q.setFromUnitVectors(fwd, dir.copy(f.vel).normalize());
        // A little tail-wag through the yaw.
        const wag = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.sin(time * 9 + f.phase * 5) * 0.18);
        q.multiply(wag);
        m4.compose(f.pos, q, s.set(1, 1, 1));
        sc.mesh.setMatrixAt(sc.index + k, m4);
      }
      sc.mesh.instanceMatrix.needsUpdate = true;
    }
    for (const c of this.crabs) c.update(dt, time, prey, cam);
  }
}

// ───────────────────────── Shellback crab ─────────────────────────

class Crab {
  readonly root = new THREE.Group();
  readonly target: Target;
  private legs: THREE.Mesh[] = [];
  private claws: THREE.Mesh[] = [];
  private alive = true;
  private respawn = 0;
  private goal: THREE.Vector3;
  private wait = 0;
  readonly pos: THREE.Vector3;

  constructor(private home: THREE.Vector3, seed: number) {
    this.pos = home.clone();
    this.goal = home.clone();
    const r = rng(seed);
    const shell = toonMaterial({ color: r() < 0.5 ? '#d4573a' : '#c97a3a' });
    const dark = toonMaterial({ color: '#8a3a26' });
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.45, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2), shell);
    body.scale.set(1.25, 0.7, 1);
    body.position.y = 0.22;
    this.root.add(body);
    const under = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.42, 0.12, 7), dark);
    under.scale.set(1.15, 1, 0.95);
    under.position.y = 0.2;
    this.root.add(under);
    for (const side of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 0.06), dark);
        leg.position.set(side * 0.62, 0.15, -0.2 + k * 0.22);
        leg.rotation.z = side * -0.5;
        this.root.add(leg);
        this.legs.push(leg);
      }
      const claw = new THREE.Mesh(new THREE.OctahedronGeometry(0.17, 0), shell);
      claw.scale.set(1, 0.7, 1.4);
      claw.position.set(side * 0.42, 0.25, -0.55);
      this.root.add(claw);
      this.claws.push(claw);
      const eye = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.18, 0.06), dark);
      eye.position.set(side * 0.13, 0.48, -0.3);
      this.root.add(eye);
    }
    this.root.position.copy(this.pos);
    this.target = {
      pos: this.pos,
      radius: 0.8,
      lift: 0.35,
      alive: () => this.alive,
      strike: () => {
        if (!this.alive) return null;
        this.alive = false;
        this.respawn = 120;
        this.root.visible = false;
        return { items: ['crabShell', 'crabClaw'], bestiary: 'Shellback crab' };
      },
    };
  }

  update(dt: number, time: number, prey: Prey, cam: THREE.Vector3) {
    if (!this.alive) {
      this.respawn -= dt;
      if (this.respawn <= 0 && this.home.distanceTo(cam) > 25) { this.alive = true; this.pos.copy(this.home); this.root.visible = true; }
      return;
    }
    const far = this.pos.distanceTo(cam) > 120;
    this.root.visible = !far;
    if (far) return;
    const away = new THREE.Vector3().subVectors(this.pos, prey.pos).setY(0);
    const scared = away.length() < 6;
    if (scared) this.goal.copy(this.pos).addScaledVector(away.normalize(), 4);
    else if (this.pos.distanceTo(this.goal) < 0.3) {
      this.wait -= dt;
      if (this.wait <= 0) {
        this.wait = 1 + Math.random() * 3;
        this.goal.copy(this.home).add(new THREE.Vector3((Math.random() - 0.5) * 10, 0, (Math.random() - 0.5) * 10));
      }
    }
    const d = new THREE.Vector3().subVectors(this.goal, this.pos).setY(0);
    const moving = d.length() > 0.3;
    if (moving) {
      const spd = scared ? 4.2 : 1.2;
      const step = d.setLength(Math.min(d.length(), spd * dt));
      const nx = this.pos.x + step.x, nz = this.pos.z + step.z;
      const g = terrainHeight(nx, nz);
      // Crabs keep to the beach.
      if (g > 0 && g < 2.4) { this.pos.x = nx; this.pos.z = nz; this.pos.y = g; }
      else this.goal.copy(this.home);
      // Crabs scuttle sideways: face across the direction of travel.
      this.root.rotation.y = Math.atan2(-step.x, -step.z) + Math.PI / 2;
    }
    this.root.position.copy(this.pos);
    const t = time * (scared ? 26 : 12);
    this.legs.forEach((l, k) => { l.rotation.x = moving ? Math.sin(t + k * 1.3) * 0.5 : 0; });
    this.claws.forEach((c, k) => { c.rotation.x = Math.sin(time * 3 + k) * 0.2; });
  }
}
