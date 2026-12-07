import * as THREE from 'three';
import { toonMaterial } from '../render/materials';
import { heightAt } from '../world/waves';
import { terrainHeight } from '../world/islands';
import type { Look } from '../world/daycycle';

export const HULL_COLORS = ['#5a3a26', '#2f3a4a', '#6a2a2a', '#2e4a38', '#3a2a44', '#d8d0c0'];
export const SAIL_COLORS = ['#f2ead8', '#e8c88a', '#c84a3a', '#2c2c34', '#5a8ac8', '#8ac89a'];
export const TRIM_COLORS = ['#c8a24a', '#e8e0d0', '#3a8a8a', '#a83a3a', '#6a4aa8', '#e8a83a'];

/** Ship-local geometry. Forward is -z. The main deck is at y = 1.6, the quarterdeck at y = 2.8. */
export const DECK_Y = 1.6;
export const QUARTER_Y = 2.8;
export const QUARTER_Z = 3.6;
export const HELM_POS = new THREE.Vector3(0, QUARTER_Y, 5.2);
export const HALF_LEN = 8;

export function halfWidth(lz: number): number {
  if (lz < -3.5) {
    const t = (-3.5 - lz) / (HALF_LEN - 3.5);
    return Math.max(0.05, 2.55 * (1 - t * t * 0.95));
  }
  if (lz > 6) return 2.55 - (lz - 6) * 0.25;
  return 2.55;
}

export function deckHeight(lz: number): number {
  return lz > QUARTER_Z ? QUARTER_Y : DECK_Y;
}

export interface ShipStyle { hull: number; sail: number; trim: number }

export interface ShipState {
  x: number; z: number; heading: number; speed: number;
  sail: number; rudder: number;
}

function faceColored(positions: number[], colors: number[], a: number[], b: number[], c: number[], col: THREE.Color) {
  positions.push(...a, ...b, ...c);
  for (let k = 0; k < 3; k++) colors.push(col.r, col.g, col.b);
}

function buildHull(style: ShipStyle): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const hull = new THREE.Color(HULL_COLORS[style.hull % HULL_COLORS.length]);
  const hullLight = hull.clone().multiplyScalar(1.25);
  const trim = new THREE.Color(TRIM_COLORS[style.trim % TRIM_COLORS.length]);
  const bottom = new THREE.Color('#7a2e22');
  const deck = new THREE.Color('#a8865a');
  const deck2 = new THREE.Color('#9a7a50');

  const stations: number[] = [];
  for (let z = -HALF_LEN; z <= HALF_LEN + 0.001; z += 1) stations.push(z);
  const top = (z: number) => deckHeight(z) + 0.55 + 0.35 * Math.pow(Math.max(0, -z - 3) / 5, 2);
  const ring = (z: number) => {
    const w = halfWidth(z);
    const yt = top(z);
    return [
      [-w, yt, z], [-w * 0.98, 0.9, z], [-w * 0.82, -0.2, z], [-w * 0.45, -1.0, z], [0, -1.45, z],
      [w * 0.45, -1.0, z], [w * 0.82, -0.2, z], [w * 0.98, 0.9, z], [w, yt, z],
    ];
  };
  for (let s = 0; s < stations.length - 1; s++) {
    const A = ring(stations[s]);
    const B = ring(stations[s + 1]);
    for (let k = 0; k < A.length - 1; k++) {
      const y = (A[k][1] + A[k + 1][1]) / 2;
      let c = y < -0.15 ? bottom : y > 1.5 ? (k === 0 || k === A.length - 2 ? trim : hullLight) : hull;
      if (y > 0.4 && y < 0.95) c = hullLight;
      // Port side winds one way, starboard the other, so all faces point outward.
      faceColored(pos, col, A[k], B[k], B[k + 1], c);
      faceColored(pos, col, A[k], B[k + 1], A[k + 1], c);
    }
  }
  // Transom (stern face).
  const S = ring(HALF_LEN);
  const center = [0, 0.6, HALF_LEN];
  for (let k = 0; k < S.length - 1; k++) faceColored(pos, col, center, S[k + 1], S[k], k < 2 || k > 5 ? hullLight : S[k][1] < -0.15 ? bottom : hull);
  faceColored(pos, col, center, S[0], S[S.length - 1], hullLight);
  // Decks. Split at the quarterdeck step so its floor meets the front wall exactly.
  const deckStations = [...stations, QUARTER_Z].sort((a, b) => a - b);
  for (let s = 0; s < deckStations.length - 1; s++) {
    const z0 = deckStations[s], z1 = deckStations[s + 1];
    const zm = (z0 + z1) / 2;
    const y = deckHeight(zm);
    const w0 = halfWidth(z0) * 0.97, w1 = halfWidth(z1) * 0.97;
    const c = s % 2 ? deck : deck2;
    faceColored(pos, col, [-w0, y, z0], [w1, y, z1], [w0, y, z0], c);
    faceColored(pos, col, [-w0, y, z0], [-w1, y, z1], [w1, y, z1], c);
  }
  // Quarterdeck front wall.
  const wq = halfWidth(QUARTER_Z) * 0.97;
  faceColored(pos, col, [-wq, DECK_Y, QUARTER_Z], [wq, DECK_Y, QUARTER_Z], [wq, QUARTER_Y, QUARTER_Z], hullLight);
  faceColored(pos, col, [-wq, DECK_Y, QUARTER_Z], [wq, QUARTER_Y, QUARTER_Z], [-wq, QUARTER_Y, QUARTER_Z], hullLight);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

