/**
 * The great sea monsters' brains, like the Fangfins': one simulation per sea, run by the
 * sea server for everyone (so a crew fights the same beast), or by the game offline.
 * Pure maths with no rendering; the game draws what this decides.
 *
 * Every attack has a tell (a pose and a moment of warning) before it lands, so sailors
 * who watch can get clear. Some attacks leave the monster exposed afterwards: strikes
 * then do double damage. A ship's gun that hits a monster while it winds up breaks the
 * attack off and leaves it reeling.
 */
import { terrainHeight, safeAt, SAFE_ZONES } from './terrain.ts';
import { WRECKS, type Spot } from './sites.ts';

export type MonsterKind = 'knellbloom' | 'gallowmane' | 'vesperwick' | 'wreckback' | 'hushveil';
export type Pose = 'idle' | 'move' | 'tell' | 'attack' | 'hurt' | 'dead';
export const POSE_LIST: Pose[] = ['idle', 'move', 'tell', 'attack', 'hurt', 'dead'];

/** `h` is the ship's heading, for prey aboard one. */
export interface Prey { id: number; x: number; y: number; z: number; inWater: boolean; onShip?: boolean; h?: number }

export type MonsterEvent =
  /** A wind-up: which attack, where it is aimed and at whom, so the game can mark the water. */
  | { e: 'tell'; mon: number; attack: string; x: number; y: number; z: number; prey: number }
  | { e: 'hurt'; mon: number; prey: number; dmg: number }
  | { e: 'ram'; mon: number; prey: number; dmg: number }
  | { e: 'flare'; mon: number }
  | { e: 'ink'; mon: number }
  | { e: 'struck'; mon: number; by: number; dmg: number }
  /** Round shot caught it winding up: the attack is broken off and it reels, exposed. */
  | { e: 'stagger'; mon: number; by: number }
  | { e: 'kill'; mon: number; by: number[] };

/** One monster on the wire: id, x, y, z, yaw, pose, hp, flags (2 visible, 4 exposed). */
export type MonsterSnap = [number, number, number, number, number, number, number, number];

export interface LootDef { id: string; name: string; value: number; blurb: string }

interface Spec {
  name: string;
  title: string;
  hp: number;
  /** Hit radius in metres, for harpoons and for the server's reach check. */
  radius: number;
  /** How close a sailor must come before it notices, and how far it follows from home. */
  aggro: number;
  leash: number;
  speed: number;
  /** Where it swims: hanging in mid-water, along the surface, or on the seabed. */
  layer: 'mid' | 'surface' | 'floor';
  /** Who it hunts: swimmers only, or ships' crews too. */
  huntsShips: boolean;
  /** How far from its prey it likes to keep while waiting for its next attack. */
  stand: number;
  loot: LootDef[];
}

