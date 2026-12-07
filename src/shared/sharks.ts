/**
 * The Fangfins' brains. One simulation, run by the sea server for everyone in a sea (so
 * all sailors fight the same shark), or by the game itself when sailing offline.
 * Pure maths with no rendering; the game draws what this decides.
 */
import { terrainHeight, safeAt, SAFE_ZONES } from './terrain.ts';
import { SHARK_HOMES, type Spot } from './sites.ts';

export type SharkState = 'patrol' | 'stalk' | 'tell' | 'lunge' | 'retreat' | 'dead';
export const STATES: SharkState[] = ['patrol', 'stalk', 'tell', 'lunge', 'retreat', 'dead'];
export const SHARK_HP = 4;
export const SHARK_LOOT = { items: ['fangTooth', 'fangFin'], bestiary: 'Fangfin' };
/** The highest a shark swims: just under a calm sea. The game clamps to the real waves too. */
const CEILING = -0.9;
/** How long a dead shark stays gone, and how long its body floats before it fades. */
const RESPAWN = 180;
const FLOAT = 10;

export interface Prey { id: number; x: number; y: number; z: number; inWater: boolean }

export type SharkEvent =
  | { e: 'tell'; shark: number }
  | { e: 'bite'; shark: number; prey: number; dmg: number }
  | { e: 'hit'; shark: number; by: number }
  | { e: 'kill'; shark: number; by: number[] };

/** One shark on the wire: id, x, y, z, yaw, pitch, state, flags (1 enraged, 2 visible), hp. */
export type SharkSnap = [number, number, number, number, number, number, number, number, number];

const r2 = (n: number) => Math.round(n * 100) / 100;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

class Shark {
  id: number;
  home: Spot;
  x: number; y: number; z: number;
  vx = 0; vy = 0; vz = 0;
  yaw = 0; pitch = 0;
  state: SharkState = 'patrol';
  timer = 0;
  hp = SHARK_HP;
  enraged = false;
  orbit: number;
  respawn = 0;
  bit = false;
  prey = 0;
  hitters = new Set<number>();

  constructor(id: number, home: Spot) {
    this.id = id;
    this.home = home;
    this.x = home.x + 8; this.y = home.y; this.z = home.z;
    this.orbit = id * 1.7;
  }

  get alive() { return this.state !== 'dead'; }
  get visible() { return this.state !== 'dead' || this.respawn > RESPAWN - FLOAT; }
}

export class SharkPack {
  readonly sharks: Shark[];

  constructor(homes: Spot[] = SHARK_HOMES) {
    this.sharks = homes.map((h, k) => new Shark(k, h));
  }

  /** Advance every shark that has a sailor within `wake` metres. Returns what happened. */
  step(dt: number, all: Prey[], wake = 220): SharkEvent[] {
    const out: SharkEvent[] = [];
    // Nobody can be hunted in a safe harbour.
    const prey = all.map((p) => (p.inWater && safeAt(p.x, p.z) ? { ...p, inWater: false } : p));
    for (const s of this.sharks) {
      if (!prey.some((p) => Math.hypot(p.x - s.x, p.z - s.z) < wake)) continue;
      this.think(s, dt, prey, out);
    }
    return out;
  }

  /** Sharks some sailor is near, for sending: the rest are asleep and haven't moved. */
  awake(prey: Prey[], wake = 220): SharkSnap[] {
    return this.sharks.filter((s) => prey.some((p) => Math.hypot(p.x - s.x, p.z - s.z) < wake)).map((s) => this.snap(s));
  }

  snapshot(): SharkSnap[] { return this.sharks.map((s) => this.snap(s)); }

  private snap(s: Shark): SharkSnap {
    return [s.id, r2(s.x), r2(s.y), r2(s.z), r2(s.yaw), r2(s.pitch), STATES.indexOf(s.state), (s.enraged ? 1 : 0) | (s.visible ? 2 : 0), s.hp];
  }

  /** A harpoon strike from sailor `by`, standing at `from`. */
  hit(id: number, dmg: number, by: number, from: Spot): SharkEvent[] {
    const s = this.sharks[id];
    if (!s || !s.alive) return [];
    s.hp -= dmg;
    s.hitters.add(by);
    if (s.hp <= 0) {
      s.state = 'dead';
      s.respawn = RESPAWN;
      s.vx = s.vy = s.vz = 0;
      const by = [...s.hitters];
      s.hitters.clear();
      return [{ e: 'kill', shark: id, by }];
    }
    if (s.hp <= 2) s.enraged = true;
    // Struck: it peels away, then comes back angrier.
    s.state = 'retreat';
    s.timer = 1.6;
    const dx = s.x - from.x, dz = s.z - from.z, d = Math.hypot(dx, dz) || 1;
    s.vx = (dx / d) * 9; s.vz = (dz / d) * 9; s.vy = 0;
    return [{ e: 'hit', shark: id, by }];
  }

