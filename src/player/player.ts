import * as THREE from 'three';
import { Character } from '../entities/character';
import { Ship, HELM_POS, HALF_LEN, halfWidth, deckHeight, DECK_Y, GUNS, gunStation, HOLE_SPOTS } from '../entities/ship';
import { heightAt } from '../world/waves';
import { terrainHeight, safeAt } from '../world/islands';
import { resolve, platformAt, platformNear, underPlatform, roomAt, clampInRoom } from '../world/collide';
import type { Input } from './input';

export type Mode = 'deck' | 'helm' | 'swim' | 'dive' | 'land' | 'air';

export interface ShipRef { id: number; ship: Ship; mine: boolean }

export interface PlayerNet {
  m: Mode;
  s: number; // ship id the player stands on, or 0
  x: number; y: number; z: number; // ship-local when s != 0, else world
  yaw: number;
  sp: number;
}

const GRAVITY = 22;
const tmpV = new THREE.Vector3();
const tmpM = new THREE.Matrix4();

/**
 * The local player: moves on a ship deck (in the ship's frame), at the helm,
 * swimming, on island ground, or in the air between them. Also drives the camera.
 */
export class Player {
  readonly character: Character;
  mode: Mode = 'deck';
  /** Which of the ship's guns the sailor is working, or -1. */
  gun = -1;
  ship: ShipRef | null = null;
  local = new THREE.Vector3(0, DECK_Y, 1.5); // position in ship frame
  world = new THREE.Vector3(); // position in world frame
  vel = new THREE.Vector3(); // world velocity while airborne
  vy = 0; // vertical speed while jumping on deck
  jumpY = 0;
  yaw = 0; // facing (ship-relative on a ship, world otherwise)
  camYaw = 0; // camera yaw (ship-relative on a ship)
  camPitch = -0.24;
  camDist = 9;
  firstPerson = false;
  speed = 0;
  hint = '';
  zoom = false;
  /** 0..1: how far the third-person camera has moved over the right shoulder. */
  private shoulder = 1;
  private bobT = 0;
  // Diving and vitals.
  health = 100;
  oxygen = 30;
  /** The dash: a burst through the water that attacks pass through. Seconds left of each. */
  dashT = 0;
  dashCd = 0;
  dodgeT = 0;
  private dashVel = new THREE.Vector3();
  /** Called when a blow misses because you dashed through it. */
  onDodge: (() => void) | null = null;
  /** Called when a dash begins. */
  onDash: (() => void) | null = null;
  maxOxygen = 30;
  maxDepth = 12;
  depth = 0;
  swimBoost = 1;
  /** Food buffs speed up healing. */
  regenMul = 1;
  down = false;
  hurtFlash = 0;
  splash = 0;
  surfaced = 0;
  private sinceHurt = 99;
  private diveVel = new THREE.Vector3();
  /** Smoothed camera focus height, so faceted ground and waves don't jolt the view. */
  private focusY: number | null = null;
  private camFloor = -Infinity;

  constructor(look: Character['look']) {
    this.character = new Character(look);
  }

  /** World yaw of something expressed relative to the current frame. */
  private frameYaw(): number {
    return this.ship && (this.mode === 'deck' || this.mode === 'helm') ? this.ship.ship.state.heading : 0;
  }

  board(ref: ShipRef, lx = 0, lz = 1.5) {
    const prevFrame = this.frameYaw();
    this.ship = ref;
    this.mode = 'deck';
    const z = THREE.MathUtils.clamp(lz, -HALF_LEN + 1.2, HALF_LEN - 0.8);
    const x = THREE.MathUtils.clamp(lx, -halfWidth(z) + 0.6, halfWidth(z) - 0.6);
    this.local.set(x, deckHeight(z), z);
    this.jumpY = 0;
    this.vy = 0;
    const h = ref.ship.state.heading;
    this.camYaw += prevFrame - h;
    this.yaw += prevFrame - h;
  }

  /** Stand on solid ground (a pier, a beach) instead of a deck, facing `yaw`. */
  standAt(p: THREE.Vector3, yaw: number) {
    this.ship = null;
    this.mode = 'land';
    this.world.copy(p);
    this.vel.set(0, 0, 0);
    this.jumpY = 0;
    this.vy = 0;
    this.yaw = yaw;
    this.camYaw = yaw;
    this.focusY = null;
  }

