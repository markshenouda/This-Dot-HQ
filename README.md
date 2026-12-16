# This Dot HQ

A multiplayer 3D office for **one closed employee event**. Everyone opens the same
website, enters their access code, customizes their avatar,
and enters the same shared office. DOT-01, the robot at reception, greets visitors
on Floor 1. Everyone shares one office and one player directory.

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
returning that employee's prepared avatar. Newcomers use the shared code `dot10`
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

For a local override, add the password to the ignored `.env` file.

```dotenv
ADMIN_PASSWORD=your-event-password
```

The dashboard updates every two seconds and shows:

- **Online now:** connected participant sessions; dashboard viewers are excluded.
- **Actively playing:** online participants with input in the last 60 seconds.
- **Away:** participants whose place is held while their tab is hidden or connection is interrupted.
- **Peak online:** highest simultaneous attendance, persisted for this event.
- A searchable player list with status, floor, activity and join time.
- An **Announcement** box that sends a line to every screen and browser tab title.
  During Operation Blackout, choose **Queue for recovery** or **Send now**.
- **Gather everyone at reception** for a demo, group photo or game start.

### Call security

In **Players**, choose **Call security** beside an online coworker. Pick 30 seconds,
1 minute, 2 minutes (the default) or 5 minutes, then **Send guards**. Two guards
leave the elevator, collect the player and escort them back. Only the escorted
player's camera follows the guards. Coworkers on that floor can watch from
where they stand and keep moving. **Release early** works even during pickup.

The clock starts on arrival in a private security room. Walk with the usual
controls. After a short introduction the camera zooms in on the desk computer
for Mandatory Workplace Conduct Training. Press **Esc** to step away, then
press **E** or select the monitor to resume the three questions. Passing earns
a certificate for this visit. The timer returns the player to the reception
elevator even if training is unfinished.

The server ties the timeout and progress to the player’s profile. Reconnecting
or leaving and rejoining with that profile keeps the original deadline. A visit
withdraws the player from their current activity and excludes them from office
moves, gatherings and hosted games until release.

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
reception. Select **Exit** in the top right, then **Leave office** to leave
immediately. **Stay** or **Esc** returns you to the office. Opening the same
employee in a second game tab or browser replaces
their first connection instead of counting them twice. Editors and reconnects check their
expected employee/player identity, so switching codes in another tab cannot apply
the wrong person's appearance or silently change who is playing.
The **M** key or the speaker button in the office HUD mutes every synthesized
office sound — disco, radio, paper planes and kitchen cues — and remembers the
choice in this browser. It never affects the video call or other tabs.

## Office activities

At the center of reception, press **E** or choose **Meet DOT-01** for a greeting
and game tips. Try a wave, heart or dance emote in front of the desk. DOT-01
reacts to nearby players and stays out of the player count.

On Floor 3, look for **The Dots** outside Conference Room 2. Press **E** or tap
**Browse the Dots pinboard** to explore 62 illustrated recognition badges.
Search by name or description, filter by category, or use the arrow keys to
browse. **Pin to my name** puts a favorite on your name tag for everyone to
see. Return to the board to swap or remove it. Pins are cosmetic and stay
with your session across refreshes. The historical counts come from the
recognition archive through Q2 2026. The game keeps awards and scores separate.

Walk up to activity stations for individual rounds of Cup Catch,
Coffee Corner Pour-Off, Swag Box Sprint, Sticker Flick,
Office RC Grand Prix, basketball and Desk Golf.

On Floor 2, look for **Sleep Capsules** in the northwest corner, to the
left of the Team Room. Press **E** beside either pod to nap. Choose
**Wake up** or press **E** to return to the spot where you climbed in.
Each capsule holds one player. Tap the glass to sneak a doorbell into a
coworker’s dream.

