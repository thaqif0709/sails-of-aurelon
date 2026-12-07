// The great sea monsters of each sea, run here so every crew fights the same beast.
// The brains are shared with the game (src/shared/monsters.ts, run directly by Node).

import { MonsterPack, SPECS } from '../src/shared/monsters.ts';

const STEP = 0.05;
const HIT_REACH = 34;
const HIT_GAP_MS = 450;

function sailorPos(s) {
  const st = s.state;
  if (!st || !st.p) return null;
  const p = st.p;
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) return null;
  if (p.s && st.ship && Number.isFinite(st.ship.x) && Number.isFinite(st.ship.z)) return { x: st.ship.x, y: 1, z: st.ship.z, onShip: true, inWater: false };
  return { x: p.x, y: p.y, z: p.z, onShip: false, inWater: p.m === 'swim' || p.m === 'dive' };
}

function prey(sea) {
  const out = [];
  for (const s of sea.sailors.values()) {
    const p = sailorPos(s);
    if (p) out.push({ id: s.id, x: p.x, y: p.y, z: p.z, inWater: p.inWater, onShip: p.onShip });
  }
  return out;
}

/** Advance a sea's monsters by `dt` seconds and send what changed. */
export function tickMonsters(sea, dt, broadcast) {
  sea.monsters ??= new MonsterPack();
  const list = prey(sea);
  if (!list.length) return;
  const events = [];
  for (let t = 0; t < dt - 1e-6; t += STEP) events.push(...sea.monsters.step(Math.min(STEP, dt - t), list));
  const snaps = sea.monsters.awake(list);
  if (snaps.length) broadcast(sea, { t: 'mons', list: snaps });
  if (events.length) broadcast(sea, { t: 'monEv', list: events });
}

/** A sailor's harpoon struck a monster. Checked, then applied for everyone. */
export function hitMonster(sea, sailor, msg, broadcast) {
  if (!sea.monsters) return;
  const id = Number(msg.id);
  const mon = sea.monsters.monsters[id];
  if (!Number.isInteger(id) || !mon || !mon.alive) return;
  const now = Date.now();
  if (now - (sailor.lastMonHit || 0) < HIT_GAP_MS) return;
  const at = sailorPos(sailor);
  const reach = HIT_REACH + SPECS[mon.kind].radius + (at && at.onShip ? 12 : 0);
  if (!at || Math.hypot(at.x - mon.x, at.y - mon.y, at.z - mon.z) > reach) return;
  sailor.lastMonHit = now;
  const dmg = Math.max(1, Math.min(3, Math.floor(Number(msg.dmg) || 1)));
  const events = sea.monsters.hit(id, dmg, sailor.id);
  if (events.length) broadcast(sea, { t: 'monEv', list: events });
}
