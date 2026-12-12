# This Dot HQ

A multiplayer 3D office for **one closed employee event**. Everyone opens the same
website, enters their access code, customizes their avatar,
and enters the same shared office. There are no NPCs, room selectors, or separate
player-created offices.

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

The opening employee ID screen asks for an **Access code** and accepts
**first name + two-digit birthday day**
(for example, someone named Alex born on the 5th uses `alex05`). Codes ignore
capitalization and surrounding whitespace. The server validates the code before
returning that employee's prepared avatar. Newcomers use the shared code `dot18`
to receive a random starting avatar and enter their first name. Each newcomer
gets a separate participant identity. The input masks codes with ✱ characters
without changing case-insensitive validation. After access is accepted, the client loads the shared office
textures and portraits, prepares reception, and opens avatar customization. Other floors and their
floor textures are prepared when you visit. The client keeps the current floor and the most recently
visited other floor in memory. The RC car downloads when you approach the pit, card artwork loads
when you reach the table, and solo game interfaces load when you open an activity.
Loading failures offer **Retry**. There are
currently no audio assets. Refreshing an active session resumes the participant
and prepares their current floor automatically.
Employee records live only in `server/src/employees.ts`; the client receives only
the matching employee's first name and avatar. The roster uses first names only;
full birthdays and reference photos are not shipped with the game. Join and
reconnect endpoints require participant-bound sessions. These simple codes are
event access passes, not individual passwords.

The prepared roster includes only the 21 employees with supplied photos.
Birthday days come from the supplied calendar, with missing details supplied by
the event organizer. Never use an employment anniversary instead. Looks are
manually prepared approximations of the supplied photos. To maintain the roster,
edit each employee's day (`01`–`31`) and appearance
in the server module.
Duplicate codes are rejected rather than assigned to an arbitrary employee.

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
- **Away:** participants whose place is held while their tab is hidden or connection is interrupted.
- **Peak online:** highest simultaneous attendance, persisted for this event.
- A searchable player list with status, floor, activity and join time.
- An **Announcement** box that sends a line to every screen and the browser tab title.
- **Gather everyone at reception** for a demo, group photo or game start.

## Deploy to Cloudflare

