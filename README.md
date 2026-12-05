# This Dot HQ

A multiplayer 3D office for **one event**. Everyone opens the same website,
chooses a name and avatar, and enters the same shared office. There are no
NPCs, room selectors, invite codes, or separate player-created offices.

The project has three parts in one repository:

| Part | Location | Purpose |
| --- | --- | --- |
| Game client | `client/src/game`, `client/src/ui` | Three.js office, avatars, movement, interactions and game interfaces |
| Admin dashboard | `client/src/admin` | Password login, live attendance and player list |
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

The opening employee ID screen starts with **Enter office**. It loads the office
textures, 3D model, artwork and activity interfaces, prepares all four floors,
and then opens avatar creation. Loading failures offer **Retry**. There are
currently no audio assets. Refreshing an active session resumes the participant
and prepares the office automatically.
The activation-code field is currently input-only and does not control access.

## Admin access

The fixed password is **`DotHQ-Event-2026!`**, defined only in
`server/src/index.ts`. It is never included in the downloadable browser bundle.

The server validates the password and issues a 12-hour HttpOnly, SameSite
session cookie. Dashboard data and sign-out endpoints require this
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
sessions, shared whiteboard notes, awards and peak attendance.
It remains when the office becomes empty. Active state is checkpointed
at most once per second for movement and immediately for important actions.

WebSocket hibernation preserves connections while idle. The server restores
saved state and socket attachments after waking, and uses alarms for
drinking timers, stale connections and reconnect deadlines. Event
state can survive server restarts; clients retry interrupted connections.
A refresh automatically resumes a participant during the reconnect window.
Opening a second game tab in the same browser replaces the first connection
instead of counting the same session twice. Different browsers/devices are
separate participants; there is no account system.

## Office activities

Walk up to activity stations for individual rounds: shuffleboard, Cup
Catch, Coffee Corner Pour-Off, Swag Box Sprint, Sticker Flick, Find the Bug,
Office RC Grand Prix, Patch Panel, card match, basketball and Desk Golf.
Most activities are individual simulations; their balls, cards, cars and scores
are local. QA inspection and server repair share their progress and equipment
results with the office.

On Floor 2, **Inspect QA devices** opens Find the Bug at the QA bench. Compare
each batch with the reference and flag the faulty unit by clicking it, using
the on-screen buttons, or pressing **1–3**. Five batches produce a recorded
inspection result; the bench shows who checked it and whether it is verified
or needs review. One coworker uses the bench at a time.

In B1, **Run server diagnostics** lists the live health of all fourteen racks.
Select a faulty rack and follow its marker into the server hall. Inspect the
rack, then follow the marker to the patch panel. Complete three panels by
matching source and destination ports; use the physical ports, the on-screen
controls, or **1–4** for sources and **A–D** for destinations. Completing all
twelve connections restores the rack's lights to green for everyone and logs
the repair in the console. Leaving a repair keeps the fault available to try
again. Once all racks are healthy, the console can start another repair round.

Swag Box Sprint opens at the Swag Store counter in first person. Fulfill ten
orders by clicking supply boxes, return an item by clicking it on the desk,
and select **Done · ship order**. Keyboard alternatives are **1–6**, **Backspace**
and **Space**. Results combine item accuracy and a speed bonus.

## Office and controls

Four floors offer project desks, reception, QA, the Swag Store, conference
space, a lounge and a basement server room. Use the elevator to travel.
**Game menu → People** shows which floor everyone is on. **Q** opens the radial
emote wheel: click or tap a wedge to send, use arrow keys to browse and Enter
to select, or press **1–8** to send directly. **Q**, **Esc**, or clicking outside
the wedges closes the wheel. Only the eight emoji wedges are visible; the
backdrop and open center stay clear, so the office remains visible.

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
The Floor 1 break room has shared food interactions. Use the vending machine
to choose a snack, watch it dispense, and collect it from the tray. Open the
fridge to take a cold lunch, put it in the microwave, and start its six-second
cycle. The tray turns while it heats; a chime and the display announce when
lunch is ready. Carry food around the office, take it to a chair, and use
**Eat snack / Eat lunch** (or **F**) to eat. Cold lunch can be returned to the
fridge, and a microwave cycle can be stopped to retrieve it. Each coworker
carries one item; appliance contents are reserved for their owner and become
available if that coworker leaves. Uncollected food clears after a minute.
Carried food, eating, fridge doors and appliance cycles are visible to others.
The desk computers run This Dot OS, with three wallpapers, a local clock,
and movable, resizable windows. The launcher and taskbar switch between apps;
small screens show one app at a time. Window positions and wallpaper choices
are remembered for each player name in the browser.

Notepad keeps up to 50 named notes and checklists, with automatic saving,
delete/undo, and the last selected note restored on return. Existing Notepad
text is carried into the new notebook. Notes are personal, stored only in
this browser, and report when browser storage is unavailable.

DotNet is the office intranet: a live coworker directory with name and floor
filters, a four-floor building directory, and announcements from the shared
whiteboard. Post announcements at the physical whiteboard; DotNet displays
them throughout the office.

Six more programs live in the desktop and launcher:

- **Dot Paint**: a 32×32 pixel canvas, pen/fill/eraser, undo, saved drawings,
  PNG export, and custom desktop wallpaper. The current canvas is kept as a draft.
- **Photo Booth**: pose and rotate your actual avatar, choose a backdrop and
  film filter, and save framed portraits with a caption.
- **Office Radio**: three original stations synthesized with Web Audio. Play
  starts audio explicitly; volume, mute, and station controls are personal.
  Playback continues while minimized and stops when the radio or computer closes.
- **Dot Arcade**: Snake with keyboard/touch controls and a saved personal high
  score. Games pause when hidden or when you switch apps.
- **My Desk Plant**: name a plant, choose a pot, and water it every ten minutes.
  Care and time grow it through four stages; it never wilts while you are away.
- **File Cabinet**: search your notes, drawings, and photos; reopen notes and
  drawings in their apps, download pictures, and remove saved pictures.

Pictures are limited to 32 per player name in this browser. These personal files,
plant progress, and preferences stay in local browser storage. Storage failures
are shown in the relevant app.

Avatar creation has **Look** and **Wardrobe** tabs: choose hair and facial details,
four top styles, trousers or a skirt, separate clothing/shoe colors, headphones
or a beanie, and earrings. Your choices are remembered in this browser and shared
with coworkers when you join. **Rotate**, **Wave** and **Dance** preview your look.
All eight office emotes keep their floating emoji and add matching body gestures;
gestures blend with walking and sitting, while typing and drinking take priority.
Reduced-motion preferences retain emoji without the extra gesture animation.

## Validation

```bash
npm run typecheck
npm run build
npm run test:e2e
```

Playwright covers joining, absence of rooms/invites/NPCs, shared avatars,
emotes, elevators, seat ownership, walk-up activities, admin authentication,
live counts, refresh recovery and removal of the hosted event-game feature.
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