On Floor 3, **Conference Room 1** hosts **Dot Clash** at the green table.
**Conference Room 2**, to its left by The Dots, hosts **Dot Bluff** at the
blue table. Both games can run at once. Approach the entrance or any of the
eight chairs in either room and select **Sit at the card table**. The game
opens in first person. Select **Join Office Game** to play with coworkers or
**Play Computer** for private practice.

Press **E** by either conference room whiteboard or the west wall board on
Floor 1. The camera zooms in so you can read and post notes on the board.
All three boards share the same notes with DotNet. Press **Esc** or tap
the circled **×** to step back.

Most other activities are individual simulations; their balls, cars and scores
are local. Card games and server repair share their progress
with the office.

In **/admin → Group games**, **Prepare** ends other activities without scoring
and puts everyone online into the selected game. Players see the starting
grid, court, desk, dance floor, table or matchup while they wait. Anyone who joins before
the start also gets a place. Players with security join if released during
preparation. Only **Start game** starts the countdown or the Duel pick clock.
**Cancel game** returns players to the office without resuming interrupted
activities or using a scored round.

In **Desk Golf**, drag or use **← / →** to aim. Hold **Space** or the **Putt**
button to build power, then release. In **Sticker Flick**, aim with a drag or
the arrow keys. Hold **Space** or **Flick** to rotate the sticker, then release
when the marks align. Use **Q / E** to adjust the angle before a quick flick.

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
Clash Duel** to assign the first matches in a shuffled round robin.
Pairings can change as players arrive or leave before **Start game**.
With 20 players, 10 matches run at once for up to 19 rounds.
With 19, nine matches run and a different player rests each round. The server
caps rounds at the number possible without a repeat. If someone leaves, they
forfeit their current match and their future opponents get a rest.

**Prepare** opens a three-move tutorial for each player. **Skip tutorial**
takes them straight to their matchup, where they can preview the four
starters or reopen the tutorial. **Start game** ends practice immediately
and clears practice choices.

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

**This.Cards · The Long Table** is the 20-player remote event format.
**Prepare The Long Table** seats everyone in one shared room. **Start game**
begins a 15-second countdown to the first deal. Each player speaks once.
The other players vote Believe or Bluff on each claim. The 2D event
table shows the private card only to the
speaker, the public claim, the live standings and the coin race. It runs for
up to 15 minutes and uses the Dot Bluff coin placements. The Long Table uses its own
2D event view and works alongside a video call.

At either conference table, the host starts the game or a rematch.
Anyone seated can watch. **Stand up**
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

### B1 machine hall

Select B1 in the elevator and enter `admin1234` on every visit. At any of the six
desks, sign in as `root` using the same password. The game checks these credentials
separately from event access and the host dashboard. Leaving B1 ends the root session.
Use **V** to toggle first person and **E** or the touch prompt to inspect equipment.
Only controls on the nearby cabinet can change hardware. The rack map is read-only.

### DOT/OS 95

Walk left from the elevator and use **E** or the touch prompt at T01 through T06.
Each CRT opens to a clear desktop after sign-in. Select an icon to launch an app.
**Start** lists all apps with keyboard shortcuts. Drag a title bar to move a
window, double-click to maximize, or drag a border or corner to resize.
Drag the title bar to the left or right edge of the CRT and release when the
outline appears. Snap another app to the opposite side, then drag the shared
border to adjust the split. Drag either title bar away to restore its window.
**Tile** keeps TannerCyber beside the current tool. **Stack** returns
to overlapping windows. On small screens, swipe the icon row or select Start.
Use **Exit**, **Escape** or **F3** to return to the aisle.

When you return to a terminal, its apps are minimized on the taskbar. Window
sizes and positions, shell history and the working directory stay in this browser tab.
A new round starts fresh. Jobs continue when you leave a terminal.
Free play and team defense each have their own
shared machine. The private recovery race gives each operator a separate copy.