function box(w: number, h: number, d: number, color: string) {
  return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), toonMaterial({ color }));
}

export class Ship {
  readonly group = new THREE.Group();
  readonly hull: THREE.Group = new THREE.Group();
  readonly state: ShipState = { x: 0, z: 0, heading: 0, speed: 0, sail: 0, rudder: 0 };
  sailTarget = 0;
  y = 0;
  pitch = 0;
  roll = 0;
  private sailMesh!: THREE.Mesh;
  private sailBase!: Float32Array;
  private sailMat!: THREE.MeshToonMaterial;
  private wheel!: THREE.Group;
  private flag!: THREE.Mesh;
  private lanternMat!: THREE.MeshBasicMaterial;
  readonly light: THREE.PointLight | null;
  private wake: Wake;
  style: ShipStyle;
  grounded = 0;

  constructor(style: ShipStyle, withLight: boolean) {
    this.style = style;
    this.group.add(this.hull);
    this.build();
    this.light = withLight ? new THREE.PointLight('#ffb766', 0, 26, 1.5) : null;
    if (this.light) {
      this.light.position.set(-1.7, 4.4, 7.1);
      this.hull.add(this.light);
    }
    this.wake = new Wake();
  }

  get wakeObject() { return this.wake.points; }

  setStyle(style: ShipStyle) {
    if (style.hull === this.style.hull && style.sail === this.style.sail && style.trim === this.style.trim) return;
    this.style = style;
    const keep = this.light;
    this.hull.clear();
    this.build();
    if (keep) this.hull.add(keep);
  }