export const SPECS: Record<MonsterKind, Spec> = {
  knellbloom: {
    name: 'Knellbloom', title: 'the Drowned Bell', hp: 28, radius: 5.5, aggro: 30, leash: 28, speed: 1.8, layer: 'mid', huntsShips: false, stand: 9,
    loot: [
      { id: 'knellheart', name: 'Knellheart', value: 320, blurb: 'The clapper-core, still warm and faintly ringing.' },
      { id: 'bellglass', name: 'Bellglass shard', value: 110, blurb: 'A plate of the living bell, clear as bottle-glass and tougher than horn.' },
      { id: 'chimeknot', name: 'Chime-knot', value: 45, blurb: 'A severed bell-rope knot. It glows for a week and stings for longer.' },
    ],
  },
  gallowmane: {
    name: 'Gallowmane', title: 'the Wake-Weaver', hp: 64, radius: 3.5, aggro: 45, leash: 90, speed: 7, layer: 'surface', huntsShips: true, stand: 14,
    loot: [
      { id: 'bellowsheart', name: 'Bellows heart', value: 300, blurb: 'Still hot. Shipwrights pay for it to temper sky-steel.' },
      { id: 'manerope', name: 'Mane-rope', value: 95, blurb: 'A hank of its rope-like mane, stronger than hemp.' },
      { id: 'hoodfan', name: 'Hood-fan scale', value: 60, blurb: 'A coral-pink scale from its hood, big as a plate.' },
    ],
  },
  vesperwick: {
    name: 'Vesperwick', title: 'the Drowned Beacon', hp: 48, radius: 5, aggro: 32, leash: 40, speed: 3.2, layer: 'floor', huntsShips: false, stand: 11,
    loot: [
      { id: 'beaconcore', name: 'Beacon core', value: 520, blurb: 'A lantern-heart that never goes out. Lighthouse keepers would trade their towers for one.' },
      { id: 'embercrop', name: 'Ember crop', value: 160, blurb: 'The glowing crop from behind its gills, warm to the touch.' },
      { id: 'lanterncage', name: 'Lantern cage', value: 80, blurb: 'A caged lantern from its stalk, iron grown from bone.' },
    ],
  },
  wreckback: {
    name: 'Wreckback', title: 'the Galleon That Walks', hp: 40, radius: 5.5, aggro: 26, leash: 36, speed: 3.4, layer: 'floor', huntsShips: false, stand: 7,
    loot: [
      { id: 'sternlantern', name: 'Stern lantern', value: 260, blurb: 'Still burning, after all these years on its back.' },
      { id: 'greatclaw', name: 'Great-claw tip', value: 120, blurb: 'The tip of the claw that hammers keels.' },
      { id: 'barnaclegold', name: 'Barnacled gold', value: 70, blurb: 'Coins of Aurelon, grown into its shell.' },
    ],
  },
  hushveil: {
    name: 'Hushveil', title: 'the Ink Abbot', hp: 36, radius: 4.5, aggro: 30, leash: 34, speed: 3.6, layer: 'mid', huntsShips: false, stand: 10,
    loot: [
      { id: 'abbotseye', name: "Abbot's eye", value: 360, blurb: 'A golden lens the size of a dinner plate. It still follows you round the room.' },
      { id: 'inkpearl', name: 'Ink pearl', value: 130, blurb: 'A black pearl from its ink sac. Scribes say one will fill a library.' },
      { id: 'votivehook', name: 'Votive hook', value: 55, blurb: 'A brass-bright hook from a feeding arm, shaped like a shrine lamp bracket.' },
    ],
  },
};

const merryWidow = WRECKS.find((w) => w.name === 'The Merry Widow')!.pos;
const sorrowmere = WRECKS.find((w) => w.name === 'The Sorrowmere')!.pos;
const saltglass = WRECKS.find((w) => w.name === 'The Saltglass Galleon')!.pos;

/** Where each monster lives. */
export const MONSTER_HOMES: { kind: MonsterKind; home: Spot }[] = [
  // The bell hangs in mid-water beside the Merry Widow.
  { kind: 'knellbloom', home: { x: merryWidow.x + 26, y: -14, z: merryWidow.z } },
  // The serpent hunts the open channel between Dawnwatch, Palm Key and Lantern Cay.
  { kind: 'gallowmane', home: { x: 280, y: -1.4, z: -220 } },
  // The beacon lies in the Saltglass Deep, among the galleon's bones.
  { kind: 'vesperwick', home: { x: saltglass.x - 14, y: terrainHeight(saltglass.x - 14, saltglass.z + 10) + 2.2, z: saltglass.z + 10 } },
  // The walking wreck keeps to the sand by the Sorrowmere.
  { kind: 'wreckback', home: { x: sorrowmere.x - 10, y: terrainHeight(sorrowmere.x - 10, sorrowmere.z + 10) + 2, z: sorrowmere.z + 10 } },
  // The abbot keeps its vigil in the deep water east of Lantern Cay's shrine.
  { kind: 'hushveil', home: { x: 612, y: -13, z: -105 } },
];

/** Every item the monsters drop, for the shops and the save. */
export const MONSTER_LOOT: LootDef[] = Object.values(SPECS).flatMap((s) => s.loot);

const RESPAWN = 300;
const FLOAT = 12;
const r2 = (n: number) => Math.round(n * 100) / 100;
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

interface Attack { name: string; tell: number; act: number; exposed?: number }

