/**
 * The starter voyage: four short chapters that teach the loop (sail, hunt, sell, dive,
 * shop) and end on the hook for the main story. Progress is one number in the save,
 * the index of the current objective, so it travels with the account.
 *
 * An objective is finished either by an event the game reports (talking to someone,
 * selling, eating...) or by a check the game runs every frame (being aboard, deep enough...).
 */

/** Places an objective can point at; the game turns them into positions. */
export type QuestTarget =
  | 'harbourmaster' | 'ship' | 'dawnwatch' | 'marrow' | 'reef' | 'gullwing'
  | 'tidehaven' | 'outfitter' | 'food' | 'shipwright' | 'board';

/** Things the game checks each frame for the objectives that ask for them. */
export type QuestCheck = 'aboard' | 'atDawnwatch' | 'dived' | 'inTidehaven';

export interface Objective {
  text: string;
  target: QuestTarget;
  /** Finished by this event (see QuestEvent) ... */
  on?: string;
  /** ... or by this check. */
  check?: QuestCheck;
  /** Events needed (default 1). */
  count?: number;
  /** A line under the objective telling you how. */
  how?: string;
  /** Who speaks, and what, when this objective is done. */
  say?: { who: string; lines: string[] };
  reward?: { gold?: number; upgrade?: string };
}

export interface Chapter { title: string; objectives: Objective[] }

export const HARBOURMASTER = 'Wenna Cole';

export const CHAPTERS: Chapter[] = [
  {
    title: 'A Berth in Tidehaven',
    objectives: [
      {
        text: `Speak to ${HARBOURMASTER}, the harbourmaster`, target: 'harbourmaster', on: 'talk:harbourmaster',
        how: 'Walk up to her on the pier and press E',
        say: {
          who: HARBOURMASTER,
          lines: [
            "There you are! Wenna Cole, harbourmaster. That sloop tied up at the end of my pier is yours now, papers signed and stamped.",
            "A ship's no use without a trade. Old Marrow keeps a salvage stall at Dawnwatch, east along the coast. He owes me a favour; tell him I sent you.",
            'Climb aboard, take the helm, raise the sail with W and steer with A and D. Keep the marker on your compass dead ahead and you can\'t miss him.',
          ],
        },
      },
      { text: 'Board your ship', target: 'ship', check: 'aboard', how: 'Walk to her rail and press E' },
      { text: 'Sail to Dawnwatch', target: 'dawnwatch', check: 'atDawnwatch', how: 'E at the wheel · W raise sail · A/D steer' },
      {
        text: 'Find Marrow at the Dawnwatch dock', target: 'marrow', on: 'talk:marrow',
        how: 'Drop anchor by the beach (S lowers the sail), swim ashore and press E at his stall',
        say: {
          who: 'Marrow',
          lines: [
            "Wenna's new captain, eh? She always did like strays.",
            "I buy what the sea gives up. Fish, shells, teeth, treasure, all of it. Let's see if you can land anything.",
            'Take that harpoon of yours down to the reef off this beach. Click to throw it. Bring me three fish or crabs and I\'ll pay.',
          ],
        },
      },
    ],
  },
  {
    title: 'First Catch',
    objectives: [
      { text: 'Harpoon fish or crabs', target: 'reef', on: 'catch', count: 3, how: 'Swim over the reef, aim and click to throw' },
      {
        text: 'Sell your catch to Marrow', target: 'marrow', on: 'sell:marrow', how: 'Press E at his stall and sell',
        reward: { gold: 30 },
        say: {
          who: 'Marrow',
          lines: [
            "Not bad for a first go. Here's a little extra for your trouble.",
            "But fish is pennies. The real money lies under the water. The Gullwing went down just off this beach, years back, and her hold's never quite empty.",
            'Dive with C, mind your air, and bring me something shiny. A pearl from a clam will do, if the wreck scares you.',
          ],
        },
      },
    ],
  },
  {
    title: 'Down Among the Wrecks',
    objectives: [
      { text: 'Dive below 5 m', target: 'gullwing', check: 'dived', how: 'C or Ctrl to dive · Space to rise' },
      { text: 'Open the Gullwing\'s chest or pry a pearl', target: 'gullwing', on: 'treasure', how: 'Swim up to a chest or clam and press E' },
      {
        text: 'Show Marrow what you found', target: 'marrow', on: 'talk:marrow',
        reward: { upgrade: 'suit' },
        say: {
          who: 'Marrow',
          lines: [
            "Ha! You came back up, which is more than some.",
            "Here, take my old pressure suit. It'll keep you whole down to thirty-odd metres, where the better wrecks are.",
            "And this was wedged in the chest lid... a page from a captain's log, in old Aurelon script. Can't read it myself. Wenna collects this sort of thing. Take it back to Tidehaven.",
          ],
        },
      },
    ],
  },
  {
    title: 'Tidehaven',
    objectives: [
      { text: 'Sail back to Tidehaven', target: 'tidehaven', check: 'inTidehaven' },
      { text: 'Visit the Outfitter in the market', target: 'outfitter', on: 'shop:stall-outfitter', how: 'Better gear for deeper dives' },
      { text: 'Eat something hot', target: 'food', on: 'eat', how: 'The grill, the tea cart or the tavern bar. Food heals and lasts 10 minutes' },
      { text: 'See the Shipwright about your hull', target: 'shipwright', on: 'shop:shipwright', how: 'Repairs, tougher planking, better rigging' },
      { text: 'Read the notice board in the tavern', target: 'board', on: 'board' },
      {
        text: `Bring the logbook page to ${HARBOURMASTER}`, target: 'harbourmaster', on: 'talk:harbourmaster',
        reward: { gold: 100 },
        say: {
          who: HARBOURMASTER,
          lines: [
            'Marrow sent you with this? Let me see... oh. Oh, my.',
            '"...the Shard still sings beneath the water. Seven bells, seven keys, and the Expanse shall drain." That\'s the hand of Captain Iselde Vane. Her ship vanished off the Shard of Aurelon a hundred years ago.',
            "Nobody's ever found the rest of her log. But you've got a ship, a suit and a harpoon now. Here's a purse for the road, captain. Keep your eyes open out there.",
          ],
        },
      },
    ],
  },
];

export const ALL: { chapter: number; obj: Objective }[] = CHAPTERS.flatMap((c, chapter) => c.objectives.map((obj) => ({ chapter, obj })));
export const TOTAL = ALL.length;

/** Saved progress: the index of the current objective, how many events toward it, and whether it was skipped. */
export interface QuestState { step: number; n: number; skipped?: boolean }

export function normalizeQuest(raw: unknown): QuestState {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<QuestState>;
  const step = typeof r.step === 'number' && isFinite(r.step) ? Math.max(0, Math.min(TOTAL, Math.floor(r.step))) : 0;
  const n = typeof r.n === 'number' && isFinite(r.n) ? Math.max(0, Math.floor(r.n)) : 0;
  return r.skipped ? { step, n, skipped: true } : { step, n };
}

export function current(q: QuestState): { chapter: number; obj: Objective } | null {
  return q.skipped || q.step >= TOTAL ? null : ALL[q.step];
}
