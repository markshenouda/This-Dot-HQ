# Clocked In

**A co-op 3D office life sim set in a Scranton paper company.**

![Clocked In — the office](docs/screenshots/office.jpg)

Clock in with up to 11 coworkers, take the long way to the copier, clear the
jam, grab a coffee, and try to look busy until five. A cozy low-poly 2005 office
with a third-person chase camera, real-time multiplayer, proximity chat
bubbles, office chores, and a very serious Dundie ceremony at the end of the
day.

> A private, unmonetized fan project. Not affiliated with NBCUniversal.
> The Office is NBCUniversal IP; please don't sell it.

---

## What's in the vertical slice

- **A three-floor 3D office** — sales and reception on Floor 1, records,
  shipping, and training on Floor 2, and Michael's office, the conference room,
  and a staff lounge on Floor 3. Every wall, desk, plant, and mug is
  procedural low-poly geometry with generated carpet, wood, wall, and sky
  textures. Soft shadows, warm afternoon light, dust motes, and a cutaway south
  wall keep the stage readable.
- **A third-person chase camera** — follow the player with drag-to-orbit and
  scroll/pinch zoom. The camera eases from a cinematic lobby flythrough into
  the follow rig when you clock in, then pulls in when the office shell would
  otherwise block the view.
- **Up to 12 coworkers per room** — public matchmaking or a private office with
  an invite link/code. Live movement interpolation, nameplates, presence,
  reconnect support, and automatic away states.
- **Four custom roles and four cast-inspired NPCs** — The Boss, Assistant,
  Reception, Sales; Michael, Dwight, Pam, and Jim are in their usual spots with
  ambient lines and turn-to-face behavior.
- **One complete workday loop** — a 9:00 → 5:00 clock, shared copier quota,
  energy, coffee, the water cooler, the copier mini-game, a payday receipt, an
  Employee of the Month/Dundie callout, and an automatic next morning.
- **Social tools** — office chat with in-world timestamps, speech bubbles above
  players and NPCs, eight emotes, an employee directory with energy and
  commission, and an invite modal with copy-to-clipboard.
- **Mobile play** — landscape layout, virtual joystick, one-tap action button,
  emote wheel, and a rotate prompt in portrait.
- **One deployable Node process** — Colyseus WebSocket server plus the built
  Vite client on the same origin. No database required for the slice.

### Screens

| The lobby | The office |
| --- | --- |
| ![Lobby](docs/screenshots/lobby.jpg) | ![Two coworkers](docs/screenshots/office.jpg) |
| **Payday** | **Private office invite** |
| ![Payday receipt](docs/screenshots/payday.jpg) | ![Invite modal](docs/screenshots/invite.jpg) |
| **Copier cleared** | **Employee directory** |
| ![Copier cleared](docs/screenshots/copier.jpg) | ![Employee directory](docs/screenshots/roster.jpg) |
| **Mobile lobby** | **Mobile office** |
| ![Mobile lobby](docs/screenshots/mobile-lobby.jpg) | ![Mobile office](docs/screenshots/mobile.jpg) |

---

## Run it

Requirements: **Node 22+** and npm. Python 3.9+ / Pillow is only needed if you
want to rebuild the generated art.

```bash
npm install
npm run dev
```

Open **http://localhost:5173**. The Colyseus server runs on
**http://localhost:2567** and the Vite client talks to it directly in
development.

Open a second browser window, clock in with another name, and you should see
each other in the same public office. Use **Start a private office** to get an
invite link.

### Production

```bash
npm run build
npm start
```

Open **http://localhost:2567**. The Node process serves the static client and
the WebSocket transport from one origin.

### Environment

Copy `.env.example` to `.env` if you want to override defaults. The root `.env`
is read by both the server (`@colyseus/tools`) and Vite (`envDir`).

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `2567` | Node/Colyseus port |
| `CORS_ORIGIN` | `*` | Matchmaking CORS origin |
| `VITE_SERVER_URL` | same origin | Only needed when hosting the client separately; read at build time |

---

## Controls

