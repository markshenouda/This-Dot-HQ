# This Dot HQ

A multiplayer 3D office for **one event**. Everyone opens the same website,
chooses a name and avatar, and enters the same shared office. There are no
NPCs, room selectors, invite codes, or separate player-created offices.

The project has three parts in one repository:

| Part | Location | Purpose |
| --- | --- | --- |
| Game client | `client/src/game`, `client/src/ui` | Three.js office, avatars, movement, interactions and game interfaces |
| Admin dashboard | `client/src/admin` | Password login, live attendance, player list and hosted-game controls |
| Event server | `server/src` | Cloudflare Worker + one fixed Durable Object for authoritative gameplay and event state |

Shared world geometry, collisions, message types and game rules live in `shared`.

## Run locally

Use Node 22+ and npm:

```bash
npm install
npm run build:client
npm run dev
```

- Game: **http://localhost:5173**
- Dashboard: **http://localhost:5173/admin**
- Worker: **http://localhost:8787**

Vite proxies `/api` and `/health` to the local Worker. Wrangler runs the real
Durable Objects runtime locally; there is no separate Node/Colyseus backend.
Local event state is stored in the ignored `.wrangler` directory.

## Admin access

The fixed password is **`DotHQ-Event-2026!`**, defined only in
`server/src/index.ts`. It is never included in the downloadable browser bundle.

The server validates the password and issues a 12-hour HttpOnly, SameSite
session cookie. Dashboard data and game-control endpoints require this
session. Sign out revokes it on the server. Login attempts are rate limited.

To override the fixed password on Cloudflare:

```bash
npx wrangler secret put ADMIN_PASSWORD
```

For a local override, create an ignored `.dev.vars` file:

```dotenv
ADMIN_PASSWORD=your-event-password
```

The dashboard updates every two seconds and shows:

- **Online now:** connected participant sessions; dashboard viewers are excluded.
- **Actively playing:** online participants with input in the last 60 seconds.
- **Reconnecting:** disconnected participants whose places are held for 20 seconds.
- **Peak online:** highest simultaneous attendance, persisted for this event.
- A searchable player list with status, floor, activity and join time.

The organizer can start the three existing team games and advance their stages
from the dashboard. Participants cannot acquire organizer privileges by joining
first or sending an admin command over the player WebSocket.

## Deploy to Cloudflare

```bash
npx wrangler login
npm run typecheck
npm run build
npm run test:e2e
npm run deploy
```

`wrangler.jsonc` defines the Worker, static assets, SQLite-backed Durable Object
binding and initial migration. The CLI prints the deployed `workers.dev` URL.
The dashboard is at `/admin` on the same website.

The default participant ceiling is **100**, configurable with `EVENT_CAPACITY`
in `wrangler.jsonc`. Reaching it rejects additional joins; it never creates a
second office. This is a configured ceiling, not a measured performance claim.
Load-test against your expected simultaneous attendance before the event.

All requests use one fixed event identifier. Durable state includes participant
sessions, shared whiteboard notes, awards, peak attendance and hosted-game
progress. It remains when the office becomes empty. Active state is checkpointed
at most once per second for movement and immediately for important actions.

WebSocket hibernation preserves connections while idle. The server restores
saved state and socket attachments after waking, and uses alarms for round
transitions, drinking timers, stale connections and reconnect deadlines. Event
state can survive server restarts; clients retry interrupted connections.
A refresh automatically resumes a participant during the reconnect window.
Opening a second game tab in the same browser replaces the first connection
instead of counting the same session twice. Different browsers/devices are
separate participants; there is no account system.

## Multiplayer games

The organizer starts these shared games from the dashboard:

| Game | How it works |
| --- | --- |
| Dot Raid | Teams choose actions together across three timed waves. |
| Prompt Telephone | One teammate describes a secret scene; the others rebuild it. |
| Water Cooler Majority | Vote privately, then predict the office's most popular answer. |

Games form teams of up to six. Participants can open **Event games** from the
HUD or the conference table. New games open the game panel for connected
players. Late arrivals can watch results and join the next round. Server-owned
timers, stage IDs and scoring keep everyone on the same round.

Walk-up activities remain available for individual rounds: shuffleboard, Cup
Catch, Coffee Corner Pour-Off, Swag Box Sprint, Sticker Flick, Find the Bug,
Office RC Grand Prix, Patch Panel, card match, basketball and Desk Golf.
These activities are still individual simulations; they do not yet synchronize
balls, cards, cars or scores between players. The three hosted games above are
the shared multiplayer activities in this version.

Swag Box Sprint opens at the Swag Store counter in first person. Fulfill ten
orders by clicking supply boxes, return an item by clicking it on the desk,
and select **Done · ship order**. Keyboard alternatives are **1–6**, **Backspace**
and **Space**. Results combine item accuracy and a speed bonus.

## Office and controls

Four floors offer project desks, reception, QA, the Swag Store, conference
space, a lounge and a basement server room. Use the elevator to travel.
**Game menu → People** shows which floor everyone is on.

| Action | Desktop | Mobile |
| --- | --- | --- |
| Walk | WASD / arrow keys | Virtual joystick |
| Orbit camera | Drag | Drag |
| Zoom | Mouse wheel | Pinch |
| Interact | E / click prompt | Action button |
| Emotes | Q | Game menu → Emotes |
| Close a panel | Esc | Close button |

The client predicts local movement and interpolates remote players. The server
validates movement against shared collision geometry and a speed ceiling.
Seats, drinking, elevators, emotes and shared whiteboard notes are synchronized.
Computer Notepad content is personal and saved in the browser.

## Validation

```bash
npm run typecheck
npm run build
npm run test:e2e
```

Playwright covers joining, absence of rooms/invites/NPCs, shared avatars,
emotes, elevators, seat ownership, walk-up activities, admin authentication,
live counts, refresh recovery and all three hosted games controlled by admin.
No unit test runner is used.

Install Chromium once with `npx playwright install chromium`, or set
`PLAYWRIGHT_CHROMIUM_EXECUTABLE` to an existing Chromium executable.
Playwright starts or reuses the development server on port 5173. If reusing
Vite, ensure the Worker is also running on port 8787.

## Art

Environment geometry and avatars are procedural low-poly meshes. The external
RC car model is public domain from Poly Pizza. Generated role portraits and
material textures, prompts and licensing notes are documented in
[art/prompts.md](art/prompts.md). Role portraits remain available for player
avatars; no computer-controlled characters are spawned.

```bash
python3 scripts/build_3d_assets.py
```

Rebuilding generated art requires Python 3.9+ and Pillow.

Built with Three.js, React, TypeScript, Vite, Zustand, Cloudflare Workers,
Durable Objects and Playwright.
