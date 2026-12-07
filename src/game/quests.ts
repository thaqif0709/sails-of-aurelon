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

/*
 * Dialogue: short lines in plain words, one idea each. A line can show a key as [W] and
 * pick out a name or a goal as *this*; the dialogue box draws them as a key cap and in gold.
 */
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
            "Ah, you made it! I'm *Wenna Cole*. I run this harbour, and everyone who sails from it goes in my book.",
            "See that little sloop at the end of the pier? *She's yours.* Papers signed this morning.",
            "A ship needs work, though. My old friend *Marrow* buys anything the sea gives up. He's at *Dawnwatch*, east along the coast.",
            "Board her with [E], take the wheel with [E], raise the sail with [W] and steer with [A] and [D]. Follow the *gold diamond* on your compass.",
          ],
        },
      },
      { text: 'Board your ship', target: 'ship', check: 'aboard', how: 'Walk to her rail and press E' },
      { text: 'Sail to Dawnwatch', target: 'dawnwatch', check: 'atDawnwatch', how: 'E at the wheel · W raise sail · A/D steer' },
      {
        text: 'Find Marrow at the Dawnwatch dock', target: 'marrow', on: 'talk:marrow',
        how: 'Lower the sail with S, swim ashore and press E at his stall',
        say: {
          who: 'Marrow',
          lines: [
            "Wenna sent you? Ha. She always did collect strays.",
            "I'm *Marrow*. Fish, shells, teeth, treasure... if the sea gave it up, I'll buy it.",
            "First, show me you can catch something. Swim out to the *reef* and harpoon *three fish or crabs*. Aim, then click to throw.",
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
            "Not bad at all! Here's a little extra, for luck.",
            "But fish only pay pennies. The *real money* is down below.",
            "A ship called the *Gullwing* sank right off this beach. Dive with [C], watch your air, and bring me something that shines.",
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
            "You came back up! Most don't, the first time.",
            "Take my old *diving suit*. It lets you go deeper, where the better wrecks are.",
            "Oh, and this was stuck in the chest lid. A *page from a captain's log*, in old writing I can't read.",
            "Wenna loves this sort of thing. Take it back to her in *Tidehaven*.",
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
            "A page from a log? Let me see... Oh. Oh, my.",
            "This is *Captain Iselde Vane's* writing. She sailed off a hundred years ago and never came back.",
            "Listen: *\"The sunken city still sings. Seven bells, seven keys, and the sea shall drain.\"*",
            "Nobody has ever found the rest of her log. *Maybe you will.* Here's a purse for the road, captain.",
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