| Shortcut | Application | Use |
|---|---|---|
| F1 | Manual | Read the operator guide and request optional Blackout hints. |
| F2 | Terminal | Enter DOT/OS commands and inspect processes. Type =5 for Jobs or =9 for Rack Map. |
| F4 | Mainframe | Check CPU, memory, power, cooling and I/O. |
| F5 | Jobs | Submit and hold batch jobs, read output and control booking intake. |
| F6 | Storage | Inspect volumes and reconcile journal receipts. |
| F7 | Network | Inspect active links and probe web and mobile clients. |
| F8 | System Monitor | Compare cached and live samples. Choose Services to inspect building counters. |
| F9 | Rack Map | Locate a cabinet and inspect its readings. |
| F10 | Event Log | Filter booking and deployment events. |
| F11 | Deployments | Compare release compatibility and deploy a build. |
| F12 | Verify live | Run the end-to-end service check. |
| Start | Files | Browse the simulated volumes. Use Terminal to edit your files in /work. |
| Start | TannerCyber | Ask for a check, report your findings and get guidance in private, read-only chat. |

If OPS halts, the desktop drops into the recovery terminal. Choose **Boot OPS**
to restart it. This leaves the underlying service, disk and queue state intact.

### TannerCyber setup

TannerCyber uses DeepSeek V4.1 Flash (`deepseek-v4.1-flash`) through
[OpenCode Go](https://opencode.ai/docs/console/go/). For local play, set
`OPENCODE_KEY` in the ignored `.env` file beside `wrangler.jsonc` and restart
the Worker. If you use `.dev.vars`, put all local secrets there because
[Wrangler skips `.env` when `.dev.vars` exists](https://developers.cloudflare.com/workers/configuration/secrets/).
For a deployed event, run `npx wrangler secret put OPENCODE_KEY` and enter
the OpenCode Go key at the prompt.
Keep the secret out of Vite variables, version control, game chat and logs.
TannerCyber uses the local field guide if the key is missing, the simulated link
goes down, or the provider fails to return a usable hint within 12 seconds.
The chat footer shows **Online** when connected and **Field guide reply**
when a question falls back to the scripted guide.
The opening greeting is scripted. Both paths are read-only.

The Worker checks the player session, desk proximity, root login and round before
answering. It rate-limits questions to 30 per player and 240 per event per
minute, with one in flight per player. The Worker checks questions and replies
locally. It sends OpenCode Go the question, selected simulated readings and
booking events, a hint and up to three recent DeepSeek exchanges. Each
conversation has a random session ID that changes between players and rounds.
The game excludes operator files, command history and profile names from
telemetry. Players should keep personal details and secrets out of questions.

The last ten turns stay in event server memory for the player and round, across
all six desks. Inactive conversations expire after 30 minutes and server
restarts can clear them earlier. Chat replies are read-only. During team defense,
the server runs predefined tasks and validates each proposed action against the
current incident. No generated text can run a command or operate a cabinet.

Walk up the center aisle and press **E** or tap **Inspect** at a cabinet.
The camera frames its local display and controls. The complete map stays on
the Operations CRTs. Round standings appear on a CRT at the end of a run
and can be reopened from the sign-in screen while the results are current.

| Row | Left | Right |
|---|---|---|
| Front · Operations | T01, T02, T03 | T04, T05, T06 |
| Middle · Storage and services | A07 tape, B07 archive, B02 file catalog, A05 disk array | B05 journal, A06 network, B03 office data, B04 dispatch |
| Back · DOT-9 and utilities | UPS, P04 circuit 4, B06 job spooler, A02 memory, A01 processor | B01 DOT/OS, A03 and A04 I/O channels, C01 and C02 cooling |

The layout in `shared/serverLayout.ts` supplies the cabinet geometry, walking
obstacles, interaction points and repair locations. Equipment tags stay
stable across layout changes.

Run `submit verify` and watch B06 take a job slot while A01 shows processor
load. A03 and A04 show their share of bus traffic. The fans follow the cooling
controller and the tape picker moves with write throughput.

Choose **Mainframe** at any desk to open the read-only DOT-9
hardware monitor. Connected players, active desks, live DotNet page reads,
whiteboard posts, access checks, elevator trips and office announcements
generate simulated transactions. The monitor shows processor and memory use, storage, network
traffic, cooling, power, UPS runtime and tape activity. Private links count toward
load and appear as `[REDACTED]`. Hardware load alone never interrupts gameplay.

The server owns the hardware and counters in `server/src/Mainframe.ts`.
One-second simulation steps run on the office clock. The machine saves with the
office and accounts for quiet periods when it wakes. While B1 is occupied,
its players get an equipment update every second, even with the console
closed. This feed contains no floor destinations, shell history, identities
or file contents. When B1 is empty the machine adds no wake-up alarm.
Ratings in `shared/mainframe.ts` are game parameters.

### DOT/OS

Choose **Terminal** at any of the six B1 desks to enter the shared OPS partition.
The operating system starts automatically. The terminal has a separate prompt,
working directory and command history for each operator. Up and Down recall
commands, Tab completes commands, paths and service names, and Ctrl+L clears
the display. The shortcuts work with touch. System events use UTC.

The two shell tabs keep separate prompts and histories. Use `connect api-01`
to inspect the simulated booking node and `connect dot-9` to return to OPS.
The two hosts share booking logs and each has its own `/work` directory.
To watch warnings while working in another tab, run
`tail -f /var/log/booking-api.log | grep WARN`. Press Ctrl+C to stop following.

Try this first session in the virtual shell.

```text
cat /sys/guide
ps
write handover Check the tape drive
cat handover
submit report
jobs
```

Read the result with `output ID` using the number returned by `submit`.
The **Mainframe** panel shows the same machine under load. The shell interprets
only the built-in simulation commands and has no access to host files or processes.

| Task | Commands |
|---|---|
| Inspect the system | `help`, `status`, `whoami`, `uptime`, `partitions`, `hardware`, `memory`, `network`, `diagnose`, `logs` |
| Check building services | `building` shows whiteboard and DotNet traffic, elevator trips, access decisions and announcements. It also works while OPS is halted. |
| Browse volumes | `volumes`, `pwd`, `cd /work`, `ls /proc`, `cat /etc/scheduler.conf` |
| Edit shared text files | `mkdir notes`, `write notes/log Day one`, `append notes/log Day two`, `cp notes/log copy`, `rm copy` |
| Run or schedule jobs | `submit verify`, `submit report 30` (delay in seconds), `hold ID`, `release ID`, `cancel ID`, `ls /spool` |
| Archive and search | `backup` replaces the shared tape snapshot on completion. `restore PATH` restores one entry you own. `submit index` rebuilds the path catalog for `find NAME`. |
| Manage workers | `services`, `service spooler stop`, `service spooler start`, `service archive restart`, `config slots 1` |
| Manage the shared partition | `shutdown confirm`, `boot`, `reboot confirm`. Run `submit update` and reboot after completion to unlock `config slots 3` in DOT/OS 1.1. |

Everyone at B1 can read WORK and control OPS services. Only the owner can
change an existing entry or control a submitted job. WORK holds 64 entries of
up to 512 characters each. The spool retains 24 records with up to eight active
jobs and three per operator. The latest 48 system events are available in
`/log/system`. Command replies go only to the requesting operator.

OPS uses mainframe memory and up to a quarter of available transaction
capacity. Boot, shutdown, jobs and I/O run on the hardware clock. Paused
jobs keep their progress across a restart. Stopping OPS leaves the office
available. The normal shared environment survives every Blackout round.

### Building services

The protected **SYSTEM** partition runs five services. Open **System Monitor → Services**
in B1 to inspect them. Operators can see counts and the last elevator route.
Private stops appear as `[REDACTED]` on both legs of a trip. The terminal omits
rider identities, credentials, note contents and announcement text.

Only **Trigger blackout** on the admin dashboard changes service availability.
OPS shutdown, hardware load and other hosted games leave
these services live.

| Service | Normal operation | Operation Blackout |
|---|---|---|
| Whiteboard | Every board shares the latest six posts. | **Queue note** holds up to six new posts. If full, keep your draft until recovery. |
| DotNet | The newest post appears first, alongside the directory, floor counts and awards. | The last published board and a timestamped directory and awards snapshot remain readable. |
| Elevator | The server checks boarding position and dispatches the rider and mount together. | All elevator stops remain available. |
| Access | SYSTEM checks the authenticated profile at entry and authorizes each elevator request. | Sign-in and reconnection stay available. The normal B1 password applies. |
| Announcements | **Send** delivers the host's message to players and updates the tab title for one minute. | **Queue for recovery** holds one message. **Send now** sends an immediate priority message without clearing the queue. |

Queued notes publish in arrival order when service returns. Queued notices get
a full minute from delivery. Checkpoints preserve drafts and the frozen snapshot.

### Operation Blackout

**Trigger blackout** takes priority over every game, even a waiting room or
scored tournament. Players leave unfinished rounds immediately. Hosted players
return to their previous floors. Completed scores stay on the leaderboard and
interrupted games award no coins. Games stay unavailable during the verbal
briefing and the timed round. Once power returns, players can start fresh
games. The elevator and B1 equipment stay powered throughout.

#### Team defense

1. In **Admin → Blackout**, choose an incident or **Random incident**. Start with
   **The Poisoned Release** for an introduction. Press **Trigger blackout**,
   which switches the building to emergency power, freezes DotNet and queues
   board posts. The reception robot and office monitors malfunction. The
   server room lights flicker briefly while its computers stay on backup power.
2. Brief the team verbally and share the B1 password. The game sends no
   announcement. Players can take the elevator to B1 while you speak.
   Press **Start clock** to open sign-in at all DOT-9 terminals and begin
   the full 20 minutes. Every desk shares the same OPS machine, files, equipment,
   incident and action history. Each operator retains a private chat and shell history.
3. Ask TannerCyber what to check first. Type `systemctl status zeus` in Terminal
   and tell TannerCyber whether the B06 booking worker is online or offline. Follow
   up with the results of your checks. TannerCyber has read-only access. Players
   run commands, visit cabinets and make every change. Use `role NAME` to
   identify your responsibility and `incident` to see the team and audit log.
4. Compare the cached monitor with **Live origin**. Press **F2** for Terminal.
   Use the second shell tab for live logs. **Ctrl+C** ends a stream and **q**
   exits the pager. Try the following investigation.

```sh
ls -la /var/log
systemctl status booking-api
grep -i warn /var/log/audit.log
journalctl -u booking-api -f
```

5. Find the unapproved source in the audit log. Run `contain ID` with its
   exact ID. Until contained, changes can recur every 30 seconds. Early
   containment can prevent equipment failures. Pausing intake protects
   equipment during later surges at the cost of availability.
6. Restore affected resources and choose **Verify live**. A successful booking,
   retry and read-back automatically restore HQ and open the shared report.
   Use **Replay** or drag the timeline to review decisions. The score combines
   containment (25), integrity (25), availability (20), recovery (15), investigation
   (10) and coordination (5).
   To stop early, select **End round** in **Admin → Blackout**. This restores
   the office and publishes the team report with progress so far.
   **Cancel blackout** restores the office and discards the round without a report.

**Team defense coins.** Each operator who runs a successful command or changes a
cabinet control earns the same payout. The team earns one objective for each
initially failing service check that passes at the end, one for containing the
source and one for verifying live service. A verified recovery earns 120 coins
per operator. Ending early or running out of time pays the completed fraction,
rounded down. For example, 2 of 5 objectives earn 48 coins each.

One team defense round can award coins per event across all scenarios. Practice,
cancellation and rounds with no objectives completed pay nothing and leave that
opportunity available. Private race prizes and attempts are separate.

| Scenario | Additional investigation |
|---|---|
| The Poisoned Release | Match publisher approval with build compatibility. |
| Ghost Accounts | Inspect the session log and reconcile conflicting receipts. |
| Silent Outage | Compare the cached health feed with B06. |
| Locked Office | Release the archive lock, check the archive service and repair B05. |
| The Insider | Trace a configuration change and check the spooler. |
| Total Blackout | Coordinate release, controller, journal and receipt recovery. |

The shell uses xterm.js and a bounded virtual filesystem. Commands, service names
and flags are a simulated subset. Neither the shell nor TannerCyber has host access.

#### Private recovery race

1. In the dashboard, select **Private recovery race**, choose practice or scored play and press **Trigger blackout**.
   The office dims, DotNet goes offline and whiteboards queue new posts. B1 switches
   to amber emergency lighting. Equipment displays and the elevator cabin stay lit.
   There is no public alert, lobby or teleport. Brief players verbally and share the B1 password.
2. Press **Start clock** while players are upstairs to include the elevator trip
   in the race. You can also wait for the B1 ready count. Anyone already in B1
   stays in place and gets a private room. Sign-in opens when the clock starts.
3. Everyone shares the same 20-minute deadline. Each player signs in and
   investigates their own copy of the incident. The first verified
   recovery wins, and the remaining players can continue. **Add 5 minutes** extends
   everyone's deadline. Individual hints are optional and carry no penalty.
4. **End round** or timeout restores the office. The results appear on each
   operator's active CRT or the next console they open. In a scored race, the
   first player to verify recovery earns a permanent personal unicorn alongside
   their coins. Players who already own a unicorn keep their original one.
   **Cancel blackout** restores services without awarding prizes. A host cannot start
   another hosted game, move players or gather the office while Blackout is active.

The **Static Pressure** score starts with the clock. It builds when a player
signs in, intensifies during hardware repairs, final checks and the last two
minutes, then fades when that player verifies recovery. Use the speaker button
or **M** in the office to mute all game audio, including the music.

The competitor Northstar Digital has introduced a release with an incompatible
mobile response. The cached health report is green while requests are retried.
The booking ledger and affected hardware retain the evidence. Inspect **Event Log**,
**Network**, **System Monitor**, **Jobs**, **Deployments** and **Storage**
or use their DOT/OS equivalents. **Manual** explains the commands and equipment.

| Investigation | Example commands |
|---|---|
| Compare clients | `probe web`, `probe mobile`, `trace \| grep HQ-815` |
| Review capacity | `cloud`, `scale 2`, `queue pause`, `queue replay`, `queue resume` |
| Check releases and monitoring | `releases`, `deploy TAG`, `monitor origin` |
| Recover bookings | `ledger`, `journal restore`, `reconcile ID` |
| Verify service | `verify-live` tests both contracts, delivery, storage, monitoring and a new transaction. |

A verified time is final. Ranked times use the common start and server acceptance
order for millisecond ties. Unfinished entries show progress and earn no coins.
Practice awards no coins. One scored round is available. Placement awards are
100, 70, 50 and 30 for fourth or lower, plus the integer part of 20 times the
fastest time divided by the player's time. The winner earns one additional coin
for 121 total. Disconnecting does not stop the clock. Rejoin on the same profile.

### Swag Box Sprint

Swag Box Sprint opens at the Swag Store counter in first person. Fulfill ten
orders by clicking supply boxes, return an item by clicking it on the desk,
and select **Done · ship order**. Keyboard alternatives are **1–6**, **Backspace**
and **Space**. Results combine item accuracy and a speed bonus.

## Office and controls

Each ride is a permanent prize that only its owner can use.

| Mount | How to earn it |
| --- | --- |
| 🐪 Camel | Reach the water cooler three times in one run of Camel Crossing. |
| 🦄 Unicorn | Be the first to verify recovery in a scored Operation Blackout race. |
| 🦌 Santa’s reindeer | Win a scored Dance-off hosted by an admin. |

Your mount appears beside you. Press **E** nearby or select **Hop on** to
ride it. Use the normal movement controls and take the elevator with your
mount, or choose **Hop off** to park it. Parked mounts stay on that floor
until called. Hop off before starting other activities and put away food
before mounting.

After two minutes without a ride or call, your mount hides. Select **Recall**
on its HUD card to bring it back to your floor. This also works if you left
before the host ended a race. You keep any mounts you earned under earlier rules.

### Floor 9 — Hump Day Disco

Inside the elevator, press **9** on your keyboard to reach the secret disco.
Only public floors appear on the panel and in the directory.
An original funky disco loop plays for everyone on Floor 9, with the groove
aligned to the shared server clock. It stops when you leave the floor or office,
and pauses while the tab is hidden. Rejoining picks up the current beat. If the
browser restores you directly into the disco, click or press a key to enable audio.

For an office-wide round, select **Prepare Dance-off** under **/admin → Group games**.
Everyone eligible leaves their current activity and gets a spot on the lit floor.
Select **Start game** to begin the shared countdown. Players join automatically.
When the routine finishes or you select **End Dance-off**, everyone returns to
their previous floor with the final standings.

Under **/admin → Group games → Dance-off**, **Allow player-started Dance-offs**
is on by default. Turning it off cancels any active local round without scoring
and hides the invitation on Floor 9. Admin-hosted rounds remain available.

For a local round, choose **Start dance-off** on Floor 9 to open a 10-second
joining window for everyone in the room. Join on foot with empty hands.
Leaving the floor or disconnecting forfeits a local round.

In either mode, match the arrow cues with the arrow keys or on-screen buttons
for a roughly 25-second rhythm round.
The compact controls sit beneath a framed view of your whole dancer. Each press
performs a shared move: **← Shuffle**, **↓ Dip**, **↑ Disco point**, **→ Spin**.
Off-beat presses still animate; matching the cue on time earns points.
Coworkers see the dancers and live leaderboard. The server awards points for
accuracy. The winner wears a shared golden disco crown for two minutes, including
when visiting other floors. Only a **scored admin-hosted Dance-off** awards
Santa’s reindeer. Local and hosted rounds share two scoring slots. At least
two dancers must attempt cues and someone must score for a round to count.

### Getting around

Four floors offer project desks, reception, sleep capsules, the Swag Store, conference
space, a lounge and a basement server room. Use the elevator to travel.
At reception, choose **Meet DOT-01** and **Game tip** for ideas on what to play.
Press **Q** to open the radial emote wheel. Click or tap a
wedge to send, use arrow keys to browse and Enter
to select, or press **1–8** to send directly. **Q**, **Esc**, or clicking outside
the wedges closes the wheel. Only the eight emoji wedges are visible; the
backdrop and open center stay clear, so the office remains visible.

| Action | Desktop | Mobile |
| --- | --- | --- |
| Walk | WASD / arrow keys | Virtual joystick |
| Orbit camera | Drag | Drag |
| Zoom | Mouse wheel | Pinch |
| Interact | E / click prompt | Action button |
| Open emotes | Q | Requires a keyboard |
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

DotNet is the office intranet with a searchable coworker directory, four
public floor listings and announcements from the shared whiteboard.
See [Building services](#building-services) for the Blackout and recovery flow.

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

Avatar creation has four tabs. **Look** contains your name, body shape, skin tone,
hair, facial hair, glasses and earrings. Choose **Shape A**, **Shape B** or **Shape C**
to preview different proportions with the same outfit. Shape A keeps the original
proportions. Updated presets refresh untouched settings and keep personal edits.
**Tops** includes everyday shirts and jackets,
Christmas sweaters, Halloween tops, and their color options. **Bottoms** contains
pants, skirts and footwear. **Accessories** includes headphones, everyday hats,
a Santa hat, and Halloween hats. First entry uses
the employee's prepared look. Edits are remembered per employee in this browser,
and **Reset my look** restores that employee's preset. Newcomers using `dot10`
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

### Rehearsing a team event

Use an empty local office for the rehearsal. The tests add guests, change peak
attendance and use host controls. For a disposable database, build the client,
then run `npm run dev:server -- --persist-to "$(mktemp -d)"` and
`npm run dev:client` in separate terminals. Run these checks one at a time.

To check the unicorn prize, run
`BLACKOUT_SCORED=1 npx playwright test tests/mainframe.e2e.ts -g "Operation Blackout isolates operators"`
with a fresh disposable database. This uses the event's one scored recovery
race. The same test runs in practice mode by default.

Use a fresh disposable database for each team defense payout check. Run
`BLACKOUT_DEFENSE_SCORED=partial npx playwright test tests/mainframe.e2e.ts -g "Team defense awards partial"`
for an early finish and
`BLACKOUT_DEFENSE_SCORED=verified npx playwright test tests/mainframe.e2e.ts -g "Team defense keeps TannerCyber"`
for a verified recovery. Both tests use practice mode by default.

```bash
npm run test:e2e -- tests/crowd.e2e.ts
node scripts/load-test.mjs --players 24 --hz 10 --seconds 180
```

The Playwright rehearsal uses one rendered office and 19 independent browser
clients. It checks a shared sign-in burst, held replies, reconnects, game
updates and results. The walking test reports ping times, traffic per player,
position corrections and socket failures. Look for all guests connected,
roughly 10 moves per second per guest and no corrections or failed sockets.

Local ping times exclude the venue network. Before the event, run the walking
test from the venue with `--url` pointing at a separate preview deployment.
Try a practice round on the presenting laptop with screen sharing on.

For a 20-person demo, keep the game visible and put `/admin` on a second
screen or device. Switching tabs marks your player away.

1. Let everyone sign in and load the office. Check **Online now** in the
   dashboard. Use **Players → Gather everyone at reception** for a group wave.
2. Under **Group games**, check **Start hosted games as practice** and open
   **Basketball Shootout**. Everyone gets five shots in one minute. Uncheck
   practice before the first scored round.
3. For a race, start **Group RC race**. For a talking game, choose
   **The Long Table**. Stop sharing the player screen for cards so the
   speaker's private draw stays secret.

If a round gets stuck, end it from **Group games** and gather everyone again.

## Game Lab

The dev-only Game Lab mounts one real station activity in a stripped Three.js
scene with a fixed 60 Hz clock. It needs no office or login; pure-client games
need no server.

```bash
npm run dev:client
open 'http://localhost:5173/lab.html?game=firewall-floor&seed=7'
```

Firewall Floor is available only in the Game Lab.

Supported games are `cup-catch`, `coffee-pour`, `sticker-flick`,
`firewall-floor`, and `swag-sprint`. Swag Box Sprint needs a live server for
full state. `seed` makes shuffles and routes deterministic. `window.__lab`
exposes `state()`, `pause()`, `resume()`, `run(seconds)`, `tick(ms)`,
`press(key)`, `primary()`, `pointer()`, `render()`, `camera` and `activity` for
Playwright. `npm run test:lab` runs the lab specs. `lab.html` is not part of the
production build; `npm run check:prod` enforces that.

## Art

Environment geometry and avatars are procedural low-poly meshes. The external
RC car model is public domain from Poly Pizza. Role portraits, material
textures and card artwork are committed as optimized runtime assets under
`client/public/assets` and `client/public/cards/game`, with prompts and
licensing notes in [art/prompts.md](art/prompts.md). Role portraits remain
available for player avatars; no computer-controlled characters are spawned.

Built with Three.js, React, TypeScript, Vite, Zustand, Cloudflare Workers,
Durable Objects and Playwright.