```bash
npx wrangler login
npm run typecheck
npm run build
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
drinking timers and stale connections. Event
state can survive server restarts; clients retry interrupted connections.
A hidden tab or interrupted connection marks the participant **away** while
keeping their floor, position and place. The client suspends rendering, timers,
audio and its socket while hidden, then reconnects to the same place when the
tab is visible again. A quick refresh resumes the participant too. Closing the
tab or navigating away schedules a short exit grace; if the page does not
reconnect, the place is removed and the next access-code login starts at
reception. **Leave office** removes the player immediately. Opening the same
employee in a second game tab or browser replaces
their first connection instead of counting them twice. Editors and reconnects check their
expected employee/player identity, so switching codes in another tab cannot apply
the wrong person's appearance or silently change who is playing.
The **M** key or the speaker button in the office HUD mutes every synthesized
office sound — disco, radio, paper planes and kitchen cues — and remembers the
choice in this browser. It never affects the video call or other tabs.

## Office activities

Walk up to activity stations for individual rounds: shuffleboard, Cup
Catch, Coffee Corner Pour-Off, Swag Box Sprint, Sticker Flick, Find the Bug,
Office RC Grand Prix, Firewall Floor, basketball and Desk Golf. The Floor 3 card
table offers **Dot Clash** and **Dot Bluff**. Sit in any of its eight chairs,
or use **Game menu → Card table** to travel to a free seat. Sitting switches
to a first-person view of the actual table. Choose the game and mode by
clicking its tabletop pieces; cards, targets, moves, votes and reveals all
live in the 3D scene. Multiplayer uses the office's shared game lobbies.
Most other activities are individual simulations; their balls, cars and scores
are local. Card games, QA inspection and server repair share their progress
with the office.

The first-floor copier hosts **Paper Jam**, a one-button game from inside the
machine. The camera pushes in on the copier and the game runs on its control
panel. Tap or press **Space** to ride the air jets between the rollers; each
clean pass prints another page, and a jam ends the job. Best copy counts are
saved per employee in this browser.

**Dot Clash** supports 2–4 players. Choose different creature families, then
secretly lock an attack, guard, charge, or family special each round. Charge
to evolve; specials spend energy. Choices resolve together, and knocked-out
creatures return in their basic form. First to three knockout points wins;
after twelve rounds the highest score wins, including ties. Unanswered turns
default to guard so the table keeps moving.

**Dot Clash Duel** is the hosted 1v1 tournament. In **/admin → Group games**,
choose the round count and a 30, 40 or 50 second battle. Select **Prepare Dot
Clash Duel**, then **Start game**. Everyone online at start enters a shuffled
round robin. With 20 players, 10 matches run at once for up to 19 rounds.
With 19, nine matches run and a different player rests each round. The server
caps rounds at the number possible without a repeat. If someone leaves, they
forfeit their current match and their future opponents get a rest.

Each match starts with an 8-second secret pick. Both creatures are revealed
with 12 HP and 1 energy. Each turn both players secretly pick one of three
moves. Strike deals 3 and gains 1 energy. Guard blocks a Strike or special
and counters for 2. Charge adds 2 energy. At 3 energy the creature evolves,
and the choices become its special, Guard and Feint. Feint deals 5 against
Guard or 1 otherwise and keeps your energy. A special spends all 3 energy.

| Starter → evolution | Special |
| --- | --- |
| Dotsprout → Dotcanopy | Bloom deals 4 and heals 3. |
| Dotember → Dotwrath | Inferno deals 7. |
| Dotdrop → Dotmare | Tidal Wave deals 5 and blocks 2. |
| Dotling → Dotterault | Surge deals 5 and drains up to 2 energy. |

A knockout wins. After five turns, higher HP wins. A missed move defaults to
Guard. Missing every move forfeits the match. A win earns 2 points, a draw or
rest earns 1 and a loss earns 0. The leaderboard updates after each round.
Ties use cumulative HP difference, then wins. Exact ties share a place.
The host can pause, resume or stop early. Only completed rounds count. A
scored tournament uses one prize slot shared with regular Dot Clash and
requires at least two active players. Practice awards no coins.

**Dot Bluff** supports 3–8 players. Only the speaker sees the drawn creature.
They claim a card name, then everyone else votes Believe or Bluff. Correct
voters earn a point, and the speaker earns a point for every fooled voter.
The true card and votes are revealed together. Each player gets two speaking
turns; highest score wins, including ties. A missed claim defaults to the
truth, and a missed vote abstains.

**This.Cards · The Long Table** is the 20-player remote event format. Start it
from the admin dashboard with **Prepare The Long Table**. Everyone online is
seated in one shared room and speaks once; the other players vote Believe or
Bluff on each claim. The 2D event table shows the private card only to the
speaker, the public claim, the live standings and the coin race. It runs for
up to 15 minutes and uses the Dot Bluff coin placements. The Long Table is an
event surface, not the 8-chair 3D office table; use it alongside a video call.

The host starts the game or a rematch. Anyone seated can watch. **Stand up**
or **Escape** returns to the office and leaves the game. One player can join
one card game at a time. Seats survive short connection interruptions, host
ownership transfers when needed, and matches stop if too few players remain.
Card state is authoritative and persisted on the server. Private cards and
unrevealed choices are sent only to their owner, separately from office
snapshots.

Choose computer play for a private practice table: one computer opponent in
Clash, or two in Bluff. The same rules, scoring and rematches apply. Computers
take turns automatically and never inspect another player's secret card or
unrevealed move. Practice games save and resume separately from multiplayer.

Hover for quick card properties, or select a card to hold its reference book
straight in front of you. Game stats and original printed HP, abilities,
attacks, weakness, resistance and retreat cost have separate pages. The book
fits the window without stretching or shrinking its text; longer entries
use page buttons or Left/Right arrows. Escape lowers the book back to the
table. Generated images remain unchanged. Tab and Enter provide keyboard
access to the same tabletop actions.

On Floor 2, **Inspect QA devices** opens Find the Bug at the QA bench. Compare
each batch with the reference and flag the faulty unit by clicking it, using
the on-screen buttons, or pressing **1–3**. Five batches produce a recorded
inspection result; the bench shows who checked it and whether it is verified
or needs review. One coworker uses the bench at a time.

B1 is the building's server room: a gray anti-static floor, two rows of racks,
cooling units, the on-call console, spares shelves and a maintenance workbench.
Placards label **SERVER ROOM**, **COOLING & POWER**, **MAINTENANCE** and
**SPARES**; a power cabinet sits between the console and the elevator. The
faulty rack light turns red while an incident is active. Its **Firewall Floor** is a 60-second
reaction game: memorize the flashing safe route, then tap or use the arrow keys
and Space to cross it one row at a time. Cleared boards add time and points;
three breaches end the run.

**Use the on-call terminal** to diagnose the shared production incident. The
simulator has five randomized failure modes: a bad release, a full disk, an
invalid database port, an oversized connection pool, and a runaway worker.
Investigate with `status`, `logs`, `metrics`, `ps`, and `cat`; apply a fix with
`rollback`, `set`, `restart`, `clean`, or `kill`; then run `healthcheck`. The
rack and server room stay red until the actual underlying problem is fixed.
Hints are available in the terminal, and resolved incidents are recorded for
everyone in the office. A new incident can be started from the same screen.

The admin dashboard also hosts **On Call · B1**, a three-minute physical drill.
Starting it broadcasts a backup call and turns the faulty rack light red. Entering B1
automatically switches to eye-level first person; **V** toggles the view, **E**
interacts, and dragging looks around. Find rack B05, open its door, isolate
circuit 4 at the power cabinet, swap the failed drive from the west spare
shelf, wait for the rebuild, arm the console key, then have a second player
flip the main breaker within five seconds. DOT-9 taunts the room, fakes one
green healthcheck, and can be voiced live by the admin. The result records
time, points, mistakes and an MVP. Players can still use the practice terminal
when no drill is running. On phones the joystick moves, dragging looks, and the
touch action button uses the current prompt.

Swag Box Sprint opens at the Swag Store counter in first person. Fulfill ten
orders by clicking supply boxes, return an item by clicking it on the desk,
and select **Done · ship order**. Keyboard alternatives are **1–6**, **Backspace**
and **Space**. Results combine item accuracy and a speed bonus.

## Office and controls

The **office unicorn and Santa’s reindeer** start together near the elevator on secret
**Floor 9 — Hump Day Disco**. They remain shared loaners that anyone can ride.
Personal mounts won in Camel Crossing or a scored Dance-off
appear beside their owner on the floor where they were won and stay there; they do not
follow you between floors. They are yours permanently. After two minutes without a
ride or recall, a personal mount hides to keep the office from getting crowded; its
HUD card shows **Away** with a **Recall** button. Inside the elevator, press **9** on your
keyboard to reach the disco. Only public floors appear on the panel and in the directory.
An original funky disco loop plays for everyone on Floor 9, with the groove
aligned to the shared server clock. It stops when you leave the floor or office,
and pauses while the tab is hidden. Rejoining picks up the current beat. If the
browser restores you directly into the disco, click or press a key to enable audio.

On Floor 9, choose **Start dance-off** to open a 10-second joining window for
everyone in the room. Join on foot with empty hands, then match the arrow cues
with the arrow keys or on-screen buttons for a roughly 25-second rhythm round.
The compact controls sit beneath a framed view of your whole dancer. Each press
performs a shared move: **← Shuffle**, **↓ Dip**, **↑ Disco point**, **→ Spin**.
Off-beat presses still animate; matching the cue on time earns points.
Coworkers see the dancers and live leaderboard. The server awards points for
accuracy; the winner wears a shared golden disco crown for two minutes, including
when visiting other floors. A scored Dance-off also earns the winner a permanent
personal unicorn. Leaving the floor or disconnecting forfeits the round.

Walk up to the unicorn or reindeer and press **E**, click its **Hop on** prompt, or use the
mobile action button. Ride with the usual movement controls and choose **Hop off**
to park it. One coworker per shared mount. The pastel-maned unicorn trots, and the
reindeer prances with a red nose and a collar of gold bells. Each can take the
elevator with its rider. Personal mounts pace on the floor where they appeared and
are rideable only by that owner. Each HUD card shows the time left before that mount
hides, or **Away** with a **Recall** button. Riding or recalling refreshes the
two-minute timer; the mount is yours permanently. Win a scored Dance-off to earn a
personal unicorn. Already-owned mounts, such as reindeer won before that event
was retired, stay rideable. Hop off before using other activities, and put away
any food before mounting. The shared unicorn and reindeer stay where they are
parked and return to their own Floor 9 spots when their rider disconnects. A personal mount stays where
it was left and does not follow you between floors.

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
| Mute game audio | M / speaker button | Speaker button |
| Close a panel | Esc | Close button |

There is a hidden **P** shortcut for paper airplanes while standing with empty
hands. It keeps the normal office camera: click a coworker's avatar to throw
toward them, or use **Choose coworker** in the paper-plane controls. Everyone on
the floor sees the flight. A hit gives the coworker a quick flinch and an
“Ouch!” reaction, a short cartoon boing/pop, and brief red feedback on their
screen. Only the player who gets hit hears the sound. Planes collide with the
office and coworkers during flight. Press **P** or **Esc** to put the plane away.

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

Seven more programs live in the desktop and launcher:

- **Dot Paint**: a 32×32 pixel canvas, pen/fill/eraser, undo, saved drawings,
  PNG export, and custom desktop wallpaper. The current canvas is kept as a draft.
- **Photo Booth**: pose and rotate your actual avatar, choose a backdrop and
  film filter, and save framed portraits with a caption.
- **Office Radio**: three original stations synthesized with Web Audio. Play
  starts audio explicitly; volume, mute, and station controls are personal.
  Playback continues while minimized and stops when the radio or computer closes.
- **Dot Arcade**: Snake, with keyboard/touch controls and a saved personal high
  score.
- **Camel Crossing**: its own arcade app. Cross twelve lanes of office
  traffic and reach the water cooler three times in one run to win a personal
  camel. It is a solo desktop game, so anyone can play it at any computer without
  a host, lobby or scoring toggle. Hydration drains while you cross, so waiting is not free. Coffee adds
  three seconds, and every third cup adds a heart. Rolling chairs, catering
  carts, RC cars, mail bins and a floor-cleaning robot get faster and denser
  each stage; a hit resets your flow multiplier. The camel appears beside you on
  that floor and is yours permanently. Ride or recall it within two minutes to
  keep it visible. After that it hides to keep the office uncrowded, and the HUD
  card can recall it again. Games pause when hidden or when you switch apps.
- **My Desk Plant**: name a plant, choose a pot, and water it every ten minutes.
  Care and time grow it through four stages; it never wilts while you are away.
- **File Cabinet**: search your notes, drawings, and photos; reopen notes and
  drawings in their apps, download pictures, and remove saved pictures.

Pictures are limited to 32 per player name in this browser. These personal files,
plant progress, and preferences stay in local browser storage. Storage failures
are shown in the relevant app.

Avatar creation has four tabs. **Look** contains your name, skin tone, hair,
facial hair, glasses and earrings. **Tops** includes everyday shirts and jackets,
Christmas sweaters, Halloween tops, and their color options. **Bottoms** contains
pants, skirts and footwear. **Accessories** includes headphones, everyday hats,
a Santa hat, and Halloween hats. First entry uses
the employee's prepared look. Edits are remembered per employee in this browser,
and **Reset my look** restores that employee's preset. Newcomers using `dot18`
have **Randomize** instead, which generates another look without changing their name.
**Rotate**, **Wave** and
**Dance** preview your look. The customized avatar is shared with coworkers on join.
All eight office emotes keep their floating emoji and add matching body gestures;
gestures blend with walking and sitting, while typing and drinking take priority.
Reduced-motion preferences retain emoji without the extra gesture animation.

## Validation

Follow `AGENTS.md`. `npm run test:fast` runs typecheck, pure logic tests and the
Game Lab specs. Run the relevant Playwright spec for the behavior you changed,
and run `npm run test:e2e` before shipping. Station-game mechanics and timers run
in the Game Lab at `/lab.html?game=<id>`; use the real browser for integration,
layout and visual checks. The lab is a separate dev entry and is kept out of the
production build by `npm run check:prod`. Some legacy office specs still use
the pre-access-code join flow; update the spec you touch.

## Game Lab

The dev-only Game Lab mounts one real station activity in a stripped Three.js
scene with a fixed 60 Hz clock. It needs no office or login; pure-client games
need no server.

```bash
npm run dev:client
open 'http://localhost:5173/lab.html?game=firewall-floor&seed=7'
```

Supported games are `cup-catch`, `coffee-pour`, `pizza-shuffle`, `sticker-flick`,
`firewall-floor`, `swag-sprint` and `find-bug`; the last two need a live server
for full state. `seed` makes shuffles and routes deterministic. `window.__lab`
exposes `state()`, `pause()`, `resume()`, `run(seconds)`, `tick(ms)`,
`press(key)`, `primary()`, `pointer()`, `render()`, `camera` and `activity` for
Playwright. `npm run test:lab` runs the lab specs. `lab.html` is not part of the
production build; `npm run check:prod` enforces that.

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
