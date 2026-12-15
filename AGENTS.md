# Repository instructions

Choose the checks below that match the change. Unit tests are allowed only
for pure logic.

## Verification

- Run only the tests that cover behavior the change could reasonably break.
  Include affected callers of shared code. Run a full suite such as
  `npm run test:fast` or `npm run test:e2e` only when the change could affect
  the whole suite or the user requests it.
- Add or update a Playwright spec for changed behavior. Target the relevant
  cases by file and test name, for example
  `npx playwright test tests/lab.e2e.ts -g "Sticker Flick"`.
  Some legacy specs still use the pre-access-code join flow. Update the spec
  you touch.
- Use the Game Lab for station-game mechanics and timers:
  `http://localhost:5173/lab.html?game=<id>`. It runs the real activity without
  the office, login, server or real-time clock. The lab is a separate dev entry;
  never import it from the main app. `npm run check:prod` fails if it leaks into
  `client/dist`.
- Use the real browser for integration, layout, art and anything a spec can't
  assert. Screenshots are for seeing, not steering: take one when you need to
  see an obstacle, a visual change or a failure.
- Walk the real route only when movement, collision, prompts or office
  integration are what changed. Otherwise use the lab or the position-polling
  helpers in `tests/computerHelpers.ts`.
- Don't wait out timers. End rounds with the admin actions or run the lab on a
  fixed timestep. Assert the opening and final state.
- Use `net.latest`, `useGame.getState()` and `/api/admin/state` as the source
  of truth; use the HUD only when the HUD is what changed.
- Keep tests deterministic: seed random state and never `waitForTimeout` for a
  game outcome.
- End anything you start, close your tabs, and keep test artifacts out of the
  repo.

## Unit tests

Unit tests are allowed only for pure logic in `shared/**` and `server/src/**`
that has no DOM, Three.js, network, storage or real timers. Inject `now` and
plain data; do not mock modules. Do not unit-test React, rendering or the office
scene. No coverage target. Run relevant test files directly, for example
`npx tsx --test shared/rcRace.test.ts`.
