# This Dot HQ

**A multiplayer virtual office for This Dot team offsites and office games.**

Explore the low-poly office, visit the Swag Store, and play This Dot's
offsite games with teammates. Public and private offices stay open for free
exploration and walk-up mini-games.

---

## What's in the vertical slice

- **A four-floor 3D office** — project desks and reception on Floor 1, the QA
  lab, demo desk, and Swag Store on Floor 2, and a demo room, the conference room,
  and a staff lounge on Floor 3. The B1 basement houses the server racks,
  cooling equipment, and IT maintenance. Every wall, desk, plant, and mug is
  procedural low-poly geometry with generated carpet, wood, wall, and sky
  textures. Soft shadows, warm afternoon light, dust motes, and a cutaway south
  wall keep the stage readable.
- **A third-person chase camera** — follow the player with drag-to-orbit and
  scroll/pinch zoom. The camera eases from a cinematic lobby flythrough into
  the follow rig when you join, then pulls in when the office shell would
  otherwise block the view.
- **Up to 12 coworkers per office (30 in an offsite)** — public matchmaking or
  a private office with an invite link/code. Live movement interpolation,
  nameplates, presence, reconnect support, and automatic away states.
- **A full avatar editor and four office NPCs** — skin tones, hair styles, hair
  and outfit colors, glasses, plus Sam, Morgan, Riley, and Alex around the
  office.
- **Social tools** — eight emotes, NPC dialogue, a coworker directory with
  presence and floor locations, and an invite modal with copy-to-clipboard.
- **Mobile play** — landscape layout, virtual joystick, one-tap action button,
  emote wheel, and a rotate prompt in portrait.
- **One deployable Node process** — Colyseus WebSocket server plus the built
  Vite client on the same origin. No database required for the slice.

### Screens

| The lobby | The office |
| --- | --- |
| ![Lobby](docs/screenshots/lobby.jpg) | ![Two coworkers](docs/screenshots/office.jpg) |
| **Private office invite** | |
| ![Invite modal](docs/screenshots/invite.jpg) | |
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

Select **Join** and customize the randomly generated avatar, then enter a
name and select **Join office**. Open another browser window with a different
name to see both avatars in the public office. To get an invite link for a
private room, select **Private office** under **Room** on the avatar screen.

### Host a This Dot offsite

Select **Host a team offsite** on the landing screen, or choose
**Host an offsite** under **Room** on the avatar screen. Open
**Game menu → Invite a coworker**, then share the link in Google Meet. The
room holds up to 30 people. The host opens **Offsite games** and starts Dot
Raid, Prompt Telephone, or Water Cooler Majority when everyone is ready. Each
game forms teams of up to six and runs for up to 10 minutes, leaving time to
introduce the activity and show the results in a 15-minute slot. The host can
end stages early. Winners appear in **The Dots**.

### Walk-up games

Walk up to a game sign and press **E** or tap the action button. The camera
moves into the station so you can use the props in the 3D office; the Office
RC Grand Prix instead follows your car around the floor, with dashed floor
markings for the racing line and a floating arrow that points along it. Everyone can play a separate round, including in
offsite rooms.

| Floor | Games |
| --- | --- |
| 1 · Project Desks & Reception | Pizza Friday Shuffleboard in the break room, Cup Catch at the cooler, Coffee Corner Pour-Off, and the Office RC Grand Prix around the desks |
| 2 · Team Rooms | Swag Box Sprint and Sticker Flick in the Swag Store, and Find the Bug in the QA lab |
| 3 · Conference & Lounge | This Dot Card Match behind the conference table, and Basketball and Desk Golf by the lounge |
| B1 · Server Room | Patch Panel near the server console |

Swag Box Sprint opens at the Swag Store counter in first person. Fulfill ten
orders for ten people: click a labeled supply box to place an item on the desk,
click a desk item to return it, then select **Done · ship order** to move on.
Some orders request multiple copies. Desktop players can also use **1–6** to
pick, **Backspace** to return the last item, and **Space** to ship. There is no
per-order time limit; the timer measures the full run. Each correct item earns
100 points and each extra item deducts 50 points, with item points capped at
zero. The final speed bonus is `2000 × accuracy / (1 + seconds / 60)`, rounded
to the nearest point; accuracy is correct items divided by requested items plus
extras. Results show correct, missing and extra items, perfect orders, total
time, and both parts of the score.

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
| Emotes | `Q` | Game menu → Emotes |
| Close panels | `Esc` | Close buttons |

There is no click-to-move. The local player is predicted immediately; remote
players are interpolated. Movement is camera-relative, so "up" always walks
away from the camera.

Use the elevator on the east wall near reception to choose a floor. Select **B1**
for the server room. **Game menu → People** shows which floor each coworker
is on.

### Object interactions

Walk up to an object and press **E**, click its prompt, or tap the action button
on mobile.

