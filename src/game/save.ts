import type { CharacterLook } from '../entities/character';
import type { ShipStyle } from '../entities/ship';

/** Everything you carry, own and have found. Kept in the browser, and on the server when signed in. */

import { MONSTER_LOOT } from '../shared/monsters';
import { normalizeQuest, type QuestState } from './quests';

export interface ItemDef { name: string; value: number; blurb: string }

export const ITEMS: Record<string, ItemDef> = {
  darter: { name: 'Reef darter', value: 4, blurb: 'A quick blue fish of the shallows.' },
  silverscale: { name: 'Silverscale', value: 7, blurb: 'Bright as a coin, and nearly as welcome.' },
  sunfin: { name: 'Sunfin', value: 14, blurb: 'Found where the light runs thin.' },
  crabShell: { name: 'Shellback shell', value: 6, blurb: 'Hard, red and good for buttons.' },
  crabClaw: { name: 'Shellback claw', value: 9, blurb: 'Still snaps, somehow.' },
  pearl: { name: 'Pearl', value: 25, blurb: 'Pried from a sleepy clam.' },
  fangTooth: { name: 'Fangfin tooth', value: 32, blurb: 'Serrated. Traders prize them.' },
  fangFin: { name: 'Fangfin fin', value: 45, blurb: 'Proof you met one and won.' },
  trinket: { name: 'Aurelon trinket', value: 60, blurb: 'Gold worked with stars, from the fallen city.' },
  relicShard: { name: 'Sky-glass shard', value: 140, blurb: 'It hums faintly. From the deepest wrecks.' },
  // Trophies from the great sea monsters.
  ...Object.fromEntries(MONSTER_LOOT.map((l) => [l.id, { name: l.name, value: l.value, blurb: l.blurb }])),
};

export interface UpgradeDef { name: string; blurb: string; levels: { price: number; value: number; label: string }[] }

export const UPGRADES: Record<string, UpgradeDef> = {
  lungs: {
    name: 'Air bladder', blurb: 'Hold your breath for longer.',
    levels: [{ price: 0, value: 30, label: '30 s of air' }, { price: 90, value: 50, label: '50 s of air' }, { price: 260, value: 80, label: '80 s of air' }],
  },
  suit: {
    name: 'Pressure suit', blurb: 'Dive deeper without being crushed.',
    levels: [{ price: 0, value: 12, label: 'Safe to 12 m' }, { price: 160, value: 32, label: 'Safe to 32 m' }, { price: 420, value: 52, label: 'Safe to 52 m' }],
  },
  harpoon: {
    name: 'Harpoon', blurb: 'A barbed head strikes harder.',
    levels: [{ price: 0, value: 1, label: 'Iron head' }, { price: 160, value: 2, label: 'Barbed head' }, { price: 420, value: 3, label: 'Sky-steel head' }],
  },
  line: {
    name: 'Harpoon line', blurb: 'Reach farther.',
    levels: [{ price: 0, value: 18, label: '18 m of line' }, { price: 110, value: 26, label: '26 m of line' }],
  },
  hull: {
    name: 'Hull planking', blurb: 'A tougher hull shrugs off reefs.',
    levels: [{ price: 0, value: 100, label: '100 hull' }, { price: 180, value: 150, label: '150 hull, oak' }, { price: 480, value: 220, label: '220 hull, copper-sheathed' }],
  },
  rig: {
    name: 'Rigging', blurb: 'Better sails and lines, more speed.',
    levels: [{ price: 0, value: 1, label: 'Hemp rigging' }, { price: 220, value: 1.12, label: '+12% speed' }, { price: 520, value: 1.25, label: '+25% speed' }],
  },
  fins: {
    name: 'Swim fins', blurb: 'Swim faster underwater.',
    levels: [{ price: 0, value: 1, label: 'Bare feet' }, { price: 120, value: 1.35, label: 'Kelp-leather fins' }],
  },
};

export interface SaveData {
  v: 1;
  name: string;
  sea: string;
  look: CharacterLook;
  ship: ShipStyle;
  gold: number;
  items: Record<string, number>;
  upgrades: Record<string, number>;
  discovered: string[];
  bestiary: Record<string, number>;
  looted: Record<string, number>;
  /** Food buffs: id to the time (ms since 1970) it wears off. */
  buffs: Record<string, number>;
  /** Hull damage taken, in points (0 = sound). */
  hullDamage: number;
  /** The starter voyage. */
  quest: QuestState;
  updated: number;
}

export function upgradeValue(save: SaveData, id: string): number {
  const def = UPGRADES[id];
  const lvl = Math.min(save.upgrades[id] ?? 0, def.levels.length - 1);
  return def.levels[lvl].value;
}

export function itemCount(save: SaveData): number {
  return Object.values(save.items).reduce((a, b) => a + b, 0);
}

export function satchelValue(save: SaveData): number {
  return Object.entries(save.items).reduce((a, [k, n]) => a + (ITEMS[k]?.value ?? 0) * n, 0);
}

const KEY = 'soa.save';

/** Load the browser's save, migrating the older separate profile and discovery keys. */
export function loadLocal(defaults: Pick<SaveData, 'name' | 'sea' | 'look' | 'ship'>): SaveData {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return normalize(JSON.parse(raw), defaults);
  } catch { /* fall through */ }
  const discovered = JSON.parse(localStorage.getItem('soa.discovered') || '[]');
  return normalize({ discovered }, defaults);
}

export function saveLocal(s: SaveData) {
  s.updated = Date.now();
  localStorage.setItem(KEY, JSON.stringify(s));
}

/** Fill gaps and drop anything malformed, so a bad save can never break the game. */
export function normalize(raw: Partial<SaveData> | null | undefined, defaults: Pick<SaveData, 'name' | 'sea' | 'look' | 'ship'>): SaveData {
  const r = raw && typeof raw === 'object' ? raw : {};
  const num = (v: unknown, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d);
  const dict = (v: unknown) => {
    const out: Record<string, number> = {};
    if (v && typeof v === 'object') for (const [k, n] of Object.entries(v)) if (typeof n === 'number' && isFinite(n) && n > 0) out[k] = Math.floor(n);
    return out;
  };
  const items = dict(r.items);
  for (const k of Object.keys(items)) if (!ITEMS[k]) delete items[k];
  const looted: Record<string, number> = {};
  if (r.looted && typeof r.looted === 'object') for (const [k, n] of Object.entries(r.looted)) if (typeof n === 'number') looted[k] = n;
  return {
    v: 1,
    name: typeof r.name === 'string' && r.name ? r.name.slice(0, 16) : defaults.name,
    sea: typeof r.sea === 'string' ? r.sea.slice(0, 8) : defaults.sea,
    look: r.look && typeof r.look === 'object' ? { ...defaults.look, ...r.look } : defaults.look,
    ship: r.ship && typeof r.ship === 'object' ? { ...defaults.ship, ...r.ship } : defaults.ship,
    gold: Math.max(0, Math.floor(num(r.gold))),
    items,
    upgrades: dict(r.upgrades),
    discovered: Array.isArray(r.discovered) ? r.discovered.filter((x): x is string => typeof x === 'string').slice(0, 64) : [],
    bestiary: dict(r.bestiary),
    looted,
    buffs: dict(r.buffs),
    hullDamage: Math.max(0, Math.floor(num(r.hullDamage))),
    quest: normalizeQuest(r.quest),
    updated: num(r.updated),
  };
}