class Monster {
  id: number;
  kind: MonsterKind;
  spec: Spec;
  home: Spot;
  x: number; y: number; z: number;
  vx = 0; vy = 0; vz = 0;
  yaw = 0;
  pose: Pose = 'idle';
  timer = 0;
  cooldown = 2;
  hp: number;
  target = 0;
  attack: Attack | null = null;
  aim = { x: 0, y: 0, z: 0 };
  hitOnce = new Set<number>();
  pulse = 0;
  respawn = 0;
  roam = Math.random() * 6;
  turn = 0;
  hitters = new Set<number>();
  /** The depth it wants to hold while hunting, for those that follow divers up and down. */
  depth = NaN;

  constructor(id: number, kind: MonsterKind, home: Spot) {
    this.id = id;
    this.kind = kind;
    this.spec = SPECS[kind];
    this.home = home;
    this.x = home.x; this.y = home.y; this.z = home.z;
    this.hp = this.spec.hp;
  }

  get alive() { return this.pose !== 'dead'; }
  get visible() { return this.pose !== 'dead' || this.respawn > RESPAWN - FLOAT; }
  /** Strikes land double while it recovers from a big attack. */
  get exposed() { return this.pose === 'hurt'; }
}

export const ATTACKS: Record<string, Attack> = {
  // Knellbloom
  toll: { name: 'The Toll', tell: 1.1, act: 0.4, exposed: 2 },
  chimes: { name: 'Reaping Chimes', tell: 0.9, act: 1.8 },
  // Gallowmane
  strike: { name: 'Bellows Strike', tell: 1.0, act: 0.7 },
  noose: { name: 'Wake Noose', tell: 2.0, act: 4.5, exposed: 3.5 },
  fluke: { name: 'Fluke Scythe', tell: 1.6, act: 0.5 },
  // Vesperwick
  gulp: { name: 'Tidal Gulp', tell: 1.1, act: 0.9, exposed: 2 },
  lash: { name: 'Stern Lash', tell: 1.0, act: 0.5 },
  flare: { name: 'Snuff and Flare', tell: 1.8, act: 0.3 },
  // Wreckback
  hammer: { name: 'Keel Hammer', tell: 1.0, act: 0.3, exposed: 4 },
  broadside: { name: 'Silt Broadside', tell: 1.0, act: 0.4 },
  charge: { name: 'Splinter Charge', tell: 0.9, act: 1.2 },
  // Hushveil
  shroud: { name: 'Ink Shroud', tell: 1.4, act: 3.2, exposed: 2.5 },
  grasp: { name: 'Votive Grasp', tell: 0.9, act: 0.5 },
  bolt: { name: 'Hood Bolt', tell: 1.0, act: 1.1 },
};

export class MonsterPack {
  readonly monsters: Monster[];

  constructor(homes = MONSTER_HOMES) {
    this.monsters = homes.map((h, k) => new Monster(k, h.kind, h.home));
  }

  step(dt: number, all: Prey[], wake = 260): MonsterEvent[] {
    const out: MonsterEvent[] = [];
    // Nobody in a safe harbour can be hunted.
    const prey = all.filter((p) => !safeAt(p.x, p.z));
    for (const m of this.monsters) {
      if (!all.some((p) => Math.hypot(p.x - m.x, p.z - m.z) < wake)) continue;
      this.think(m, dt, prey, out);
    }
    return out;
  }

  awake(prey: Prey[], wake = 260): MonsterSnap[] {
    return this.monsters.filter((m) => prey.some((p) => Math.hypot(p.x - m.x, p.z - m.z) < wake)).map((m) => this.snap(m));
  }

  snapshot(): MonsterSnap[] { return this.monsters.map((m) => this.snap(m)); }

  private snap(m: Monster): MonsterSnap {
    return [m.id, r2(m.x), r2(m.y), r2(m.z), r2(m.yaw), POSE_LIST.indexOf(m.pose), m.hp, (m.visible ? 2 : 0) | (m.exposed ? 4 : 0)];
  }

