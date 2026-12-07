/**
 * Tidehaven's shops. Each keeper buys some kinds of goods (specialists pay more than
 * Marrow, who takes anything), sells upgrades, or sells food that gives a buff for a
 * while. The shipwright mends hulls and sells ship upgrades.
 */
import { MONSTER_LOOT } from '../shared/monsters';

export type BuffId = 'regen' | 'air' | 'swift' | 'luck';

export interface BuffDef { name: string; short: string; blurb: string }

export const BUFFS: Record<BuffId, BuffDef> = {
  regen: { name: 'Well fed', short: 'Fed', blurb: 'Wounds close three times as fast.' },
  air: { name: 'Deep lungs', short: 'Lungs', blurb: '+40% air underwater.' },
  swift: { name: 'Quick fins', short: 'Quick', blurb: 'Swim 25% faster.' },
  luck: { name: 'Sea luck', short: 'Luck', blurb: 'Catches sell for 10% more.' },
};

export interface FoodDef { name: string; price: number; blurb: string; heal?: number; buffs: BuffId[]; minutes: number }

export const FOODS: Record<string, FoodDef> = {
  skewer: { name: 'Sunfin skewer', price: 18, blurb: 'Charred over driftwood, salted twice.', heal: 40, buffs: ['regen'], minutes: 10 },
  chowder: { name: 'Clam chowder', price: 30, blurb: 'Thick enough to stand a spoon in.', heal: 25, buffs: ['air'], minutes: 10 },
  bread: { name: 'Kelp bread', price: 8, blurb: 'Green, chewy and filling.', heal: 60, buffs: [], minutes: 0 },
  kelpbrew: { name: 'Kelp brew', price: 14, blurb: 'Bitter, fizzy and bright green.', buffs: ['swift'], minutes: 10 },
  gulltea: { name: 'Gull-feather tea', price: 10, blurb: 'Nobody knows why it is called that.', heal: 30, buffs: ['luck'], minutes: 10 },
  grog: { name: 'Mug of grog', price: 5, blurb: 'Sailors swear by it. And at it.', heal: 15, buffs: [], minutes: 0 },
  stew: { name: "Captain's stew", price: 55, blurb: 'Everything good in one pot.', heal: 100, buffs: ['regen', 'air', 'swift'], minutes: 12 },
};

export interface ShopDef {
  title: string;
  kicker: string;
  /** Items this keeper buys, and how much over the base price they pay. */
  buys?: { items: string[] | 'all'; rate: number };
  /** Upgrade ids sold here (see UPGRADES in save.ts). */
  upgrades?: string[];
  /** Food sold here. */
  foods?: string[];
  /** The shipwright: hull repair. */
  repair?: boolean;
}

const FISH = ['darter', 'silverscale', 'sunfin', 'crabShell', 'crabClaw'];
const CURIOS = ['pearl', 'fangTooth', 'fangFin', 'trinket', 'relicShard', ...MONSTER_LOOT.map((l) => l.id)];

/** Keyed by the piece id the shop's counter belongs to. */
export const SHOPS: Record<string, ShopDef> = {
  marrow: { title: "Marrow's Salvage & Sundries", kicker: '"Fish, shells, teeth, treasure. I buy it all."', buys: { items: 'all', rate: 1 }, upgrades: ['lungs', 'suit', 'harpoon', 'line', 'fins'] },
  'stall-fish': { title: 'The Fishmonger', kicker: '"Fresh off the reef? I pay a fair bit more than Marrow."', buys: { items: FISH, rate: 1.2 } },
  'stall-curio': { title: 'Curios of the Deep', kicker: '"Pearls, teeth, sky-glass. Show me what the sea gave you."', buys: { items: CURIOS, rate: 1.2 } },
  'stall-outfitter': { title: 'The Outfitter', kicker: '"Better lungs, deeper dives, sharper harpoons."', upgrades: ['lungs', 'suit', 'harpoon', 'line', 'fins'] },
  'stall-food': { title: 'Harbour Grill', kicker: '"Hot food, cold sea. Eat before you dive."', foods: ['skewer', 'chowder', 'bread'] },
  'stall-tea': { title: 'Tea & Kelp Brews', kicker: '"A cup for luck, a brew for speed."', foods: ['gulltea', 'kelpbrew'] },
  tavern: { title: 'The Tavern Bar', kicker: '"Sit, drink, swap stories. The board has work if you want it."', foods: ['grog', 'stew', 'bread'] },
  shipwright: { title: 'The Shipwright', kicker: '"Scraped her on a reef again? Let\'s have a look."', repair: true, upgrades: ['hull', 'rig'] },
};

/** Gold to mend one point of hull. */
export const REPAIR_PER_POINT = 1.5;