  private leaveShipToWorld(mode: Mode) {
    const h = this.frameYaw();
    this.updateWorldFromLocal();
    this.camYaw += h;
    this.yaw += h;
    this.ship = null;
    this.gun = -1;
    this.jumpY = 0;
    this.vy = 0;
    this.mode = mode;
  }

  updateWorldFromLocal() {
    if (!this.ship) return;
    const hull = this.ship.ship.hull;
    hull.updateWorldMatrix(true, false);
    tmpV.copy(this.local);
    tmpV.y += this.jumpY;
    this.world.copy(tmpV.applyMatrix4(hull.matrixWorld));
  }

  update(dt: number, input: Input, time: number, ships: ShipRef[], camera: THREE.PerspectiveCamera) {
    this.hint = '';
    this.dashCd = Math.max(0, this.dashCd - dt);
    this.dodgeT = Math.max(0, this.dodgeT - dt);
    if (this.dashT > 0) { this.dashT -= dt; this.dashVel.multiplyScalar(Math.max(0, 1 - dt * 3)); }
    // Camera look.
    const sens = this.zoom ? 0.0009 : 0.0024;
    this.camYaw -= input.mouseDX * sens;
    this.camPitch = THREE.MathUtils.clamp(this.camPitch - input.mouseDY * sens, -1.35, 1.2);
    if (input.wheel) {
      // Scroll in past the closest view to look through your own eyes; scroll out to leave it.
      if (this.firstPerson) {
        if (input.wheel > 0) { this.firstPerson = false; this.camDist = 3; }
      } else if (input.wheel < 0 && this.camDist <= 3) {
        this.firstPerson = true;
      } else {
        this.camDist = THREE.MathUtils.clamp(this.camDist + input.wheel * 1.2, 3, 30);
      }
    }
    if (input.tap('KeyF')) this.firstPerson = !this.firstPerson;
    this.zoom = input.rightHeld;

    const fwd = input.axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']);
    const strafe = input.axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']);
    const sprint = input.held('ShiftLeft') || input.held('ShiftRight');

    if (this.mode === 'helm' && this.ship) this.updateHelm(dt, input, fwd, strafe);
    else if (this.mode === 'deck' && this.ship) this.updateDeck(dt, input, fwd, strafe, sprint, ships);
    else this.updateWorld(dt, input, fwd, strafe, sprint, time, ships);

    if (this.ship) this.updateWorldFromLocal();
    this.pose(dt, time);
    this.placeCamera(camera, time, dt);
  }

  private moveVector(fwd: number, strafe: number): THREE.Vector2 {
    // Movement relative to camera yaw, in the current frame.
    const v = new THREE.Vector2(strafe, -fwd);
    if (v.lengthSq() > 1) v.normalize();
    const c = Math.cos(this.camYaw), s = Math.sin(this.camYaw);
    return new THREE.Vector2(v.x * c + v.y * s, -v.x * s + v.y * c);
  }

  /** Turn to face a new heading over a moment instead of snapping. rate: how fast, per second. */
  private faceToward(target: number, dt: number, rate: number) {
    const d = Math.atan2(Math.sin(target - this.yaw), Math.cos(target - this.yaw));
    this.yaw += d * (1 - Math.exp(-rate * dt));
  }

  private updateHelm(dt: number, input: Input, fwd: number, strafe: number) {
    const ship = this.ship!.ship;
    this.local.set(HELM_POS.x, HELM_POS.y, HELM_POS.z);
    this.yaw = 0;
    this.speed = 0;
    if (fwd > 0) ship.sailTarget = Math.min(1, ship.sailTarget + dt * 0.6);
    if (fwd < 0) ship.sailTarget = Math.max(0, ship.sailTarget - dt * 0.6);
    ship.rowing = fwd < 0 && ship.sailTarget < 0.05 ? -1 : fwd > 0 && ship.sailTarget < 0.05 ? 1 : 0;
    const s = ship.state;
    if (strafe !== 0) s.rudder = THREE.MathUtils.clamp(s.rudder - strafe * dt * 1.4, -1, 1);
    else s.rudder *= Math.max(0, 1 - dt * 0.8);
    this.hint = 'W/S  raise or lower sail · A/D  steer · E  leave the helm';
    if (input.tap('KeyE')) {
      this.mode = 'deck';
      this.local.set(HELM_POS.x, HELM_POS.y, HELM_POS.z - 1.6);
      ship.rowing = 0;
    }
  }

