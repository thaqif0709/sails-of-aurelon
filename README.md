# Sails of Aurelon

A low-poly, pixel-filtered open-sea pirate adventure for the browser. Sail a shared sea, land on islands, and meet other players who are in the same sea code.

Sail, swim and walk the islands; dive to reefs and sunken wrecks; hunt fish, crabs and the Fangfin shark with a harpoon; sell your catch to Marrow in Dawnwatch and buy better gear. Sign in to keep your progress on the server. A full day/night cycle, adaptive music, character and ship customization, and online multiplayer by sea code.

## Run it locally

Needs Node 20 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:5173. The dev script starts the sea server on port 8080 and Vite with hot reload, and Vite proxies `/ws` to the server.

To run it the way it runs in production:

```bash
npm run build
npm start
```

Then open http://localhost:8080. One Node process serves the game and the WebSocket at `/ws` on the same port.

## Deploy

Any host that runs a long-lived Node process with WebSockets works (Render, Railway, Fly.io, a VPS). Static-only hosts such as Netlify or GitHub Pages can't run the sea server. Players there sail alone.

**Render:** New → Blueprint, pick this repo, and it reads `render.yaml`. Or create a Web Service by hand:

- Build command: `npm install && npm run build`
- Start command: `npm start`
- Health check path: `/health`

The server reads `PORT` from the environment. On the free plan the service sleeps when idle, so the first visit can take up to a minute to wake it.

### Accounts and saved progress

Accounts and saves are kept in one of two places:

- **Postgres**, when `DATABASE_URL` is set. Any Postgres works (Render Postgres, Neon, Supabase). The tables are created on first start.
- **A JSON file**, otherwise, at `DATA_DIR/accounts.json` (default `./data`).

**On Render's free plan the disk is wiped on every deploy and restart, so use Postgres there,** or accounts vanish. Create a database (Render: New → Postgres, or a free Neon project), copy its connection string, and add it to the web service as the `DATABASE_URL` environment variable. The file store is fine on a VPS or a host with a persistent disk.

| Variable | Default | Meaning |
| --- | --- | --- |
| `DATABASE_URL` | unset | Postgres connection string. When set, it is used instead of the file. With Neon, use the pooled one. |
| `DATABASE_URL_UNPOOLED` | unset | Optional direct (non-pooled) connection, used only to create the tables at start-up. |
| `DATA_DIR` | `./data` | Folder for the file store. |
| `TRUST_PROXY` | `1` | How many proxies sit in front of the server, used to find the real client address for the login rate limit. Use `0` if the server faces the internet directly. |

**Neon:** this repo is linked to a Neon project (`neon.ts`). With the Neon CLI, `neon env pull` writes both connection strings to `.env.local`, which `npm start` and `npm run dev` load automatically. `.env.local` is git-ignored, so never commit it. On Render, set the same `DATABASE_URL` in the service's Environment settings.

If the database can't be reached, the game keeps running, account requests answer 503, and players' progress stays in their browser until it's back.

An account is required to set sail, so progress is never lost; `?offline=1` skips this for testing. Progress belongs to the account: logging out clears it from the browser, and a new account never inherits another account's voyage.

Passwords are hashed with scrypt, and only hashes of session tokens are stored. Logins are limited to 20 tries per 10 minutes per address. Without an account, progress is still kept in the browser.

## Play

On the title card, pick a name, tweak your captain (skin, hair colour and style: short, long, ponytail, braids, bun, curls or cropped; beard; hat; and an outfit: frock coat, waistcoat, shirt, striped shirt, long coat, dress, apron or cloak, in a main and an accent colour from 19) on the *Your sailor* tab, and paint your ship (hull, sails, trim and flag, 12 colours each) on the *Your ship* tab. While customizing, drag to turn the view, right-drag (or shift-drag) to move it and use the wheel to zoom. Then enter a **sea code**. Friends who type the same code share your sea, its weather and its time of day. Leave the code empty to join the public sea; when it holds 40 sailors, newcomers go to Public sea 2, 3, and so on.

Ships wait in Tidehaven in the first free berth along the two piers, then at anchor beyond them, so a busy harbour fills up instead of stacking ships on one spot. Hulls bump and push apart.

