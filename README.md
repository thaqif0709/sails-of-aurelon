# Sails of Aurelon

A low-poly, pixel-filtered open-sea pirate adventure for the browser. Sail a shared sea, land on islands, and meet other players who are in the same sea code.

This is the **first playable** build: sailing, swimming, landing on islands, a full day/night cycle, adaptive music, character and ship customization, and online multiplayer by sea code.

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

## Play

On the title card, pick a name, tweak your captain and ship, and enter a **sea code**. Friends who type the same code share your sea, its weather and its time of day. Leave the code empty to join the public sea.

| Key | Action |
| --- | --- |
| WASD | Walk or swim. At the helm: W/S raise and lower the sail, A/D steer |
| E | Take or leave the helm, board a ship from the water |
| Space | Jump. Jump past the rail to go overboard |
| Shift | Run |
| Mouse | Look (click the game to lock the pointer) |
| Wheel | Camera distance |
| F | First or third person |
| Right mouse | Spyglass |
| G | Wave |
| P | Photo mode (hides the HUD) |
| M | Mute |
| Tab | Help, settings (pixel size, volume), discovered islands |
| Hold T | Fast-forward time (for watching sunsets) |

With the sail furled, the ship rows slowly, which helps get off a beach.

### URL options (for testing)

- `?offline=1` skips the network and sails alone.
- `?t=0.73` sets the start time of day. 0.25 is sunrise, 0.5 is noon, 0.75 is sunset.
- `?res=360` sets the internal pixel height (270, 360 or 540).

### Testing multiplayer

Open two browser windows with the same sea code. The HUD shows "2 sailors in this sea". Swim to the other ship and press E to climb aboard.

## How it's built

- **Three.js and TypeScript, bundled by Vite.** The scene renders to a low-resolution target. One post pass adds glow, god rays, grading, Bayer dither and colour banding, and the browser upscales the image with nearest-neighbour.
- **Day cycle:** a 48-minute day driven by a keyframed colour table in `src/world/daycycle.ts`. Sunrise and sunset are slowed down on purpose.
- **Sea:** Gerstner waves, computed identically in GLSL and on the CPU (`src/world/waves.ts`), so ships float on the waves you see.
- **Audio:** everything is generated live with the Web Audio API (`src/audio/audio.ts`). There are no audio files.
- **Server:** `server/index.js` serves `dist/`, keeps a clock per sea, and relays player and ship states at 10 Hz.

## Known limits of this build

- The server only relays state and doesn't check it. Each client simulates its own ship.
- Only a ship's owner can steer it. Other players can ride on its deck.
- Diving, hunting, relics, upgrades and the myth islands' quests are not built yet. Those are the next phases in the design doc.