  private think(s: Shark, dt: number, prey: Prey[], out: SharkEvent[]) {
    const ground = terrainHeight(s.x, s.z);
    const speedUp = s.enraged ? 1.35 : 1;
    s.timer -= dt;
    let target = prey.find((p) => p.id === s.prey && p.inWater) ?? null;
    const dist = target ? Math.hypot(target.x - s.x, target.y - s.y, target.z - s.z) : Infinity;
    let gx = s.x, gy = s.y, gz = s.z, speed = 4, steer = true;

    switch (s.state) {
      case 'dead': {
        // Drift up belly-first, then vanish; come back once nobody is watching the spot.
        s.y = Math.min(CEILING + 0.4, s.y + dt * 0.8);
        s.respawn -= dt;
        if (s.respawn <= 0 && !prey.some((p) => Math.hypot(p.x - s.home.x, p.z - s.home.z) < 40)) {
          s.state = 'patrol';
          s.hp = SHARK_HP;
          s.enraged = false;
          s.x = s.home.x; s.y = s.home.y; s.z = s.home.z;
        }
        return;
      }
      case 'patrol': {
        s.orbit += dt * 0.15;
        gx = s.home.x + Math.cos(s.orbit) * 14;
        gy = s.home.y + Math.sin(s.orbit * 2.3) * 2;
        gz = s.home.z + Math.sin(s.orbit) * 14;
        speed = 3.2;
        // The nearest swimmer catches its eye.
        let best: Prey | null = null, bd = 24;
        for (const p of prey) {
          if (!p.inWater) continue;
          const d = Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z);
          if (d < bd) { bd = d; best = p; }
        }
        if (best) { s.prey = best.id; s.state = 'stalk'; s.timer = 3 + Math.random() * 3; }
        break;
      }
      case 'stalk': {
        if (!target || dist > 34) { s.state = 'patrol'; break; }
        // Circle the swimmer, closing in.
        s.orbit += dt * 0.55 * speedUp;
        gx = target.x + Math.cos(s.orbit) * 7;
        gy = target.y + 0.5;
        gz = target.z + Math.sin(s.orbit) * 7;
        speed = 5 * speedUp;
        if (s.timer <= 0) { s.state = 'tell'; s.timer = s.enraged ? 0.55 : 0.85; out.push({ e: 'tell', shark: s.id }); }
        break;
      }
      case 'tell': {
        // The tell: it stops, faces you, shudders and its eyes burn red (the game draws that).
        steer = false;
        const k = Math.max(0, 1 - dt * 4);
        s.vx *= k; s.vy *= k; s.vz *= k;
        if (target) this.face(s, target.x - s.x, target.y - s.y, target.z - s.z, dt * 8);
        if (s.timer <= 0) {
          if (!target) { s.state = 'patrol'; break; }
          s.state = 'lunge';
          s.timer = 1.0;
          s.bit = false;
          const d = dist || 1, v = 17 * speedUp;
          s.vx = ((target.x - s.x) / d) * v; s.vy = ((target.y - s.y) / d) * v; s.vz = ((target.z - s.z) / d) * v;
        }
        break;
      }
      case 'lunge': {
        steer = false;
        if (!s.bit) {
          // Whoever is in its jaws gets bitten, not only the one it aimed at.
          const victim = prey.find((p) => p.inWater && Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z) < 2.3);
          if (victim) {
            s.bit = true;
            out.push({ e: 'bite', shark: s.id, prey: victim.id, dmg: s.enraged ? 32 : 22 });
            s.timer = Math.min(s.timer, 0.2);
          }
        }
        if (s.timer <= 0) {
          s.state = 'retreat';
          s.timer = 2.2;
          const v = Math.hypot(s.vx, s.vy, s.vz) || 1;
          s.vx *= 6 / v; s.vy *= 6 / v; s.vz *= 6 / v;
        }
        break;
      }
      case 'retreat': {
        steer = false;
        const k = Math.max(0, 1 - dt * 0.6);
        s.vx *= k; s.vy *= k; s.vz *= k;
        if (s.timer <= 0) {
          target = target ?? null;
          if (target && dist < 30) { s.state = 'stalk'; s.timer = 2.5 + Math.random() * 2.5; }
          else s.state = 'patrol';
        }
        break;
      }
    }

    if (steer) {
      let wx = gx - s.x, wy = gy - s.y, wz = gz - s.z;
      const l = Math.hypot(wx, wy, wz);
      if (l > 0.1) { wx *= speed / l; wy *= speed / l; wz *= speed / l; }
      const k = Math.min(1, dt * 1.5);
      s.vx += (wx - s.vx) * k; s.vy += (wy - s.vy) * k; s.vz += (wz - s.vz) * k;
    }
    s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
    // Sharks keep out of safe harbours: pushed back to the edge, and they turn away.
    for (const z of SAFE_ZONES) {
      const dx = s.x - z.x, dz = s.z - z.z, d = Math.hypot(dx, dz);
      if (d < z.r) {
        s.x = z.x + (dx / (d || 1)) * z.r; s.z = z.z + (dz / (d || 1)) * z.r;
        const inward = (s.vx * dx + s.vz * dz) / (d || 1);
        if (inward < 0) { s.vx -= (dx / (d || 1)) * inward * 2; s.vz -= (dz / (d || 1)) * inward * 2; }
        if (s.state === 'lunge' || s.state === 'stalk') { s.state = 'retreat'; s.timer = 2; }
      }
    }
    // Stay in the water: belly above the sand, back below the surface.
    s.y = clamp(s.y, ground + 1.2, CEILING);
    if (s.state !== 'tell') this.face(s, s.vx, s.vy, s.vz, dt * 4);
  }

  private face(s: Shark, dx: number, dy: number, dz: number, k: number) {
    if (dx * dx + dy * dy + dz * dz < 0.0001) return;
    const yaw = Math.atan2(-dx, -dz);
    const pitch = Math.atan2(dy, Math.hypot(dx, dz)) * 0.6;
    let d = yaw - s.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    s.yaw += d * Math.min(1, k);
    s.yaw = Math.atan2(Math.sin(s.yaw), Math.cos(s.yaw));
    s.pitch += (pitch - s.pitch) * Math.min(1, k);
  }
}