  private updateDeck(dt: number, input: Input, fwd: number, strafe: number, sprint: boolean, ships: ShipRef[]) {
    const ref = this.ship!;
    if (this.gun >= 0) {
      // Working a gun: stood behind it, looking out along the barrel through its port.
      const st = gunStation(this.gun), side = GUNS[this.gun].side;
      this.local.set(st.x, deckHeight(st.z), st.z);
      this.speed = 0;
      this.jumpY = 0; this.vy = 0;
      const out = -side * Math.PI / 2;
      this.yaw = out;
      const off = Math.atan2(Math.sin(this.camYaw - out), Math.cos(this.camYaw - out));
      this.camYaw = out + THREE.MathUtils.clamp(off, -0.7, 0.7);
      this.camPitch = THREE.MathUtils.clamp(this.camPitch, -0.5, 0.45);
      this.hint = ref.ship.reload[this.gun] > 0 ? 'Loading…  ·  E  leave the gun' : 'Click  fire  ·  E  leave the gun';
      if (input.tap('KeyE') || input.tap('Space')) this.gun = -1;
      return;
    }
    const mv = this.moveVector(fwd, strafe);
    const spd = sprint ? 6.2 : 3.6;
    this.speed = mv.length() * spd;
    if (mv.lengthSq() > 0.01 && !this.firstPerson) this.faceToward(Math.atan2(-mv.x, -mv.y), dt, 14);
    if (this.firstPerson) this.yaw = this.camYaw;

    let nx = this.local.x + mv.x * spd * dt;
    let nz = this.local.z + mv.y * spd * dt;
    nz = THREE.MathUtils.clamp(nz, -HALF_LEN + 0.8, HALF_LEN - 0.5);
    const hw = halfWidth(nz) - 0.45;
    const outward = Math.abs(nx) > hw;
    // Leaping over the rail while airborne takes you overboard.
    if (outward && this.jumpY > 0.5) {
      this.local.x = nx;
      this.local.z = nz;
      this.updateWorldFromLocal();
      const h = ref.ship.state.heading;
      const out = Math.sign(nx);
      // Outward direction in world space.
      const ox = Math.cos(h) * out, oz = -Math.sin(h) * out;
      this.leaveShipToWorld('air');
      this.vel.set(ox * 4 + -Math.sin(h) * ref.ship.state.speed, Math.max(this.vy, 2), oz * 4 + -Math.cos(h) * ref.ship.state.speed);
      return;
    }
    nx = THREE.MathUtils.clamp(nx, -hw, hw);
    // Keep clear of the mast.
    const mdx = nx, mdz = nz + 1.2;
    const md = Math.hypot(mdx, mdz);
    if (md < 0.55) { nx = (mdx / (md || 1)) * 0.55; nz = -1.2 + (mdz / (md || 1)) * 0.55; }
    this.local.x = nx;
    this.local.z = nz;
    const floor = deckHeight(nz);
    this.local.y = floor;
    // Jump.
    if (input.tap('Space') && this.jumpY <= 0) this.vy = 6.5;
    if (this.vy !== 0 || this.jumpY > 0) {
      this.vy -= GRAVITY * dt;
      this.jumpY = Math.max(0, this.jumpY + this.vy * dt);
      if (this.jumpY === 0) this.vy = 0;
    }

    const nearRail = Math.abs(nx) > hw - 0.2;
    if (this.local.distanceTo(HELM_POS) < 1.8) {
      if (ref.mine) {
        this.hint = 'E  take the helm';
        if (input.tap('KeyE')) { this.mode = 'helm'; this.camYaw = 0; this.camPitch = -0.22; }
      } else this.hint = "This is another captain's ship. Only they can steer.";
    } else if (nearRail) {
      this.hint = 'Space  leap overboard';
    }
    // The guns: step up behind one to work it.
    // (A sprung plank underfoot comes first: E mends it.)
    const onHole = HOLE_SPOTS.some((h, k) => (ref.ship.holes & (1 << k)) && Math.hypot(nx - h.x, nz - h.z) < 1.25);
    if (!this.hint.startsWith('E') && !onHole) {
      for (let i = 0; i < GUNS.length; i++) {
        const st = gunStation(i);
        if (Math.hypot(nx - st.x, nz - st.z) > 0.75 || floor !== DECK_Y) continue;
        this.hint = 'E  man the gun';
        if (input.tap('KeyE')) {
          this.gun = i;
          this.camYaw = -GUNS[i].side * Math.PI / 2;
          this.camPitch = -0.12;
          return;
        }
      }
    }
    // Hop to a ship moored right alongside.
    if (input.tap('KeyE') && this.mode === 'deck' && !this.hint.startsWith('E')) {
      this.updateWorldFromLocal();
      const other = this.findShipNear(ships, 4, ref.id);
      if (other) this.boardFromWorld(other);
    }
  }