  /**
   * A strike from sailor `by`. Exposed monsters take double. `heavy` is round shot from
   * a ship's gun: landed during a wind-up, it breaks the attack off.
   */
  hit(id: number, dmg: number, by: number, heavy = false): MonsterEvent[] {
    const m = this.monsters[id];
    if (!m || !m.alive) return [];
    const d = m.exposed ? dmg * 2 : dmg;
    const stagger = heavy && m.pose === 'tell';
    m.hp = Math.max(0, m.hp - d);
    m.hitters.add(by);
    // Being struck makes it turn on whoever did it, if it has no prey yet.
    if (!m.target) m.target = by;
    if (m.hp <= 0) {
      m.pose = 'dead';
      m.respawn = RESPAWN;
      m.vx = m.vy = m.vz = 0;
      const all = [...m.hitters];
      m.hitters.clear();
      return [{ e: 'struck', mon: id, by, dmg: d }, { e: 'kill', mon: id, by: all }];
    }
    if (stagger) {
      m.pose = 'hurt'; m.timer = 2.2; m.attack = null; m.cooldown = 2;
      return [{ e: 'struck', mon: id, by, dmg: d }, { e: 'stagger', mon: id, by }];
    }
    return [{ e: 'struck', mon: id, by, dmg: d }];
  }

  private canHunt(m: Monster, p: Prey) {
    return p.inWater || (m.spec.huntsShips && !!p.onShip);
  }

  private think(m: Monster, dt: number, prey: Prey[], out: MonsterEvent[]) {
    const S = m.spec;
    m.timer -= dt;
    m.cooldown -= dt;

    if (m.pose === 'dead') {
      m.respawn -= dt;
      if (m.respawn <= 0 && !prey.some((p) => Math.hypot(p.x - m.home.x, p.z - m.home.z) < 60)) {
        m.pose = 'idle'; m.hp = S.hp; m.target = 0;
        m.x = m.home.x; m.y = m.home.y; m.z = m.home.z;
      }
      return;
    }

    // Keep or find its prey: someone it can reach, not too far from home.
    const fromHome = (p: Prey) => Math.hypot(p.x - m.home.x, p.z - m.home.z);
    let target = prey.find((p) => p.id === m.target && this.canHunt(m, p) && fromHome(p) < S.leash + S.aggro) ?? null;
    if (!target) {
      m.target = 0;
      let bd = S.aggro;
      for (const p of prey) {
        if (!this.canHunt(m, p) || fromHome(p) > S.leash + S.aggro) continue;
        const d = Math.hypot(p.x - m.x, p.y - m.y, p.z - m.z);
        if (d < bd) { bd = d; target = p; }
      }
      if (target) { m.target = target.id; m.cooldown = Math.max(m.cooldown, 1.5); }
    }

    m.depth = target && m.kind === 'hushveil' && (m.pose === 'idle' || m.pose === 'move') ? target.y : m.pose === 'idle' ? NaN : m.depth;
    let goalX = m.x, goalZ = m.z, speed = 0;
    switch (m.pose) {
      case 'idle':
      case 'move': {
        if (!target) {
          // Drift about its home.
          m.roam += dt * 0.08;
          goalX = m.home.x + Math.cos(m.roam) * S.leash * 0.3;
          goalZ = m.home.z + Math.sin(m.roam) * S.leash * 0.3;
          speed = S.speed * 0.45;
          m.pose = 'idle';
          break;
        }
        m.pose = 'move';
        // Close to its favourite range around the prey, circling as it waits.
        m.turn += dt * (S.layer === 'surface' ? 0.35 : 0.15);
        const a = Math.atan2(m.z - target.z, m.x - target.x) + dt * (S.layer === 'surface' ? 0.4 : 0.1);
        goalX = target.x + Math.cos(a) * S.stand;
        goalZ = target.z + Math.sin(a) * S.stand;
        speed = S.speed;
        if (m.cooldown <= 0) {
          const d = Math.hypot(target.x - m.x, target.y - m.y, target.z - m.z);
          const pick = this.choose(m, target, prey, d);
          if (pick) this.begin(m, pick, target, out);
        }
        break;
      }
      case 'tell': {
        // Winding up: it stops and faces its prey (the game shows the warning).
        if (target && m.kind !== 'wreckback' && m.attack !== ATTACKS.grasp && m.attack !== ATTACKS.bolt) m.aim = { x: target.x, y: target.y, z: target.z };
        this.faceTo(m, m.aim.x - m.x, m.aim.z - m.z, dt * 5);
        if (m.timer <= 0) {
          m.pose = 'attack';
          m.timer = m.attack!.act;
          m.pulse = 0;
          m.hitOnce.clear();
          this.strikeStart(m, prey, out);
        }
        break;
      }
      case 'attack': {
        this.strikeDuring(m, dt, prey, out);
        if (m.timer <= 0) {
          const ex = m.attack?.exposed ?? 0;
          m.vx = m.vz = 0;
          if (m.attack === ATTACKS.noose) {
            // Spent, it slides off and wallows a few fathoms off the beam, under the guns.
            const ship = prey.find((p) => p.id === m.target && p.onShip);
            if (ship) {
              const h = ship.h ?? 0, rx = Math.cos(h), rz = -Math.sin(h);
              const side = (m.x - ship.x) * rx + (m.z - ship.z) * rz >= 0 ? 1 : -1;
              m.x = ship.x + rx * side * 4; m.z = ship.z + rz * side * 4;
              m.vx = rx * side * 30; m.vz = rz * side * 30;
            }
          }
          if (ex) { m.pose = 'hurt'; m.timer = ex; } else this.recover(m);
        }
        break;
      }
      case 'hurt': {
        // Exposed: it can't move until it recovers.
        if (m.timer <= 0) this.recover(m);
        break;
      }
    }

    if (m.pose === 'idle' || m.pose === 'move') {
      // Stay near home.
      const hx = goalX - m.home.x, hz = goalZ - m.home.z, hd = Math.hypot(hx, hz);
      if (hd > S.leash) { goalX = m.home.x + (hx / hd) * S.leash; goalZ = m.home.z + (hz / hd) * S.leash; }
      let wx = goalX - m.x, wz = goalZ - m.z;
      const l = Math.hypot(wx, wz);
      if (l > 0.5) { wx *= speed / l; wz *= speed / l; } else { wx = wz = 0; }
      const k = Math.min(1, dt * 1.2);
      m.vx += (wx - m.vx) * k; m.vz += (wz - m.vz) * k;
      if (Math.hypot(m.vx, m.vz) > 0.3) this.faceTo(m, m.vx, m.vz, dt * 2.5);
      else if (target) this.faceTo(m, target.x - m.x, target.z - m.z, dt * 2);
    } else if (m.pose === 'tell' || m.pose === 'hurt') {
      m.vx *= Math.max(0, 1 - dt * 4); m.vz *= Math.max(0, 1 - dt * 4);
    }
    m.x += m.vx * dt; m.z += m.vz * dt;
    this.keepOut(m);
    this.settle(m, dt);
  }