  private build() {
    const mat = toonMaterial({ vertexColors: true, side: THREE.DoubleSide });
    this.hull.add(new THREE.Mesh(buildHull(this.style), mat));

    // Rails along both sides.
    const railMat = toonMaterial({ color: '#6a4a30' });
    for (const side of [-1, 1]) {
      for (let z = -6.5; z < HALF_LEN; z += 1) {
        const w = halfWidth(z + 0.5) * side * 0.97;
        const y = deckHeight(z + 0.5);
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.9, 0.16), railMat);
        post.position.set(w, y + 0.45, z + 0.5);
        this.hull.add(post);
      }
    }
    // Mast, yard and boom.
    const wood = '#7a5634';
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.26, 15, 6), toonMaterial({ color: wood }));
    mast.position.set(0, DECK_Y + 7.5, -1.2);
    this.hull.add(mast);
    const yard = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 9, 5), toonMaterial({ color: wood }));
    yard.rotation.z = Math.PI / 2;
    yard.position.set(0, DECK_Y + 13.2, -1.05);
    this.hull.add(yard);
    const crow = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.7, 0.7, 8), toonMaterial({ color: '#6a4a30' }));
    crow.position.set(0, DECK_Y + 11.6 + 3.2, -1.2);
    this.hull.add(crow);
    const sprit = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.16, 6, 5), toonMaterial({ color: wood }));
    // Tilted up and forward, its thin tip holding the jib's front corner.
    sprit.rotation.x = -(Math.PI / 2 - 0.35);
    sprit.position.set(0, DECK_Y + 2.6 - 3 * Math.sin(0.35), -HALF_LEN - 4.2 + 3 * Math.cos(0.35));
    this.hull.add(sprit);

    // Main sail: a segmented sheet that bellies out with the wind.
    const sg = new THREE.PlaneGeometry(8.4, 9.4, 6, 8);
    sg.translate(0, -4.7, 0);
    this.sailBase = Float32Array.from(sg.getAttribute('position').array as Float32Array);
    this.sailMat = toonMaterial({ color: SAIL_COLORS[this.style.sail % SAIL_COLORS.length], side: THREE.DoubleSide });
    this.sailMesh = new THREE.Mesh(sg, this.sailMat);
    this.sailMesh.position.set(0, DECK_Y + 13.1, -0.85);
    this.hull.add(this.sailMesh);

    // Jib: a fixed triangle from bowsprit to mast.
    const jg = new THREE.BufferGeometry();
    jg.setAttribute('position', new THREE.Float32BufferAttribute([0, DECK_Y + 2.6, -HALF_LEN - 4.2, 0, DECK_Y + 12.4, -1.5, 0, DECK_Y + 1.4, -3.2], 3));
    jg.computeVertexNormals();
    this.hull.add(new THREE.Mesh(jg, this.sailMat));

    // Flag.
    const fg = new THREE.PlaneGeometry(1.8, 1.1, 4, 1);
    fg.translate(0.9, 0, 0);
    this.flag = new THREE.Mesh(fg, toonMaterial({ color: TRIM_COLORS[this.style.trim % TRIM_COLORS.length], side: THREE.DoubleSide }));
    this.flag.position.set(0, DECK_Y + 15.3, -1.2);
    this.hull.add(this.flag);

    // Helm wheel.
    this.wheel = new THREE.Group();
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.07, 4, 10), toonMaterial({ color: '#7a5634' }));
    this.wheel.add(rim);
    for (let k = 0; k < 4; k++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.08, 0.08), toonMaterial({ color: '#8a6440' }));
      spoke.rotation.z = (k / 4) * Math.PI;
      this.wheel.add(spoke);
    }
    this.wheel.position.set(HELM_POS.x, HELM_POS.y + 1.15, HELM_POS.z - 0.75);
    this.hull.add(this.wheel);
    const stand = box(0.3, 1.1, 0.3, '#6a4a30');
    stand.position.set(HELM_POS.x, HELM_POS.y + 0.55, HELM_POS.z - 0.85);
    this.hull.add(stand);

    // Stern lantern.
    this.lanternMat = new THREE.MeshBasicMaterial({ color: '#ffc46a' });
    const lantern = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 0), this.lanternMat);
    lantern.position.set(-1.7, QUARTER_Y + 1.6, HALF_LEN - 0.9);
    this.hull.add(lantern);
    const pole = box(0.08, 1.3, 0.08, '#3a3a40');
    pole.position.set(-1.7, QUARTER_Y + 0.75, HALF_LEN - 0.9);
    this.hull.add(pole);

    // Cannons.
    for (const side of [-1, 1]) {
      for (const z of [-2.2, 1.2]) {
        const c = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 1.6, 6), toonMaterial({ color: '#2a2a30' }));
        c.rotation.z = Math.PI / 2;
        c.position.set(side * 1.85, DECK_Y + 0.45, z);
        this.hull.add(c);
      }
    }
    // Barrels and a crate.
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.9, 7), toonMaterial({ color: '#8a6038' }));
    barrel.position.set(-1.6, DECK_Y + 0.45, 2.6);
    this.hull.add(barrel);
    const b2 = barrel.clone();
    b2.position.set(-1.1, DECK_Y + 0.45, 3.0);
    this.hull.add(b2);
    const crate = box(0.9, 0.9, 0.9, '#9a7448');
    crate.position.set(1.5, DECK_Y + 0.45, -4.2);
    crate.rotation.y = 0.4;
    this.hull.add(crate);
  }

  /** Owner-side sailing physics. */
  simulate(dt: number, wind: { dir: THREE.Vector2; strength: number }) {
    const s = this.state;
    s.sail += (this.sailTarget - s.sail) * Math.min(1, dt * 0.8);
    const fx = -Math.sin(s.heading), fz = -Math.cos(s.heading);
    const c = fx * wind.dir.x + fz * wind.dir.y;
    const eff = THREE.MathUtils.clamp(0.62 + 0.5 * c - 0.38 * c * c, 0.06, 1) * 1.25;
    let target = s.sail * eff * 15 * wind.strength * this.speedMul;
    if (s.sail < 0.05 && this.rowing !== 0) target = this.rowing * 2.2;
    s.speed += (target - s.speed) * Math.min(1, dt * (target > s.speed ? 0.22 : 0.4));
    const turn = s.rudder * (0.12 + Math.min(Math.abs(s.speed), 12) * 0.03);
    s.heading += turn * dt * Math.sign(s.speed >= -0.1 ? 1 : -1);

    // Grounding: probe the keel ahead.
    const nx = s.x + fx * s.speed * dt;
    const nz = s.z + fz * s.speed * dt;
    const probeAhead = Math.sign(s.speed || 1) * (HALF_LEN + 1);
    const bowH = terrainHeight(nx + fx * probeAhead, nz + fz * probeAhead);
    const midH = terrainHeight(nx, nz);
    if (bowH > -1.3 || midH > -1.1) {
      // A fresh knock (not one still bouncing off the same rock) scrapes the hull.
      if (this.grounded < 0.2 && Math.abs(s.speed) > 1.5) this.onScrape?.(Math.abs(s.speed));
      s.speed *= -0.25;
      this.grounded = 1;
    } else {
      s.x = nx;
      s.z = nz;
    }
    this.grounded = Math.max(0, this.grounded - dt * 2);
  }
  rowing = 0;
  /** Rigging upgrades and hull damage scale the top speed. */
  speedMul = 1;
  /** Called when the ship hits ground at speed (owner side). */
  onScrape?: (speed: number) => void;

  /** Pose the ship on the waves. Runs for every ship, local or remote. */
  float(time: number, dt: number, look: Look, wind: { dir: THREE.Vector2; strength: number }) {
    const s = this.state;
    const fx = -Math.sin(s.heading), fz = -Math.cos(s.heading);
    const rx = -fz, rz = fx;
    const hb = heightAt(s.x + fx * 6, s.z + fz * 6, time);
    const hs = heightAt(s.x - fx * 6, s.z - fz * 6, time);
    const hp = heightAt(s.x - rx * 2.2, s.z - rz * 2.2, time);
    const hr = heightAt(s.x + rx * 2.2, s.z + rz * 2.2, time);
    const k = Math.min(1, dt * 4);
    const targetY = (hb + hs + hp + hr) / 4 - 0.1;
    const targetPitch = Math.atan2(hb - hs, 12);
    const side = Math.sign(rx * wind.dir.x + rz * wind.dir.y);
    const targetRoll = Math.atan2(hp - hr, 4.4) * 0.8 + side * s.sail * 0.06 * Math.min(1, Math.abs(s.speed) / 6);
    this.y += (targetY - this.y) * k;
    this.pitch += (targetPitch - this.pitch) * k;
    this.roll += (targetRoll - this.roll) * k;

    this.group.position.set(s.x, this.y, s.z);
    this.group.rotation.set(0, s.heading, 0);
    this.hull.rotation.set(this.pitch, 0, this.roll);
    if (this.grounded > 0) this.hull.position.x = Math.sin(time * 60) * 0.05 * this.grounded;
    else this.hull.position.x = 0;

    // Sail: furl and belly.
    const pos = this.sailMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const furl = 0.12 + 0.88 * s.sail;
    const belly = (0.4 + 1.6 * wind.strength) * s.sail;
    for (let i = 0; i < pos.count; i++) {
      const bx = this.sailBase[i * 3], by = this.sailBase[i * 3 + 1];
      const u = bx / 4.2, v = -by / 9.4;
      const y = by * furl;
      const z = -belly * (1 - u * u) * Math.sin(Math.PI * Math.min(1, v * furl + 0.05)) + Math.sin(time * 2.2 + v * 3) * 0.04;
      pos.setXYZ(i, bx, y, z);
    }
    pos.needsUpdate = true;
    this.sailMesh.geometry.computeVertexNormals();
    // Backlit sails glow with the sky's tint.
    this.sailMat.emissive.copy(look.sailTint).multiplyScalar(0.18 + 0.12 * look.bloom);

    this.wheel.rotation.z = -s.rudder * 2.2;
    const windAngle = Math.atan2(wind.dir.x, wind.dir.y) - s.heading;
    this.flag.rotation.y = windAngle + Math.PI / 2 + Math.sin(time * 6) * 0.15;
    this.lanternMat.color.setRGB(1, 0.77, 0.42).multiplyScalar(0.3 + look.lanterns * (0.95 + 0.05 * Math.sin(time * 11)));
    if (this.light) this.light.intensity = look.lanterns * 7;

    this.wake.update(dt, this, look, time);
  }
}

