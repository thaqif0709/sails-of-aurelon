# Sails of Aurelon: the story (sketch)

A working outline for the main story that follows the starter voyage. Nothing past the
starter voyage is built yet. Names, numbers and beats are all open to change.

## The world so far

- **Aurelon** was a city of sky-glass that hung over the land. When its light failed,
  it fell, and the sea rushed into the crater it left. That sea is the **Drowned
  Expanse**; the **Shallows** are its kinder edge, where Tidehaven stands.
- The game already shows this: sky-glass shards in the deepest wrecks, Aurelon
  trinkets "gold worked with stars", the fountain's bronze fish leaping for a fallen
  golden star, and the ruins on the **Shard of Aurelon**.
- **Captain Iselde Vane** sailed a century ago looking for the city's heart. Her ship
  vanished off the Shard. Her log is scattered through the wrecks.
- Her riddle, from the first page (found in the starter voyage): *"the Shard still
  sings beneath the water. Seven bells, seven keys, and the Expanse shall drain."*

## Act I: The Vane Log

Goal: collect the six missing pages of Vane's log, one per wreck. This walks the player
through the existing wrecks from shallow to deep, so it doubles as gear progression.

| Page | Where | What it teaches / unlocks |
| --- | --- | --- |
| 1 | The Gullwing (starter voyage) | The riddle. Wenna asks for the rest. |
| 2 | The Lantern Barge, Lantern Cay | Vane lit the shrine lantern to see the "singing" at night. Lantern Cay's shrine becomes usable. |
| 3 | The Merry Widow, Twin Sisters | First mention of the bells. Points at Knellbloom, which coils round this wreck. |
| 4 | The Sorrowmere, Shard of Aurelon | Vane's crew mutinies. Wreckback, the "galleon that walks", is her sister ship, the *Sorrowmere*'s keel brought to life. |
| 5 | The Saltglass Galleon, Saltglass Deep | Needs the best suit. A map of where the seven bells fell. |
| 6 | The Drowned Crown, Old Spire | Vane's last entry: she went down to the heart herself. |

Each page is a short scene with Wenna, who reads it aloud (the same dialogue box as the
starter voyage). Rewards: gold, one gear level, and a new chart marking.

## Act II: The Seven Bells

The bells rang Aurelon's light. When it fell, they sank, and the sea twisted what lay
near them. **Each great sea monster is a bell's guardian**, and slaying it gives up a
**bell-key**:

- **Knellbloom**, the Drowned Bell: it *is* a bell, overgrown. (Exists.)
- **Gallowmane**, the Wake-Weaver: swallowed a bell-key; that's why it hunts ships. (Exists.)
- **Vesperwick**, the Drowned Beacon: guards the bell that lit the city. (Exists.)
- **Wreckback**, the Galleon That Walks: Vane's sister ship, carrying the bell her crew stole. (Exists.)
- Three more to build, one each for Lantern Cay, the Old Spire and Driftwood Atoll.

Bell-keys are per player, so everyone in a crew who struck the monster gets one.
Each key rings a note at the Shard; collecting all seven is the gate to Act III.
Monsters still respawn for trophies; the key drops only the first time.

## Act III: The Heart of Aurelon

- Under the Shard of Aurelon, a sealed dome opens to seven keys. Inside: the city's
  heart, and Vane, still alive after a fashion, keeping it from waking.
- A group event: the heart wakes, and the crew holds it off while the bells ring.
- **The choice** (the riddle's "the Expanse shall drain"): restore the light and drain
  the sea, or let it sleep. Per player, it decides the ending scene and a lasting mark:
  a title, a sail emblem, and which version of the Shard you see.
  (The shared world doesn't change for everyone, since seas are shared.)

## Side threads (small, can come any time)

- **Wenna Cole**: why she collects pages. She is Vane's great-granddaughter.
- **Marrow**: was a diver on the last expedition to the Shard and won't go back.
- **Thrumwell & Daughters**: can build a better ship from salvaged Aurelon sky-glass,
  the long-term ship upgrade path.
- **The bard**: new tunes unlock as bells are found.

## How it plugs into what's built

- The quest system in `src/game/quests.ts` already handles chapters, objectives,
  events, checks, rewards and dialogue. Act I needs only new chapters and a "found the
  page" event when a wreck's chest is opened.
- The compass marker, the quest tracker and the sea chart already show the goal.
- New monsters follow the existing `src/shared/monsters.ts` pattern.

## Open questions

- Should Act I be done solo, or should pages be shared by a crew like monster loot?
- Does the Act III choice belong to each player, or to a crew together?
- Seven bells means three new monsters: is that the right amount of new content, or
  should there be fewer bells?