  private choose(m: Monster, t: Prey, prey: Prey[], d: number): string | null {
    const near = (r: number) => prey.filter((p) => this.canHunt(m, p) && Math.hypot(p.x - m.x, p.y - m.y, p.z - m.z) < r);
    switch (m.kind) {
      case 'knellbloom':
        if (d > 18) return null;
        return near(14).length >= 2 || Math.random() < 0.45 ? 'chimes' : 'toll';
      case 'gallowmane':
        if (d > 22) return null;
        if (t.onShip) return Math.random() < 0.5 ? 'noose' : 'fluke';
        return 'strike';
      case 'vesperwick': {
        if (d > 16) return null;
        const behind = near(10).filter((p) => Math.abs(angDiff(Math.atan2(-(p.x - m.x), -(p.z - m.z)), m.yaw)) > 1.8);
        if (behind.length) return 'lash';
        return Math.random() < 0.2 ? 'flare' : 'gulp';
      }
      case 'wreckback':
        if (d > 15) return null;
        if (near(8).length >= 2) return 'broadside';
        return d > 8 ? 'charge' : 'hammer';
      case 'hushveil':
        if (d > 20) return null;
        if (near(11).length >= 2 || Math.random() < 0.3) return 'shroud';
        return d > 11 ? 'bolt' : 'grasp';
    }
  }