  private findShipNear(ships: ShipRef[], reach: number, except = -1): ShipRef | null {
    let best: ShipRef | null = null;
    let bd = Infinity;
    for (const r of ships) {
      if (r.id === except) continue;
      const loc = this.toShipLocal(r.ship, this.world);
      const over = Math.max(0, Math.abs(loc.x) - halfWidth(loc.z));
      const endOver = Math.max(0, Math.abs(loc.z) - HALF_LEN);
      const d = Math.hypot(over, endOver);
      if (d < reach && d < bd) { bd = d; best = r; }
    }
    return best;
  }

  private toShipLocal(ship: Ship, p: THREE.Vector3): THREE.Vector3 {
    ship.hull.updateWorldMatrix(true, false);
    tmpM.copy(ship.hull.matrixWorld).invert();
    return p.clone().applyMatrix4(tmpM);
  }

  private boardFromWorld(ref: ShipRef) {
    const loc = this.toShipLocal(ref.ship, this.world);
    const z = THREE.MathUtils.clamp(loc.z, -HALF_LEN + 1.5, HALF_LEN - 1);
    const x = THREE.MathUtils.clamp(loc.x, -halfWidth(z) + 0.7, halfWidth(z) - 0.7);
    this.board(ref, x, z);
  }

  /** Standing height at (x, z) for a body near height y: ground, or a platform it can step onto. */
  private groundAt(x: number, z: number, y: number, step = 0.9): number {
    return Math.max(terrainHeight(x, z), platformAt(x, z, y, step));
  }

