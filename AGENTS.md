# Repository instructions

Verify behavior with Playwright, the Game Lab and the real browser. Unit tests
are allowed only for pure logic; see below.

## Verification

- Run `npm run test:fast` first (typecheck + pure logic + Game Lab). Add or
  update a Playwright spec for the behavior you changed; run that spec while
  iterating. Run `npm run test:e2e` before shipping. The full office suite is
  slower than the lab because it boots the WebGL office. Some legacy specs still
  use the pre-access-code join flow; update the spec you touch rather than
  assuming the whole suite is green.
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
scene. No coverage target. Run `npm run test:unit` for touched modules.
