/**
 * Fixed places under the sea that both the game and the sea server need to know:
 * the sunken wrecks, and where the Fangfins keep their territory.
 */
import { ISLANDS, TRENCHES, terrainHeight, seabedHeight, type Island } from './terrain.ts';

export interface Spot { x: number; y: number; z: number }
export interface WreckDef { name: string; tier: number; style: number; heading: number; pos: Spot }

function find(isl: Island, ang: number, target: number, from = 0.8): Spot {
  for (let f = from; f < 3; f += 0.02) {
    const x = isl.x + Math.cos(ang) * isl.r * f, z = isl.z + Math.sin(ang) * isl.r * f;
    if (terrainHeight(x, z) <= target) return { x, y: terrainHeight(x, z), z };
  }
  const x = isl.x + Math.cos(ang) * isl.r * 3, z = isl.z + Math.sin(ang) * isl.r * 3;
  return { x, y: seabedHeight(x, z), z };
}

const byName = (n: string) => ISLANDS.find((i) => i.name === n)!;
const DEFS: [string, string, number, number, number][] = [
  ['The Gullwing', 'Dawnwatch', 0.15, -8.5, 1],
  ['The Lantern Barge', 'Lantern Cay', 2.2, -9, 1],
  ['The Merry Widow', 'Twin Sisters', 0.6, -22, 2],
  ['The Sorrowmere', 'Shard of Aurelon', 2.8, -22, 2],
  ['The Saltglass Galleon', 'Saltglass Isle', 3.6, -27, 3],
  ['The Drowned Crown', 'Old Spire', 1.4, -27, 3],
];

/** The six wrecks; the two oldest lie at the bottom of the trenches. */
export const WRECKS: WreckDef[] = DEFS.map(([name, isl, ang, target, tier], k) => {
  const trench = tier === 3 ? TRENCHES[k % TRENCHES.length] : null;
  const pos = trench ? { x: trench.x + 6, y: terrainHeight(trench.x + 6, trench.z), z: trench.z } : find(byName(isl), ang, target, 0.8);
  return { name, tier, style: k % 3, heading: ang + 1.2 + k, pos };
});

/** A Fangfin circles above each wreck, and one prowls the shelf between Dawnwatch and Palm Key. */
export const SHARK_HOMES: Spot[] = [...WRECKS.map((w) => ({ x: w.pos.x, y: w.pos.y + 5, z: w.pos.z })), { x: 140, y: -8, z: -300 }];
