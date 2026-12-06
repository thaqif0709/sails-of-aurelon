import * as THREE from 'three';
import { Character } from '../entities/character';
import { Ship, HELM_POS, HALF_LEN, halfWidth, deckHeight, DECK_Y } from '../entities/ship';
import { heightAt } from '../world/waves';
import { terrainHeight } from '../world/islands';
import type { Input } from './input';

export type Mode = 'deck' | 'helm' | 'swim' | 'land' | 'air';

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
  private bobT = 0;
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

  private leaveShipToWorld(mode: Mode) {
    const h = this.frameYaw();
    this.updateWorldFromLocal();
    this.camYaw += h;
    this.yaw += h;
    this.ship = null;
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
    // Camera look.
    const sens = this.zoom ? 0.0009 : 0.0024;
    this.camYaw -= input.mouseDX * sens;
    this.camPitch = THREE.MathUtils.clamp(this.camPitch - input.mouseDY * sens, -1.35, 1.2);
    if (input.wheel) this.camDist = THREE.MathUtils.clamp(this.camDist + input.wheel * 1.2, 3, 30);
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
    const mv = this.moveVector(fwd, strafe);
    const spd = sprint ? 6.2 : 3.6;
    this.speed = mv.length() * spd;
    if (mv.lengthSq() > 0.01 && !this.firstPerson) this.yaw = Math.atan2(-mv.x, -mv.y);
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

  private updateWorld(dt: number, input: Input, fwd: number, strafe: number, sprint: boolean, time: number, ships: ShipRef[]) {
    const p = this.world;
    const water = heightAt(p.x, p.z, time);
    const ground = terrainHeight(p.x, p.z);
    const mv = this.moveVector(fwd, strafe);

    if (this.mode === 'air') {
      this.vel.y -= GRAVITY * dt;
      p.addScaledVector(this.vel, dt);
      this.speed = 0;
      const g = terrainHeight(p.x, p.z);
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
      else if (p.y < water - 0.4) { this.mode = 'swim'; this.vel.set(0, 0, 0); }
      return;
    }

    if (this.mode === 'swim') {
      const spd = sprint ? 4.2 : 2.8;
      this.speed = mv.length() * spd;
      p.x += mv.x * spd * dt;
      p.z += mv.y * spd * dt;
      p.y = heightAt(p.x, p.z, time) - 1.15;
      if (mv.lengthSq() > 0.01) this.yaw = Math.atan2(-mv.x, -mv.y);
      if (this.firstPerson) this.yaw = this.camYaw;
      const g = terrainHeight(p.x, p.z);
      if (g > heightAt(p.x, p.z, time) - 1.0) { this.mode = 'land'; p.y = g; }
      const near = this.findShipNear(ships, 3.2);
      if (near) {
        this.hint = near.mine ? 'E  climb aboard your ship' : 'E  climb aboard';
        if (input.tap('KeyE')) this.boardFromWorld(near);
      } else this.hint = 'Swimming · Shift to swim faster';
      return;
    }

    // On land.
    const spd = sprint ? 6.5 : 3.8;
    this.speed = mv.length() * spd;
    const nx = p.x + mv.x * spd * dt;
    const nz = p.z + mv.y * spd * dt;
    const ng = terrainHeight(nx, nz);
    if (ng - ground < 1.1 * spd * dt + 0.35) { p.x = nx; p.z = nz; }
    if (mv.lengthSq() > 0.01) this.yaw = Math.atan2(-mv.x, -mv.y);
    if (this.firstPerson) this.yaw = this.camYaw;
    const g = terrainHeight(p.x, p.z);
    if (input.tap('Space')) { this.mode = 'air'; this.vel.set(mv.x * spd, 7, mv.y * spd); p.y = g + 0.05; return; }
    p.y = g;
    if (g < water - 1.1) { this.mode = 'swim'; return; }
    const near = this.findShipNear(ships, 3.5);
    if (near) {
      this.hint = 'E  board the ship';
      if (input.tap('KeyE')) this.boardFromWorld(near);
    }
    void ground;
  }

  private pose(dt: number, time: number) {
    const c = this.character;
    const frame = this.frameYaw();
    c.root.position.copy(this.world);
    c.root.rotation.set(0, frame + this.yaw, 0);
    c.animate(dt, {
      speed: this.speed,
      airborne: this.mode === 'air' || this.jumpY > 0.05,
      swimming: this.mode === 'swim',
      steering: this.mode === 'helm' ? this.ship!.ship.state.rudder : undefined,
    });
    c.setVisible(!(this.firstPerson || this.zoom));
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
      cam.position.copy(eye);
      cam.rotation.set(0, 0, 0);
      cam.rotation.order = 'YXZ';
      cam.rotation.y = yaw;
      cam.rotation.x = this.camPitch;
      if (this.ship) cam.rotation.z = this.ship.ship.roll * 0.6;
      return;
    }
    const helm = this.mode === 'helm';
    const dist = helm ? Math.max(this.camDist, 1) * 2.6 + 4 : this.camDist;
    const target = helm && this.ship
      ? new THREE.Vector3(this.ship.ship.state.x, this.ship.ship.y + 5.5, this.ship.ship.state.z)
      : this.world.clone().add(new THREE.Vector3(0, 1.5, 0));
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
    // Smooth the floor under the camera too; terrain facets would otherwise pop it up and down.
    const floor = Math.max(water, ground);
    if (!isFinite(this.camFloor) || Math.abs(floor - this.camFloor) > 10) this.camFloor = floor;
    this.camFloor += (floor - this.camFloor) * Math.min(1, dt * (floor > this.camFloor ? 8 : 3));
    pos.y = Math.max(pos.y, this.camFloor);
    cam.position.lerp(pos, Math.min(1, dt * 12));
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