/** Foam (by day) or glowing plankton (by night) trailing behind a ship. */
class Wake {
  readonly points: THREE.Points;
  private N = 220;
  private pos: Float32Array;
  private life: Float32Array;
  private head = 0;
  private acc = 0;
  private mat: THREE.PointsMaterial;

  constructor() {
    this.pos = new Float32Array(this.N * 3);
    this.life = new Float32Array(this.N);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.mat = new THREE.PointsMaterial({ size: 0.9, color: '#ffffff', transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
  }

  update(dt: number, ship: Ship, look: Look, time: number) {
    const s = ship.state;
    const fx = -Math.sin(s.heading), fz = -Math.cos(s.heading);
    const spd = Math.abs(s.speed);
    this.acc += dt * spd * 3;
    while (this.acc > 1) {
      this.acc -= 1;
      const i = this.head;
      this.head = (this.head + 1) % this.N;
      const side = Math.random() < 0.5 ? -1 : 1;
      const back = Math.random() * 4;
      this.pos[i * 3] = s.x - fx * (HALF_LEN - back) + fz * side * (1.8 + Math.random());
      this.pos[i * 3 + 2] = s.z - fz * (HALF_LEN - back) - fx * side * (1.8 + Math.random());
      this.life[i] = 1;
    }
    for (let i = 0; i < this.N; i++) {
      if (this.life[i] <= 0) { this.pos[i * 3 + 1] = -999; continue; }
      this.life[i] -= dt * 0.35;
      this.pos[i * 3 + 1] = heightAt(this.pos[i * 3], this.pos[i * 3 + 2], time) + 0.15;
    }
    (this.points.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    const night = look.stars;
    this.mat.color.setRGB(1 - night * 0.75, 1 - night * 0.05, 1 - night * 0.1);
    this.mat.opacity = 0.5 + night * 0.4;
  }
}