  private begin(m: Monster, id: string, t: Prey, out: MonsterEvent[]) {
    m.attack = ATTACKS[id];
    m.pose = 'tell';
    m.timer = m.attack.tell;
    // Most attacks follow their prey through the tell; the hammer and charge commit at once.
    m.aim = { x: t.x, y: t.y, z: t.z };
    out.push({ e: 'tell', mon: m.id, attack: id, x: r2(t.x), y: r2(t.y), z: r2(t.z), prey: t.id });
  }

  private recover(m: Monster) {
    m.pose = 'move';
    m.attack = null;
    m.cooldown = 2.2 + Math.random() * 2;
  }

  private hurtAll(m: Monster, prey: Prey[], test: (p: Prey) => boolean, dmg: number, out: MonsterEvent[], once = true) {
    for (const p of prey) {
      if (!this.canHunt(m, p) || !test(p)) continue;
      if (once && m.hitOnce.has(p.id)) continue;
      m.hitOnce.add(p.id);
      out.push({ e: 'hurt', mon: m.id, prey: p.id, dmg });
    }
  }

  private strikeStart(m: Monster, prey: Prey[], out: MonsterEvent[]) {
    const id = Object.keys(ATTACKS).find((k) => ATTACKS[k] === m.attack);
    const d3 = (p: Prey, x = m.x, y = m.y, z = m.z) => Math.hypot(p.x - x, p.y - y, p.z - z);
    switch (id) {
      case 'toll':
        // A stinging ring to 15 m. Divers well below the rim are under it and safe.
        this.hurtAll(m, prey, (p) => d3(p) < 15 && p.y > m.y - 5, 20, out);
        break;
      case 'strike': {
        // The head comes down where its prey was a moment ago.
        const dx = m.aim.x - m.x, dz = m.aim.z - m.z, l = Math.hypot(dx, dz) || 1;
        m.vx = (dx / l) * 24; m.vz = (dz / l) * 24;
        break;
      }
      case 'fluke':
        // The tail comes down across the deck: it bruises the crew and stoves in a plank.
        this.hurtAll(m, prey, (p) => !!p.onShip && Math.hypot(p.x - m.aim.x, p.z - m.aim.z) < 10, 12, out);
        for (const p of prey) if (p.onShip && Math.hypot(p.x - m.aim.x, p.z - m.aim.z) < 10) out.push({ e: 'ram', mon: m.id, prey: p.id, dmg: 5 });
        break;
      case 'gulp': {
        const dx = m.aim.x - m.x, dz = m.aim.z - m.z, l = Math.hypot(dx, dz) || 1;
        const v = Math.min(15, l / 0.9 + 3);
        m.vx = (dx / l) * v; m.vz = (dz / l) * v;
        break;
      }
      case 'lash':
        this.hurtAll(m, prey, (p) => d3(p) < 10 && Math.abs(angDiff(Math.atan2(-(p.x - m.x), -(p.z - m.z)), m.yaw)) > 1.2, 20, out);
        break;
      case 'flare':
        out.push({ e: 'flare', mon: m.id });
        break;
      case 'hammer':
        this.hurtAll(m, prey, (p) => Math.hypot(p.x - m.aim.x, p.z - m.aim.z) < 3.5 && Math.abs(p.y - m.aim.y) < 4, 30, out);
        break;
      case 'broadside':
        this.hurtAll(m, prey, (p) => d3(p) < 8, 10, out);
        break;
      case 'charge': {
        const dx = m.aim.x - m.x, dz = m.aim.z - m.z, l = Math.hypot(dx, dz) || 1;
        m.vx = (dx / l) * 12; m.vz = (dz / l) * 12;
        break;
      }
      case 'shroud':
        out.push({ e: 'ink', mon: m.id });
        break;
      case 'grasp':
        // The two long arms snap shut on where its prey was when it wound up.
        this.hurtAll(m, prey, (p) => d3(p, m.aim.x, m.aim.y, m.aim.z) < 3.5, 25, out);
        break;
      case 'bolt': {
        // Jets hood-first through where its prey was, well past it.
        const dx = m.aim.x - m.x, dz = m.aim.z - m.z, l = Math.hypot(dx, dz) || 1;
        m.vx = (dx / l) * 16; m.vz = (dz / l) * 16;
        break;
      }
    }
  }