| Action | Desktop | Mobile |
| --- | --- | --- |
| Walk | `WASD` / arrow keys | Virtual joystick |
| Orbit camera | Drag the scene | Drag the scene |
| Zoom camera | Mouse wheel | Pinch |
| Interact | `E`, or click the prompt | Gold action button |
| Chat | `Enter` to focus, `Enter` to send | Chat icon → input |
| Emotes | `Q` | Emote button |
| Close panels | `Esc` | Close buttons |

There is no click-to-move. The local player is predicted immediately; remote
players are interpolated. Movement is camera-relative, so "up" always walks
away from the camera.

Use the elevator on the east wall near reception to choose a floor. The employee directory
shows which floor each coworker is on. Office chat reaches the whole building,
and speech bubbles appear on the sender's floor.

---

## How a day works

- The workday is **8 real minutes** from 9:00 AM to 5:00 PM. Change
  `DAY_LENGTH_MS` in `shared/constants.ts` to tune it.
- The **copier jam** task takes 6.5 seconds and three timing-bar hits. It costs
  14 energy and pays **$120**. The task marker (`!`) floats over the copier on
  the far east wall. Only one person can work on it at a time; it returns after
  a 14-second cooldown.
- **Coffee** restores 32 energy (less if you're nearly full) with a 10-second
  cooldown. The cart is beside the east cubicles.
- **The water cooler** gives a gossip line. **Reception/Pam**, **Michael's
  office**, the **conference room**, and each NPC are interactable for flavor.
- The room shares a **daily quota of 6 jobs**. Hitting it celebrates; the day
  still ends at five.
- **Operations** offers three side jobs. Players can pull client files, restock
  paper, and pack an order once per workday for extra commission. The copier
  drives the shared quota.
- At 5:00 PM the server freezes the clock, shows the **payday receipt**, and
  puts the room in a short payday pause. The top earner gets the Dundie. A new
  day starts automatically after ~19 seconds, resetting energy, commissions,
  and the quota.

Everything that matters (clock, tasks, payouts, energy, claim state) is
server-authoritative.

---

## Multiplayer

- One public pool: `joinOrCreate("office")`. If a public office reaches 12
  players, the next join creates another public office automatically.
- Private rooms are defined as `office-private` and joined by room ID. The lobby
  creates one, updates the URL to `?room=<id>`, and the invite modal exposes the
  same link and code.
- Movement is client-sent at ~20 Hz but **server-validated** against the same
  walkable solids and speed clamp used by the client. Invalid moves get a
  correction.
- Chat is rate-limited and length-capped; emotes are rate-limited. Everything
  is broadcast to the room.
- **Reconnect:** the Colyseus SDK auto-reconnects. The server holds a dropped
  seat for 20 seconds, marks the player as away, and shows a "Connection
  dropped" toast. The room auto-disposes when empty.

---

## Architecture

```
shared/       constants, network protocol types, 3D floor plan + collision
server/       Colyseus 0.18 room + schema, clock, tasks, movement validation
client/       Three.js 0.187 scene, React 19 HUD, Zustand bridge
  src/game/three/  office builder, characters, textures, chase camera, effects
  src/ui/          lobby, HUD, chat, task mini-game, payday, roster, invites
  public/          generated portraits + material textures (WebP)
art/          generated source art + prompts + pipeline notes
scripts/      art rebuild scripts
tests/        Vitest unit tests + Playwright smoke test
```

`shared/world.ts` is the single source of truth for the office: floor
materials, wall runs with door gaps and windows, every prop's footprint,
interaction stations, NPC anchors, spawn points, and the collision rectangles
the server validates against. Coordinates are in meters, and the network's
`y` axis is the 3D `z` depth axis.

The ground floor is built at mount and persists behind both screens. The same
renderer builds upper floors on the first visit and shows the player's current
floor. The server confirms elevator travel and applies that floor's collision
and station rules.
`buildOffice` turns the shared floor plan into low-poly meshes; `Avatar3D`
builds characters from boxes with walk bob, idle sway, emotes, chat bubbles,
and nameplates. The React HUD is separated from Three.js by a small typed event
bus + Zustand store: Three.js owns movement, interpolation, camera, bubbles,
emotes, NPC facing, dust, confetti, and the task marker; React owns menus, chat,
the task card, the roster, invites, and the payday receipt. The HUD is refreshed
at ~5 Hz, not every frame.

**Stack:** Three.js 0.187 · Colyseus 0.18 · React 19 · Vite 8 · TypeScript ·
Zustand 5 · Vitest · Playwright · @fontsource (Inter, Special Elite).

---

## Art pipeline

All environment geometry and characters are **procedural low-poly meshes** —
there are no external 3D models. The four role portraits and the four surface
textures were generated and processed locally. Full prompts and
directions are in **[art/prompts.md](art/prompts.md)**.

```bash
python3 scripts/build_3d_assets.py   # portraits, tiling textures, sky plate
```

Portraits become 512×512 WebP busts for the employee-ID UI. Material swatches
become mirrored, seamless 512 px WebP tiles. The sky becomes a 2:1 window
plate. The rest — walls, desks, cubicles, the reception sign, the clock, the
Dundie, plants, chairs, and the copier — is built in code, so signage and
layout stay editable.

The cast NPCs are **lookalike archetypes**, not actor likenesses; signage is
rendered in code.

---

## Tests

```bash
npm run typecheck
npm test          # Vitest: floor collision, stations, doors, clock, money
npm run test:e2e  # Playwright: clock in, chat, avatars, elevator and multiplayer
```

The Playwright test starts (or reuses) `npm run dev` on port 5173. Install the
browser once with `npx playwright install chromium`. If you only have a full
Chromium/Chrome binary and no headless shell, set
`PLAYWRIGHT_CHROMIUM_EXECUTABLE=/path/to/chrome` when running the e2e test.

QA performed manually with two simultaneous browser contexts: shared room code,
remote interpolation, chat bubbles, emotes, camera orbit/zoom, the roster, a
completed copier job, coffee energy restore, reception/NPC interactions, the
1600×900 desktop layout, a 844×390 touch layout, and the portrait rotate prompt.

---

## Deploy

The image is a single Node process with the built client baked in.

```bash
docker build -t clocked-in .
docker run --rm -p 2567:2567 clocked-in
```

On Fly.io, change the app name in `fly.toml` and run `fly deploy`; on Render or
Railway, point a web service at the Dockerfile. The app needs **one instance**
while rooms are in memory. Scaling to multiple machines would need Colyseus
Redis presence/driver (and a database for persistence) so matchmaking and
reconnection can see the same rooms.

If you host the client separately:

1. Build with `VITE_SERVER_URL=https://your-server.example npm run build:client`.
2. Serve `client/dist` on your static host.
3. Set `CORS_ORIGIN` on the Colyseus server to the client origin.

---

## Known limitations & next

Deliberately out of the vertical slice:

- One chore type (the copier), no persistence/accounts, no audio, no NPC
  schedules, no cubicle decoration, no voice chat.
- Characters are box-built with procedural walk, idle, and emote motion; there
  is no skeletal rig or hand-authored animation.
- The office is one floor. The camera can orbit a little over the cutaway wall
  but the outer shell is not a full 360° building.
- Mobile plays in landscape (a rotate prompt handles portrait).

The natural next pass:

1. A skeletal rig and real walk cycles for players and the cast.
2. Office ambience, keyboard/coffee/printer SFX, a low-key lo-fi loop.
3. More chores (filing, phones, reception), office events (Pretzel Day, birthday
   parties, Office Olympics), relationship hearts, cubicle decor.
4. More rooms and a second floor, with the camera fading walls between the
   player and the lens.
5. Persistent profiles, a global leaderboard, and seasonal events backed by a DB.

---

## Credits & notice

Built with [Three.js](https://threejs.org), [Colyseus](https://colyseus.io),
React, Vite, Zustand, @fontsource, Vitest, and Playwright. Art generated with
the OpenCode image tool and processed with Pillow.

**The Office** and **Dunder Mifflin** are the property of NBCUniversal. This is
a private, non-commercial fan project, not affiliated with or endorsed by
NBCUniversal. Please keep it that way.