  private updateWorld(dt: number, input: Input, fwd: number, strafe: number, sprint: boolean, time: number, ships: ShipRef[]) {
    const p = this.world;
    const water = heightAt(p.x, p.z, time);
    const mv = this.moveVector(fwd, strafe);
    const down = input.held('KeyC') || input.held('ControlLeft') || input.held('ControlRight');

    if (this.mode === 'air') {
      this.vel.y -= GRAVITY * dt;
      p.addScaledVector(this.vel, dt);
      resolve(p, p.y);
      this.speed = 0;
      const g = this.groundAt(p.x, p.z, p.y, 0.3);
      // Landing on a ship deck.
      if (this.vel.y < 0) {
        for (const r of ships) {
          const loc = this.toShipLocal(r.ship, p);
          if (Math.abs(loc.z) < HALF_LEN - 0.5 && Math.abs(loc.x) < halfWidth(loc.z) && loc.y < deckHeight(loc.z) + 0.3 && loc.y > deckHeight(loc.z) - 1.2) {
            this.board(r, loc.x, loc.z);
            return;
          }
        }
      }
      if (p.y <= g && g > water - 0.6) { p.y = g; this.mode = 'land'; }
      else if (p.y < water - 0.4) {
        this.mode = 'swim';
        this.vel.set(0, 0, 0);
        this.splash = 1;
      }
      return;
    }

    if (this.mode === 'swim') {
      const spd = sprint ? 4.2 : 2.8;
      this.speed = mv.length() * spd;
      p.x += mv.x * spd * dt;
      p.z += mv.y * spd * dt;
      if (this.dashTap(input)) {
        const l = mv.length();
        this.dash(l > 0.1 ? mv.x / l : -Math.sin(this.yaw), 0, l > 0.1 ? mv.y / l : -Math.cos(this.yaw));
      }
      if (this.dashT > 0) { p.x += this.dashVel.x * dt; p.z += this.dashVel.z * dt; }
      resolve(p, p.y);
      p.y = heightAt(p.x, p.z, time) - 1.15;
      if (mv.lengthSq() > 0.01) this.faceToward(Math.atan2(-mv.x, -mv.y), dt, 7);
      if (this.firstPerson) this.yaw = this.camYaw;
      const g = terrainHeight(p.x, p.z);
      if (g > heightAt(p.x, p.z, time) - 1.0) { this.mode = 'land'; p.y = g; return; }
      // Dive.
      if (down && g < p.y - 1.5) { this.mode = 'dive'; p.y -= 0.6; return; }
      // Climb out onto a dock.
      const plat = platformNear(p.x, p.z, 0.9);
      if (plat && plat.top - water < 2.8) {
        this.hint = 'Space  climb up';
        if (input.tap('Space')) {
          const c = Math.cos(plat.rot), sn = Math.sin(plat.rot);
          const dx = p.x - plat.x, dz = p.z - plat.z;
          const lx = THREE.MathUtils.clamp(dx * c - dz * sn, -plat.hw + 0.3, plat.hw - 0.3);
          const lz = THREE.MathUtils.clamp(dx * sn + dz * c, -plat.hd + 0.3, plat.hd - 0.3);
          p.set(plat.x + lx * c + lz * sn, plat.top, plat.z - lx * sn + lz * c);
          this.mode = 'land';
          return;
        }
      }
      const near = this.findShipNear(ships, 3.2);
      if (near) {
        this.hint = near.mine ? 'E  climb aboard your ship' : 'E  climb aboard';
        if (input.tap('KeyE')) this.boardFromWorld(near);
      } else if (!this.hint) this.hint = 'C / Ctrl  dive · Shift  swim faster (tap to dash)';
      return;
    }

    if (this.mode === 'dive') {
      const spd = (sprint ? 5.2 : 3.4) * this.swimBoost;
      // W/S/A/D swim level, at the depth you're at; Space rises, C / Ctrl sinks.
      const yaw = this.camYaw;
      const f = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
      const r = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
      const v = f.multiplyScalar(fwd).add(r.multiplyScalar(strafe));
      const rise = (input.held('Space') ? 1 : 0) - (down ? 1 : 0);
      v.y += rise;
      if (v.lengthSq() > 1) v.normalize();
      this.diveVel.lerp(v.multiplyScalar(spd), Math.min(1, dt * 4));
      // Gentle buoyancy when idle.
      if (v.lengthSq() < 0.01) this.diveVel.y += 0.25 * dt;
      if (this.dashTap(input)) {
        // Burst the way you are swimming, or the way you are looking if you are still.
        const d = v.lengthSq() > 0.01 ? v.clone().normalize() : new THREE.Vector3(-Math.sin(yaw) * Math.cos(this.camPitch), Math.sin(this.camPitch), -Math.cos(yaw) * Math.cos(this.camPitch));
        this.dash(d.x, d.y, d.z);
        this.oxygen = Math.max(0, this.oxygen - 1.5);
      }
      p.addScaledVector(this.diveVel, dt);
      if (this.dashT > 0) p.addScaledVector(this.dashVel, dt);
      resolve(p, p.y, 0.45, 1.2);
      this.speed = this.diveVel.length();
      if (Math.hypot(this.diveVel.x, this.diveVel.z) > 0.3) this.faceToward(Math.atan2(-this.diveVel.x, -this.diveVel.z), dt, 6);
      if (this.firstPerson) this.yaw = this.camYaw;
      const g = terrainHeight(p.x, p.z);
      if (p.y < g + 0.35) { p.y = g + 0.35; this.diveVel.y = Math.max(0, this.diveVel.y); }
      if (p.y > water - 1.0) {
        if (this.diveVel.y > -0.2) { this.mode = 'swim'; this.surfaced = 1; this.diveVel.set(0, 0, 0); }
        else p.y = water - 1.0;
      }
      this.depth = Math.max(0, water - p.y);
      this.hint = this.depth > this.maxDepth
        ? 'Too deep! The pressure is crushing you. Swim up.'
        : this.oxygen < 6 ? 'Out of breath! Swim up (Space).' : 'Space  swim up · C / Ctrl  swim down · tap Shift  dash';
      return;
    }

    // On land.
    const spd = sprint ? 6.5 : 3.8;
    this.speed = mv.length() * spd;
    const nx = p.x + mv.x * spd * dt;
    const nz = p.z + mv.y * spd * dt;
    const here = this.groundAt(p.x, p.z, p.y);
    const ng = this.groundAt(nx, nz, p.y);
    if (ng - here < 1.1 * spd * dt + 0.35) {
      // A pier too high to step onto is a wall from below: slide along its side.
      if (!underPlatform(nx, nz, p.y, 0.9)) { p.x = nx; p.z = nz; }
      else if (!underPlatform(nx, p.z, p.y, 0.9)) p.x = nx;
      else if (!underPlatform(p.x, nz, p.y, 0.9)) p.z = nz;
    }
    resolve(p, p.y);
    if (mv.lengthSq() > 0.01) this.faceToward(Math.atan2(-mv.x, -mv.y), dt, 14);
    if (this.firstPerson) this.yaw = this.camYaw;
    const g = this.groundAt(p.x, p.z, p.y);
    if (input.tap('Space')) { this.mode = 'air'; this.vel.set(mv.x * spd, 7, mv.y * spd); p.y = g + 0.05; return; }
    // Step down gently, fall off ledges (like the dock's end).
    if (p.y - g > 0.8) { this.mode = 'air'; this.vel.set(mv.x * spd, 0, mv.y * spd); return; }
    p.y = g;
    if (g < water - 1.1) { this.mode = 'swim'; return; }
    const near = this.findShipNear(ships, 3.5);
    if (near) {
      this.hint = 'E  board the ship';
      if (input.tap('KeyE')) this.boardFromWorld(near);
    }
  }