  private strikeDuring(m: Monster, dt: number, prey: Prey[], out: MonsterEvent[]) {
    const id = Object.keys(ATTACKS).find((k) => ATTACKS[k] === m.attack);
    const d3 = (p: Prey) => Math.hypot(p.x - m.x, p.y - m.y, p.z - m.z);
    const was = m.pulse;
    m.pulse += dt;
    const every = (s: number) => Math.floor(m.pulse / s) > Math.floor(was / s) || was === 0;
    switch (id) {
      case 'chimes':
        // A sweep of stinging chimes at bell height; right under the bell is safe.
        if (every(0.6)) {
          m.hitOnce.clear();
          this.hurtAll(m, prey, (p) => { const h = Math.hypot(p.x - m.x, p.z - m.z); return h > 3.5 && h < 14 && Math.abs(p.y - m.y) < 4; }, 8, out);
        }
        break;
      case 'strike':
        this.hurtAll(m, prey, (p) => (p.onShip ? Math.hypot(p.x - m.x, p.z - m.z) < 7 : d3(p) < 5), 30, out);
        m.vx *= Math.max(0, 1 - dt * 3); m.vz *= Math.max(0, 1 - dt * 3);
        break;
      case 'noose':
        // Coiled around a ship: it squeezes the hull every 1.5 s.
        if (every(1.5)) {
          const ship = prey.find((p) => p.id === m.target && p.onShip);
          if (ship) {
            out.push({ e: 'ram', mon: m.id, prey: ship.id, dmg: 7 });
            m.x += (ship.x - m.x) * 0.5; m.z += (ship.z - m.z) * 0.5;
          }
        }
        break;
      case 'gulp':
        this.hurtAll(m, prey, (p) => d3(p) < (p.id === m.target ? 4.5 : 3), 40, out);
        break;
      case 'charge':
        this.hurtAll(m, prey, (p) => d3(p) < 3.2, 20, out);
        break;
      case 'shroud':
        // A cloud of stinging ink 12 m across: every breath of it bites, so swim clear.
        if (every(0.8)) {
          m.hitOnce.clear();
          this.hurtAll(m, prey, (p) => d3(p) < 12, 7, out);
        }
        break;
      case 'bolt':
        this.hurtAll(m, prey, (p) => d3(p) < 4, 18, out);
        if (m.pulse > 0.7) { m.vx *= Math.max(0, 1 - dt * 5); m.vz *= Math.max(0, 1 - dt * 5); }
        break;
    }
  }

  private faceTo(m: Monster, dx: number, dz: number, k: number) {
    if (dx * dx + dz * dz < 1e-4) return;
    const want = Math.atan2(-dx, -dz);
    m.yaw += angDiff(want, m.yaw) * Math.min(1, k);
    m.yaw = Math.atan2(Math.sin(m.yaw), Math.cos(m.yaw));
  }

  private keepOut(m: Monster) {
    for (const z of SAFE_ZONES) {
      const dx = m.x - z.x, dz = m.z - z.z, d = Math.hypot(dx, dz);
      if (d < z.r) { m.x = z.x + (dx / (d || 1)) * z.r; m.z = z.z + (dz / (d || 1)) * z.r; }
    }
    // Never onto land or into the shallows.
    const g = terrainHeight(m.x, m.z);
    const minDepth = m.spec.layer === 'surface' ? -6 : -6;
    if (g > minDepth) {
      m.x -= m.vx * 0.05; m.z -= m.vz * 0.05;
      m.vx *= -0.3; m.vz *= -0.3;
    }
  }

  private settle(m: Monster, dt: number) {
    const g = terrainHeight(m.x, m.z);
    let want: number;
    if (m.spec.layer === 'surface') want = m.home.y;
    else if (m.spec.layer === 'floor') want = g + (m.home.y - terrainHeight(m.home.x, m.home.z));
    else if (isFinite(m.depth)) want = Math.max(g + 5, Math.min(-4, m.depth));
    else want = Math.max(g + 6, Math.min(-8, m.home.y + Math.sin(m.roam * 3) * 1.5));
    m.y += (want - m.y) * Math.min(1, dt * 2);
  }
}
