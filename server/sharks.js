// The Fangfins of each sea, run here so every sailor fights the same shark.
// The brains are shared with the game (src/shared/sharks.ts, run directly by Node).

import { SharkPack } from '../src/shared/sharks.ts';

const STEP = 0.05; // simulate at 20 Hz: a lunge moves less than a bite's reach per step
const HIT_REACH = 34; // the longest harpoon line, plus slack for movement and latency
const HIT_GAP_MS = 450; // the harpoon has to reel in before it can strike again

/** Where a sailor is, from the state they last sent, or null. */
function sailorPos(s) {
  const st = s.state;
  if (!st || !st.p) return null;
  const p = st.p;
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) return null;
  // On a ship the position is ship-local; the ship's own position is close enough.
  if (p.s && st.ship && Number.isFinite(st.ship.x) && Number.isFinite(st.ship.z)) return { x: st.ship.x, y: 1, z: st.ship.z, onShip: true, inWater: false };
  return { x: p.x, y: p.y, z: p.z, onShip: false, inWater: p.m === 'swim' || p.m === 'dive' };
}

function prey(sea) {
  const out = [];
  for (const s of sea.sailors.values()) {
    const p = sailorPos(s);
    if (p) out.push({ id: s.id, x: p.x, y: p.y, z: p.z, inWater: p.inWater });
  }
  return out;
}

/** Advance a sea's sharks by `dt` seconds and send what changed. */
export function tickSharks(sea, dt, broadcast) {
  sea.sharks ??= new SharkPack();
  const list = prey(sea);
  if (!list.length) return;
  const events = [];
  for (let t = 0; t < dt - 1e-6; t += STEP) events.push(...sea.sharks.step(Math.min(STEP, dt - t), list));
  const snaps = sea.sharks.awake(list);
  if (snaps.length) broadcast(sea, { t: 'sharks', list: snaps });
  if (events.length) broadcast(sea, { t: 'sharkEv', list: events });
}

/** A sailor's harpoon struck a shark. Checked, then applied for everyone. */
export function hitShark(sea, sailor, msg, broadcast) {
  if (!sea.sharks) return;
  const id = Number(msg.id);
  const shark = sea.sharks.sharks[id];
  if (!Number.isInteger(id) || !shark || !shark.alive) return;
  const now = Date.now();
  if (now - (sailor.lastHit || 0) < HIT_GAP_MS) return;
  const at = sailorPos(sailor);
  if (!at || Math.hypot(at.x - shark.x, at.y - shark.y, at.z - shark.z) > HIT_REACH + (at.onShip ? 12 : 0)) return;
  sailor.lastHit = now;
  // The best harpoon head does 3.
  const dmg = Math.max(1, Math.min(3, Math.floor(Number(msg.dmg) || 1)));
  const events = sea.sharks.hit(id, dmg, sailor.id, at);
  if (events.length) broadcast(sea, { t: 'sharkEv', list: events });
}
