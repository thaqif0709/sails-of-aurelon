import * as THREE from 'three';
import { Ship } from '../entities/ship';
import { Character, DEFAULT_LOOK, type CharacterLook } from '../entities/character';
import type { SailorState } from './net';

const DELAY = 160; // ms of interpolation delay

interface Snap { t: number; s: SailorState }

function lerpAngle(a: number, b: number, f: number) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * f;
}

export function toLook(raw: Record<string, number>): CharacterLook {
  const l = { ...DEFAULT_LOOK };
  for (const k of Object.keys(l) as (keyof CharacterLook)[]) if (typeof raw[k] === 'number') l[k] = raw[k];
  return l;
}

/** Another sailor in the sea: their ship and their character, smoothed between updates. */
export class RemoteSailor {
  readonly ship: Ship;
  readonly character: Character;
  readonly label: HTMLDivElement;
  private snaps: Snap[] = [];
  name: string;
  hasState = false;
  wave = 0;
  // Interpolated player data.
  pMode = 'deck';
  pShip = 0;
  pPos = new THREE.Vector3();
  pYaw = 0;
  pSpeed = 0;

  constructor(readonly id: number, name: string, look: Record<string, number>, labelLayer: HTMLElement) {
    this.name = name;
    const l = toLook(look);
    this.ship = new Ship({ hull: look.hull ?? 0, sail: look.sail ?? 0, trim: look.trim ?? 0 }, false);
    this.character = new Character(l);
    this.label = document.createElement('div');
    this.label.className = 'name-tag';
    this.label.textContent = name;
    labelLayer.appendChild(this.label);
  }

  setLook(look: Record<string, number>, name: string) {
    this.name = name;
    this.label.textContent = name;
    this.character.setLook(toLook(look));
    this.ship.setStyle({ hull: look.hull ?? 0, sail: look.sail ?? 0, trim: look.trim ?? 0 });
  }

  push(s: SailorState) {
    this.snaps.push({ t: performance.now(), s });
    if (this.snaps.length > 30) this.snaps.shift();
    if (!this.hasState) {
      this.hasState = true;
      const st = this.ship.state;
      st.x = s.ship.x; st.z = s.ship.z; st.heading = s.ship.h;
    }
  }

  /** Advance interpolation. Returns false until the first state arrives. */
  interpolate(): boolean {
    if (!this.snaps.length) return false;
    const t = performance.now() - DELAY;
    let a = this.snaps[0], b = this.snaps[this.snaps.length - 1];
    for (let i = 0; i < this.snaps.length - 1; i++) {
      if (this.snaps[i].t <= t && this.snaps[i + 1].t >= t) { a = this.snaps[i]; b = this.snaps[i + 1]; break; }
    }
    const span = b.t - a.t;
    const f = span > 0 ? THREE.MathUtils.clamp((t - a.t) / span, 0, 1) : 1;
    const st = this.ship.state;
    const A = a.s.ship, B = b.s.ship;
    st.x = A.x + (B.x - A.x) * f;
    st.z = A.z + (B.z - A.z) * f;
    st.heading = lerpAngle(A.h, B.h, f);
    st.speed = A.sp + (B.sp - A.sp) * f;
    st.sail = A.sl + (B.sl - A.sl) * f;
    st.rudder = A.r + (B.r - A.r) * f;
    this.ship.holes = B.ho ?? 0;
    if (B.st) this.ship.setStyle({ hull: B.st[0], sail: B.st[1], trim: B.st[2] });

    const pa = a.s.p, pb = b.s.p;
    this.pMode = pb.m;
    this.pShip = pb.s;
    if (pa.s === pb.s) {
      this.pPos.set(pa.x + (pb.x - pa.x) * f, pa.y + (pb.y - pa.y) * f, pa.z + (pb.z - pa.z) * f);
      this.pYaw = lerpAngle(pa.yaw, pb.yaw, f);
    } else {
      this.pPos.set(pb.x, pb.y, pb.z);
      this.pYaw = pb.yaw;
    }
    this.pSpeed = pb.sp;
    // Drop snapshots we no longer need.
    while (this.snaps.length > 2 && this.snaps[1].t < t) this.snaps.shift();
    return true;
  }

  dispose() {
    this.label.remove();
  }
}