| Key | Action |
| --- | --- |
| WASD | Walk or swim. At the helm: W/S raise and lower the sail, A/D steer |
| E | Take or leave the helm, board a ship, open a chest, pry a clam, trade at a stall or counter, read a notice board, talk |
| Space | Jump. Jump past the rail to go overboard |
| Shift | Run, swim faster |
| C or Ctrl | Dive from the surface, swim down underwater |
| Left click | Throw the harpoon (when the pointer is locked). At a gun: fire |
| E (behind a ship's gun) | Man the gun: it follows your aim. Click to fire; three seconds to load again. E or Space to step away |
| Hold E (on a sprung plank) | Mend it |
| Mouse | Look (click the game to lock the pointer) |
| Wheel | Camera distance |
| Shift (tap, in the water) | Dash: a quick burst the way you are swimming. Blows that land mid-dash miss you. 1.6 s to recover; costs a little air when diving |
| F | First or third person. Scrolling all the way in also switches to first person; scrolling out leaves it |
| Right mouse | Spyglass |
| G | Wave |
| P | Photo mode (hides the HUD) |
| M | Sea chart (map) |
| N | Mute |
| Enter | Chat. Tab switches between Global (everyone online) and Friends; Enter sends, Esc closes |
| Esc or Tab | Controls, settings (pixel size, graphics, volume), friends, discovered islands, bestiary, satchel, log out |

**Friends.** Signed-in sailors can add each other by account name in the ship's log (Esc). Requests can be accepted, declined or cancelled; the list shows who is online and in which sea. Friends chat reaches your friends in any sea.

With the sail furled, the ship rows slowly, which helps get off a beach.

### The starter voyage

A new captain starts on Tidehaven's east pier, beside **Wenna Cole**, the harbourmaster, with their sloop tied up alongside. Four short chapters teach the game:

1. **A Berth in Tidehaven:** talk to Wenna, board your ship and sail to Dawnwatch to meet Marrow.
2. **First Catch:** harpoon three fish or crabs and sell them to Marrow.
3. **Down Among the Wrecks:** dive, then open the Gullwing's chest or pry a pearl. Marrow gives you his old pressure suit, and a page from a lost captain's log.
4. **Tidehaven:** back in town, visit the outfitter, eat, see the shipwright, read the notice board, and bring the page to Wenna. The page opens the main story (sketched in [docs/STORY.md](docs/STORY.md), not built yet).

The current goal shows at the left of the screen, as a gold diamond on the compass, as a marker over the place itself, and on the sea chart. Progress is saved to your account. Esc · *Skip it* turns the guide off (and *Take it up again* turns it back on).

### The sea chart

Press **M** for the chart: the Shallows drawn from the real terrain, with islands you haven't found yet hidden under fog. It shows you, your ship, the voyage goal, other sailors, Marrow's stall, the harbourmaster, and wrecks you've already looted. Wheel to zoom, drag to pan, M or Esc to close.

On foot the camera looks over your right shoulder, so the crosshair sits beside your sailor rather than on them. On the title card, your captain stands under a soft spotlight while you dress them, so colours read true even at night.

**Graphics:** *Pretty* draws sun shadows; *Fast* turns them off for slower laptops; *Auto* (the default) starts pretty and switches to fast if the game stays under 40 fps for five seconds. Parts of the world you can't see are skipped: the reefs and fish under the opaque sea while you're above it, and island grass, flowers and pebbles past the distance where they fade out.

### Tidehaven, the hub town

Every voyage starts in Tidehaven's harbour, west of Dawnwatch. It is the meeting place: one island with everything in it.

- **Safe harbour:** the whole harbour is a safe zone (a green badge shows while you're in it). Nothing can hurt you there, and sharks turn away at its edge. There is no fighting between players anywhere yet.
- **Market square:** around the fountain, the fishmonger buys fish and crab and the curio dealer buys pearls, teeth, trinkets and sky-glass, each paying 20% more than Marrow. The outfitter sells diving and harpoon gear.
- **Food:** the Harbour Grill, the tea cart and the tavern bar sell food that heals and gives a buff for 10 minutes: faster healing, more air, faster swimming, or sea luck (catches sell for 10% more). Active buffs show under the safe-harbour badge.
- **The Gilded Gull:** the tavern on the west of the square, with a bar, a hearth, a stage, a gallery upstairs and a notice board of rumours.
- **Thrumwell & Daughters, Shipwrights:** the yard on the east shore. Hitting reefs or rocks at speed damages the hull, and a badly holed ship sails slow. The shipwright mends it and sells tougher planking and better rigging.
- **Townsfolk:** people stroll between the square, the lanes and the quay, stop at the stalls, chat in pairs, gather round the fountain and sit on benches (going through garden gates to reach them). They are solid: you can't walk through them or shove them aside. Dockhands carry crates from the piers to the warehouses, a fisher sits at the end of the west pier, and gulls on the bollards fly off if you get close. The town is busy in the morning, quiet at night.
- **Keepers:** every keeper has a name and says something as you walk up. The barkeep passes on rumours about the nearest sea monster that is still alive.
- **After dark:** the lamplighter walks round town at dusk and each lamp lights as he reaches it, sailors fill the tavern tables at night, and the bard plays a jig made up on the spot. Everyone in the tavern hears the same tune at the same moment.
- **Rushes:** now and then the town suddenly fills up: the market bell rings, a merchant fleet ties up, or the fishing boats come in. Sailors stream off the piers and the square packs out for a few minutes. There is a market rush every morning, and others at random times.
- **Same town for everyone:** nobody in town is sent over the network. Where each person is, the rushes and the bard's tune are all worked out from the sea's shared clock, so every player in a sea sees the same crowd. Only the gulls, which take fright at you, are your own.

### Diving, hunting and trading

- **Diving:** press C in the water to dive. Underwater, W A S D swim level at your depth, Space rises and C or Ctrl sinks. Watch the air bar, and the depth gauge: below your suit's safe depth the pressure hurts. If you black out, you wake on your ship having dropped part of your satchel.
- **Where to dive:** reefs ring the islands. Six wrecks lie on the seabed, from shallow ones near Dawnwatch to two galleons at the bottom of the Saltglass Deep and the Spire Deep. Their chests hold gold, trinkets and sky-glass, and refill after a while. Clams give pearls.
- **Hunting:** fish school around the reefs, Shellback crabs scuttle on beaches, and Fangfin sharks patrol deeper water. A Fangfin shudders and its eyes glow red just before it lunges, so that is your moment to get clear or strike. It takes several hits, and it fights harder when wounded.
- **Marrow's stall** stands in Dawnwatch village, by the dock. He buys anything (for less than Tidehaven's specialists) and sells the same gear as the outfitter.

### Sea monsters

Five great monsters haunt the sea. Each is meant for a crew of three or four, and the whole sea fights the same one: the sea server runs them like the sharks.

| Monster | Where | How it fights |
| --- | --- | --- |
| **Knellbloom**, the Drowned Bell | Mid-water beside the Merry Widow wreck, about 14 m down | The Toll: a stinging ring out to 15 m (dive below the rim to dodge), then its heart is bared. Reaping Chimes: a spinning sweep at bell height; right under the bell is safe. |
| **Gallowmane**, the Wake-Weaver | The open channel between Dawnwatch, Palm Key and Lantern Cay, at the surface | A ship fight: bring guns. Bellows Strike bites a swimmer; Wake Noose coils the hull and crushes it, then it wallows off the beam for 3.5 s, right under the guns; Fluke Scythe sweeps the deck and stoves in a plank. Round shot that hits it while it winds up breaks the attack off. |
| **Vesperwick**, the Drowned Beacon | The floor of the Saltglass Deep, 45 m down (you need the best pressure suit) | Tidal Gulp lunges 12 m at its prey; Stern Lash punishes anyone behind it; Snuff and Flare blinds everyone nearby. |
| **Wreckback**, the Galleon That Walks | The sand beside the Sorrowmere wreck, about 25 m down | Keel Hammer smashes where you stood (then its claw is stuck); Silt Broadside hits everyone close; Splinter Charge runs a straight lane. |
| **Hushveil**, the Ink Abbot | Mid-water in the deep east of Lantern Cay; it follows divers up and down | Ink Shroud: a stinging, blinding cloud 12 m across for three seconds (swim straight out), then it hangs spent for 2.5 s. Votive Grasp: two long arms snap shut where you were. Hood Bolt: it jets straight through where you were. |

Where an attack will land is drawn in the water as it winds up: a red cage round the monster, a cage where it is aimed, or a lane it will come down. While you are inside one the screen's edge glows and tells you to get clear. A red arrow at the edge of the screen points at a hunting monster you can't see. Every attack has a warning: the monster's name and the attack's name flash on screen, and the monster winds up for about a second. Get clear then. After some attacks the monster is **exposed** (its health bar turns gold) and strikes do double damage. Everyone who struck a monster gets its three trophies when it dies; the curio dealer in Tidehaven buys them. A slain monster returns after five minutes.

**Ships' guns.** Every ship carries six guns, three a side. Step up behind one and press E to man it: the barrel follows your aim as far as its port allows, a click fires, and it takes three seconds to load again. Round shot does 6 damage (the best harpoon does 3) and reaches far further, but only hits what is at the surface. A hit while a monster is winding up **staggers** it: the attack is broken off and it reels, exposed, for two seconds. The sail keeps drawing while you work a gun, so a lone captain can set a course and run to the guns; a crew can steer, shoot and mend at once. Other crews see and hear your shots.

**Sprung planks.** A monster's blow on the hull can spring a plank in the deck (up to four at once). Water spouts from it and the hull loses a point every four seconds for each one, until someone kneels on it and holds E. Crewmates can mend planks aboard your ship. A shipwright's repair closes them all.

### URL options (for testing)

- `?offline=1` skips the network and the account, and sails alone.
- `?t=0.73` sets the start time of day. 0.25 is sunrise, 0.5 is noon, 0.75 is sunset.
- `?res=360` sets the internal pixel height (270, 360 or 540).

### Testing multiplayer

Open two browser windows with the same sea code. The HUD shows "2 sailors in this sea". Swim to the other ship and press E to climb aboard.

## How it's built

- **Three.js and TypeScript, bundled by Vite.** The scene renders to a low-resolution target. One post pass adds glow, god rays, grading, Bayer dither and colour banding, and the browser upscales the image with nearest-neighbour.
- **Day cycle:** a 48-minute day driven by a keyframed colour table in `src/world/daycycle.ts`. Sunrise and sunset are slowed down on purpose.
- **Sea:** Gerstner waves, computed identically in GLSL and on the CPU (`src/world/waves.ts`), so ships float on the waves you see.
- **Audio:** everything is generated live with the Web Audio API (`src/audio/audio.ts`). There are no audio files.
- **Server:** `server/index.js` serves `dist/`, keeps a clock per sea, and relays player and ship states at 10 Hz. `server/accounts.js` handles accounts and saves under `/api`, and `server/store.js` stores them.
- **Shared sharks:** the Fangfins' brains (`src/shared/sharks.ts`) run on the sea server, so everyone in a sea sees and fights the same shark. Harpoon hits go to the server, which checks them (in reach, not too fast, damage capped) and applies them for everyone. Everyone who struck a shark gets its tooth and fin. Offline, the game runs the same brains itself. The server runs these TypeScript files directly with Node's built-in type stripping (Node 22.18 or newer), and they share the terrain (`src/shared/terrain.ts`) and wreck sites (`src/shared/sites.ts`) with the game.
- **Tidehaven** (`src/world/hub/`): each building is a piece in `pieces/*.ts` built in its own local space, with its colliders, floors and named spots (where keepers stand, where you press E). `town.ts` lays them out, registers their colliders and places the keepers; `folk.ts` runs the crowd (a walk graph over the paved ways, checked against the colliders, and plans worked out from the sea clock); `tune.ts` makes the bard's jigs from the clock; `src/game/shops.ts` says what each counter buys and sells. Run `npm run dev` and open `/hub.html` to look at the pieces on their own.
- **Sea monsters:** the brains are in `src/shared/monsters.ts` (run by `server/monsters.js` online and by the game offline), the models in `src/entities/monsters/`, and `src/entities/monsters.ts` draws and smooths them. Run `npm run dev` and open `/monsters.html` to look at the models on their own.
- **Ground and collisions:** walking height comes from the same height grid as the island meshes, so feet meet the visible ground. Huts, trees, rocks, ruins and the stall are solid, and the dock and altars are platforms you can stand on (`src/world/collide.ts`).

## Known limits of this build

- The server only relays state and doesn't check it. Each client simulates its own ship.
- Only a ship's owner can steer it. Other players can ride on its deck.
- Fish, crabs, chests and clams are simulated on each client, so every player has their own (personal loot).
- The server trusts the save a signed-in client sends.
- The myth islands' quests are not built yet.