  /** Breath, pressure and health. Returns true on the frame the player blacks out. */
  updateVitals(dt: number): boolean {
    const under = this.mode === 'dive';
    if (under) {
      this.oxygen = Math.max(0, this.oxygen - dt);
      if (this.oxygen <= 0) this.hurt(9 * dt, false);
      if (this.depth > this.maxDepth) this.hurt((6 + (this.depth - this.maxDepth) * 2) * dt, false);
    } else {
      this.oxygen = Math.min(this.maxOxygen, this.oxygen + dt * this.maxOxygen / 2.5);
      this.depth = 0;
    }
    this.sinceHurt += dt;
    if (this.sinceHurt > 4 && !under) this.health = Math.min(100, this.health + dt * 6 * this.regenMul);
    this.splash = Math.max(0, this.splash - dt);
    this.surfaced = Math.max(0, this.surfaced - dt);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 2);
    if (this.health <= 0 && !this.down) { this.down = true; return true; }
    return false;
  }

  private dashTap(input: Input) {
    return this.dashCd <= 0 && (input.tap('ShiftLeft') || input.tap('ShiftRight'));
  }

  private dash(x: number, y: number, z: number) {
    this.dashVel.set(x, y, z).multiplyScalar(24);
    this.dashT = 0.36;
    this.dodgeT = 0.45;
    this.dashCd = 1.6;
    this.onDash?.();
  }

  hurt(amount: number, flash = true) {
    // Safe harbours: nothing can hurt you there.
    if (this.down || safeAt(this.world.x, this.world.z)) return;
    // A blow that lands mid-dash passes through. (Drowning and pressure don't.)
    if (flash && this.dodgeT > 0) { this.onDodge?.(); return; }
    this.health = Math.max(0, this.health - amount);
    this.sinceHurt = 0;
    if (flash) this.hurtFlash = 1;
  }

  /** Wake on your own ship after blacking out. */
  revive(ref: ShipRef) {
    this.down = false;
    this.health = 100;
    this.oxygen = this.maxOxygen;
    this.diveVel.set(0, 0, 0);
    this.board(ref, 0.6, 1.5);
  }

  private pose(dt: number, time: number) {
    const c = this.character;
    const frame = this.frameYaw();
    c.root.position.copy(this.world);
    c.root.rotation.set(0, frame + this.yaw, 0);
    c.animate(dt, {
      speed: this.speed,
      airborne: this.mode === 'air' || this.jumpY > 0.05,
      swimming: this.mode === 'swim' || this.mode === 'dive',
      steering: this.mode === 'helm' ? this.ship!.ship.state.rudder : undefined,
    });
    // In first person you still see your own arms, chest and feet; the spyglass hides it all.
    c.setVisible(!this.zoom);
    c.setHeadless(this.firstPerson);
    this.bobT += dt * this.speed;
    void time;
  }

  private placeCamera(cam: THREE.PerspectiveCamera, time: number, dt: number) {
    const frame = this.frameYaw();
    const yaw = frame + this.camYaw;
    const fp = this.firstPerson || this.zoom;
    const targetFov = this.zoom ? 18 : fp ? 70 : 60;
    cam.fov += (targetFov - cam.fov) * Math.min(1, dt * 10);
    cam.updateProjectionMatrix();
    if (fp) {
      const eye = this.world.clone();
      eye.y += this.mode === 'swim' ? 1.5 : 1.65 + Math.sin(this.bobT * 2.2) * 0.03;
      // A little ahead of the neck, so looking down shows your chest and feet, not inside them.
      if (!this.zoom) { eye.x -= Math.sin(yaw) * 0.07; eye.z -= Math.cos(yaw) * 0.07; }
      cam.position.copy(eye);
      cam.rotation.set(0, 0, 0);
      cam.rotation.order = 'YXZ';
      cam.rotation.y = yaw;
      cam.rotation.x = this.camPitch;
      if (this.ship) cam.rotation.z = this.ship.ship.roll * 0.6;
      return;
    }
    const helm = this.mode === 'helm';
    const dist = helm ? Math.max(this.camDist, 1) * 2.6 + 4 : this.gun >= 0 ? Math.min(this.camDist, 4.5) : this.camDist;
    const target = helm && this.ship
      ? new THREE.Vector3(this.ship.ship.state.x, this.ship.ship.y + 5.5, this.ship.ship.state.z)
      : this.world.clone().add(new THREE.Vector3(0, 1.5, 0));
    // Over the shoulder: look past the sailor's right shoulder, so the crosshair in the
    // middle of the screen sits beside them rather than on top of them (as most
    // third-person games do). Eased in and out; the helm keeps the centred ship view.
    this.shoulder += ((helm ? 0 : 1) - this.shoulder) * Math.min(1, dt * 4);
    const side = 1.0 * this.shoulder * Math.min(1, dist / 6);
    target.x += Math.cos(yaw) * side;
    target.z -= Math.sin(yaw) * side;
    // Ease the focus height: horizontal follow stays tight, vertical follows softly.
    if (this.focusY === null || Math.abs(target.y - this.focusY) > 8) this.focusY = target.y;
    this.focusY += (target.y - this.focusY) * Math.min(1, dt * 5);
    target.y = this.focusY;
    const pitch = this.camPitch;
    const off = new THREE.Vector3(
      Math.sin(yaw) * Math.cos(pitch),
      -Math.sin(pitch),
      Math.cos(yaw) * Math.cos(pitch),
    ).multiplyScalar(dist);
    const pos = target.clone().add(off);
    const water = heightAt(pos.x, pos.z, time) + 0.6;
    const ground = terrainHeight(pos.x, pos.z) + 0.8;
    if (this.mode === 'dive') {
      // Under the sea: stay below the surface and above the seabed.
      pos.y = THREE.MathUtils.clamp(pos.y, ground, water - 0.9 - 0.6);
      this.camFloor = -Infinity;
    } else {
      // Smooth the floor under the camera too; terrain facets would otherwise pop it up and down.
      const floor = Math.max(water, ground);
      if (!isFinite(this.camFloor) || Math.abs(floor - this.camFloor) > 10) this.camFloor = floor;
      this.camFloor += (floor - this.camFloor) * Math.min(1, dt * (floor > this.camFloor ? 8 : 3));
      pos.y = Math.max(pos.y, this.camFloor);
    }
    // Indoors, keep the camera in the room so walls and ceiling don't block the view.
    const room = this.mode === 'land' || this.mode === 'air' ? roomAt(this.world.x, this.world.y + 1, this.world.z) : null;
    if (room) {
      clampInRoom(room, target, pos);
      cam.position.lerp(pos, Math.min(1, dt * 20));
      clampInRoom(room, target, cam.position);
    } else cam.position.lerp(pos, Math.min(1, dt * 12));
    if (cam.position.distanceTo(pos) > 20) cam.position.copy(pos);
    cam.rotation.order = 'YXZ';
    cam.lookAt(target);
  }

  netState(): PlayerNet {
    const onShip = !!this.ship && (this.mode === 'deck' || this.mode === 'helm');
    const p = onShip ? this.local : this.world;
    return {
      m: this.mode,
      s: onShip ? this.ship!.id : 0,
      x: +p.x.toFixed(2), y: +(onShip ? p.y + this.jumpY : p.y).toFixed(2), z: +p.z.toFixed(2),
      yaw: +this.yaw.toFixed(3),
      sp: +this.speed.toFixed(1),
    };
  }
}