| Object | Action | Where |
| --- | --- | --- |
| Chair and couch | Sit on a free seat. Use **Stand up** to get back to the aisle. | Chairs on all floors, couches on Management |
| Computer | Open This Dot OS and write personal notes in Notepad. | Floors 1 and 2 |
| Water cooler | Take a drink of water. | Floors 1 and 2 |
| Coffee corner | Play Coffee Corner Pour-Off at the coffee cart. | Floor 1 |
| QA lab and demo desk | Inspect the devices and demo setup. | Floor 2 |
| Swag Store | Browse This Dot mugs, T-shirts, and sticker packs. | Floor 2 |
| Desk phone | Hear a client update or an office message. | Floor 1 |
| Whiteboard | Post and read notes shared with coworkers. | Floors 1, 2, and 3 |
| Vending machine and microwave | Grab a free snack or heat lunch. | Floor 1 break room |
| Staff lounge and trophy display | Hear the latest gossip or see the Dots winners. | Management |
| Server console | View the server status. | B1 · Server Room |
| Elevator | Choose another floor. | East wall on every floor |

At a cubicle, the camera moves over your shoulder so you can see the monitor.
Click or tap the monitor, or press **E** after sitting, to open **This Dot OS**
in a CRT close-up. Use Notepad for personal notes saved in your browser. Choose
**Exit** or press **Esc** to return to the seated view.

---

## Free exploration

Public and private offices have no workday timer, energy meter, paid jobs, or
payday interruptions. Join, explore all four floors, meet coworkers, and
play any walk-up game at your own pace. The coffee corner hosts Pour-Off;
water, snacks, and lunch are casual interactions. Hosted offsite games keep
their own round timers, team scores, and Dots awards.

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
- Emotes are rate-limited and broadcast to the room.
- **Reconnect:** the Colyseus SDK auto-reconnects. The server holds a dropped
  seat for 20 seconds, marks the player as away, and shows a "Connection
  dropped" toast. The room auto-disposes when empty.

---

## Architecture

```
shared/       constants, network protocol types, 3D floor plan + collision
server/       Colyseus 0.18 room + schema, offsite games, movement validation
client/       Three.js 0.187 scene, React 19 HUD, Zustand bridge
  src/game/three/  office builder, characters, textures, chase camera, effects
  src/ui/          lobby, HUD, mini-games, roster, invites
  public/          generated portraits + material textures (WebP)
art/          generated source art + prompts + pipeline notes
scripts/      art rebuild scripts
tests/        Playwright browser tests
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
builds characters from boxes with walk bob, idle sway, emotes, dialogue bubbles,
and nameplates. The React HUD is separated from Three.js by a small typed event
bus + Zustand store: Three.js owns movement, interpolation, camera, bubbles,
emotes, NPC facing, dust, and confetti; React owns menus, mini-game controls,
the roster, and invites. The HUD is refreshed at ~5 Hz, not every frame.

**Stack:** Three.js 0.187 · Colyseus 0.18 · React 19 · Vite 8 · TypeScript ·
Zustand 5 · Playwright · @fontsource (Inter, Special Elite).

---

## Art pipeline

All environment geometry and characters are **procedural low-poly meshes**.
The one external 3D model is the RC car, a public-domain model from Poly
Pizza. The four role portraits and the four surface textures were generated and processed
locally. Full prompts, sources, and licenses are in
**[art/prompts.md](art/prompts.md)**.

```bash
python3 scripts/build_3d_assets.py   # portraits, tiling textures, sky plate
```

Portraits become 512×512 WebP busts for the employee-ID UI. Material swatches
become mirrored, seamless 512 px WebP tiles. The sky becomes a 2:1 window
plate. The rest — walls, desks, cubicles, the reception sign, the clock, the
Dot, plants, chairs, and the build console — is built in code, so signage and
layout stay editable.

The reception wall features a 3D model of the This Dot symbol. The browser
tab uses the icon from the [This Dot website](https://www.thisdot.co/).

---

## Tests

```bash
npm run typecheck
npm run test:e2e  # Playwright: joining, emotes, avatars, elevator, mini-games and multiplayer
```

Playwright starts or reuses `npm run dev` on port 5173. Install the
browser once with `npx playwright install chromium`. If you only have a full
Chromium/Chrome binary and no headless shell, set
`PLAYWRIGHT_CHROMIUM_EXECUTABLE=/path/to/chrome` when running the e2e test.

QA performed manually with two simultaneous browser contexts: shared room code,
remote interpolation, NPC dialogue, emotes, camera orbit/zoom, the roster, a
coffee interaction, reception/NPC interactions, the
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

- No persistent accounts or saves, no audio, no NPC
  schedules, no cubicle decoration, no voice chat.
- Characters are box-built with procedural walk, idle, and emote motion; there
  is no skeletal rig or hand-authored animation.
- The camera can orbit a little over the cutaway wall, but the outer shell is
  not a full 360° building.
- Mobile plays in landscape (a rotate prompt handles portrait).

The natural next pass:

1. A skeletal rig and real walk cycles for players and the cast.
2. Office ambience and keyboard or coffee sounds.
3. More chores (filing, phones, reception), office events (Pretzel Day, birthday
   parties, Office Olympics), relationship hearts, cubicle decor.
4. More rooms and a second floor, with the camera fading walls between the
   player and the lens.
5. Persistent profiles, a global leaderboard, and seasonal events backed by a DB.

---

## Credits & notice

Built with [Three.js](https://threejs.org), [Colyseus](https://colyseus.io),
React, Vite, Zustand, @fontsource, and Playwright. Art generated with
the OpenCode image tool and processed with Pillow.
