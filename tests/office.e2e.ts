import { expect, test, type Page } from "@playwright/test";
import * as THREE from "three";
import { EMPLOYEES } from "../server/src/employees";
import { ACTIVITY_MOUNTS } from "../shared/soloGames";
import { SWAG_CATALOG, SWAG_SPRINT } from "../shared/swagSprint";

test.afterEach(async ({ page }) => {
  await page.request.post("/api/leave");
});

async function openAvatarEditor(page: Page, name: string) {
  await page.getByRole("textbox", { name: "Access code" }).fill("dot18");
  await page.getByRole("button", { name: "Enter office", exact: true }).click();
  await page.getByRole("textbox", { name: "Your first name" }).fill(name);
}

async function holdUntil(page: Page, key: string, condition: () => Promise<unknown>) {
  await page.keyboard.down(key);
  try {
    await condition();
  } finally {
    await page.keyboard.up(key);
  }
}

async function walkToCoordinate(page: Page, floor: number, key: string, axis: "x" | "y", limit: number, increasing: boolean) {
  const reachedCoordinate = () => page.evaluate(async ({ floor, axis, limit, increasing }) => {
    const moduleUrl = performance.getEntriesByType("resource")
      .find(({ name }) => new URL(name).pathname === "/src/game/net.ts")?.name;
    if (!moduleUrl) return false;
    const { net } = await import(moduleUrl);
    const player = net.latest?.players.find((entry: { id: string }) => entry.id === net.selfId);
    return player?.floor === floor && (increasing ? player[axis] >= limit : player[axis] <= limit);
  }, { floor, axis, limit, increasing });
  await holdUntil(page, key, () => expect.poll(reachedCoordinate, { timeout: 8_000, intervals: [30] }).toBe(true));
}

async function openDirectoryAtReception(page: Page) {
  await page.bringToFront();
  const x = await page.evaluate(async () => {
    const { net } = await import("/src/game/net.ts");
    return net.latest.players.find((player: { id: string }) => player.id === net.selfId).x;
  });
  if (x < 0.3 || x > 2) await walkToCoordinate(page, 1, x < 0.3 ? "d" : "a", "x", 1, x < 0.3);
  await page.getByRole("button", { name: /Meet DOT-01/ }).click();
  await page.getByRole("button", { name: "Find coworkers" }).click();
}

test("a visitor can join, emote without chat and exit through the confirmation", async ({ page }) => {
  const name = `E2E${Date.now().toString(36).slice(-4)}`;

  await page.goto("/");
  await expect(page).toHaveTitle("This Dot HQ");
  await expect(page.getByRole("heading", { name: "This Dot HQ" })).toBeVisible();
  await expect(page.getByRole("main").getByRole("button")).toHaveCount(1);
  await expect(page.getByRole("textbox", { name: "Your name" })).toHaveCount(0);
  await expect(page.locator(".scene-name.is-npc")).toHaveCount(0);

  await openAvatarEditor(page, name);
  await expect(page.getByRole("heading", { name: "Your avatar" })).toBeVisible();
  await expect(page.locator(".hud")).toHaveCount(0);
  await page.getByRole("button", { name: "Enter the office" }).click();

  await expect(page.locator(".hud")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".loading-screen")).toHaveCount(0, { timeout: 25_000 });
  await expect(page.locator(".scene-layer canvas")).toBeVisible();
  await expect(page.getByRole("meter", { name: "Energy" })).toHaveCount(0);
  await expect(page.locator(".clock-display")).toHaveCount(0);
  await expect(page.getByText("Commission", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Chat", exact: true })).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("textbox", { name: "Chat message" })).toHaveCount(0);
  await expect(page.locator(".chat-panel")).toHaveCount(0);

  await page.keyboard.press("q");
  await expect(page.locator(".emote-panel")).toBeVisible();
  await page.getByRole("button", { name: /Wave/ }).click();
  await expect(page.locator(".emote-panel")).toHaveCount(0);

  const controls = page.getByRole("toolbar", { name: "Office controls" });
  await expect(controls.getByRole("button", { name: "Game menu" })).toHaveCount(0);
  const exit = controls.getByRole("button", { name: "Exit", exact: true });
  const confirm = page.getByRole("dialog", { name: "Leave the office", exact: true });
  await exit.click();
  await expect(confirm.getByRole("button", { name: "Stay" })).toBeFocused();
  await expect(confirm.getByRole("button")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(confirm).toHaveCount(0);
  await expect(exit).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(confirm).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(confirm).toHaveCount(0);
  await exit.click();
  await confirm.getByRole("button", { name: "Leave office", exact: true }).click();
  await expect(page.getByRole("heading", { name: "This Dot HQ" })).toBeVisible();
});

test("the shared event has no workday, paid jobs, or payday", async ({ page }) => {
  await page.goto("/");
  await openAvatarEditor(page, "OfficeVisitor");
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toHaveText("OfficeVisitor");
  await expect(page.getByRole("button", { name: "Chat", exact: true })).toHaveCount(0);
  await expect(page.getByRole("meter", { name: "Energy" })).toHaveCount(0);
  await expect(page.locator(".clock-display, .scene-task-icon, .payday-card")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Projects", exact: true })).toHaveCount(0);

  await openDirectoryAtReception(page);
  await expect(page.locator(".roster-row").filter({ hasText: "OfficeVisitor" })).toContainText("Floor 1");
  await expect(page.locator(".roster-earned, .roster-jobs, .mini-energy")).toHaveCount(0);
  await page.getByRole("button", { name: "Close directory" }).click();

  await walkToCoordinate(page, 1, "d", "x", 8.8, true);
  await expect(page.getByRole("button", { name: /Recover the failing build/ })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Build recovery minigame" })).toHaveCount(0);
});

test("the card table requires walking up to it on Floor 3", async ({ page }) => {
  await page.goto("/");
  await openAvatarEditor(page, "CardVisitor");
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toHaveText("CardVisitor");

  const tryRemoteSeat = () => page.evaluate(async () => {
    const { net } = await import("/src/game/net.ts");
    const { bus } = await import("/src/game/bus.ts");
    return new Promise((resolve) => {
      const off = bus.on("interact:rejected", (reply: { stationId: string }) => {
        if (reply.stationId !== "card-table") return;
        off();
        resolve(reply);
      });
      net.interact("card-table");
    });
  });
  expect(await tryRemoteSeat()).toMatchObject({ floor: 1, seatId: "", reason: "too-far" });
  const elevator = page.getByRole("button", { name: /Use the elevator/ });
  await holdUntil(page, "d", () => expect(elevator).toBeVisible());
  await elevator.click();
  await page.getByRole("button", { name: /Floor 3/ }).click();
  await expect(page.locator(".floor-status")).toContainText("3F");
  expect(await tryRemoteSeat()).toMatchObject({ floor: 3, seatId: "", reason: "too-far" });

  await walkToCoordinate(page, 3, "a", "x", 5, false);
  await walkToCoordinate(page, 3, "w", "y", 0, false);
  await walkToCoordinate(page, 3, "a", "x", 0.3, false);
  const sit = page.getByRole("button", { name: /Sit at the card table/ });
  await holdUntil(page, "w", () => expect(sit).toBeVisible());
  await sit.click();
  await expect(page.getByText("Shared office table")).toBeVisible();
  await page.getByRole("button", { name: /Stand up/ }).click();
  await expect(page.getByRole("button", { name: "Exit", exact: true })).toBeVisible();
});

test("Swag Store fulfills ten first-person orders and scores accuracy and time", async ({ page }) => {
  await page.goto("/");
  await openAvatarEditor(page, "SwagVisitor");
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toHaveText("SwagVisitor");
  const elevator = page.getByRole("button", { name: /Use the elevator/ });
  await holdUntil(page, "d", () => expect(elevator).toBeVisible());
  await elevator.click();
  await page.getByRole("button", { name: /Floor 2/ }).click();
  await expect(page.getByRole("dialog", { name: "Elevator" })).toHaveCount(0);
  await expect(page.locator(".floor-status")).toHaveText("2F Team Rooms");
  await walkToCoordinate(page, 2, "a", "x", 6.35, false);
  await walkToCoordinate(page, 2, "w", "y", -1.2, false);
  await walkToCoordinate(page, 2, "d", "x", 7.9, true);

  const play = page.getByRole("button", { name: /Play Swag Box Sprint/ });
  await holdUntil(page, "w", () => expect(play).toBeVisible());
  await play.click();
  const game = page.getByRole("region", { name: "Swag Box Sprint" });
  const ticket = game.getByRole("complementary", { name: "Current order" });
  const done = game.getByRole("button", { name: "Done · ship order" });
  const desk = (count: number) => ticket.getByText(`On desk: ${count} / 6`, { exact: true });
  await expect(game).toBeFocused();
  await expect(ticket.getByText("ORDER 1 / 10", { exact: true })).toBeVisible();
  await expect(page.locator(".scene-name.is-local")).toBeHidden();
  await expect(game.getByLabel("Score")).toHaveText("0 pts");

  // Project points on the real props, then use normal pointer input to pick and return.
  const clickProp = async (x: number, y: number, z: number) => {
    const bounds = await page.locator(".scene-layer canvas").boundingBox();
    if (!bounds) throw new Error("Missing 3D canvas");
    const mount = ACTIVITY_MOUNTS["swag-sprint"];
    const camera = new THREE.PerspectiveCamera(42, bounds.width / bounds.height, 0.1, 90);
    camera.position.set(...mount.eye!);
    camera.lookAt(new THREE.Vector3(...mount.focus!));
    camera.zoom = Math.min(1, camera.aspect / (mount.framingAspect ?? 1.12));
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    const point = new THREE.Vector3(x, y, z).project(camera);
    await page.mouse.click(bounds.x + (point.x + 1) * bounds.width / 2,
      bounds.y + (1 - point.y) * bounds.height / 2);
  };
  await clickProp(-0.50, 0.08, -0.17);
  await expect(desk(1)).toBeVisible();
  await clickProp(-0.50, 0.09, 0.15);
  await expect(desk(0)).toBeVisible();
  for (let index = 0; index < 7; index++) await page.keyboard.press("1");
  await expect(desk(6)).toBeVisible();
  await expect(game.getByText("Desk full · return an item before adding another.")).toBeVisible();
  for (let index = 0; index < 6; index++) await page.keyboard.press("Backspace");
  await expect(desk(0)).toBeVisible();

  let expectedCorrect = 0, expectedExtra = 0, expectedMissing = 0;
  const recipients = new Set<string>();
  for (let order = 0; order < 10; order++) {
    await expect(ticket.getByText(`ORDER ${order + 1} / 10`, { exact: true })).toBeVisible();
    recipients.add(await ticket.getByRole("heading").innerText());
    const requested = (await ticket.getByRole("listitem").allTextContents()).flatMap((text) => {
      const id = SWAG_CATALOG.findIndex((item) => text.includes(item.name));
      const quantity = Number(text.match(/×(\d+)/)?.[1]);
      expect(id).toBeGreaterThanOrEqual(0);
      return Array.from({ length: quantity }, () => id);
    });
    // Order one misses a requested item and includes a duplicate beyond its quantity.
    const packed = order === 0 ? [...requested.slice(0, -1), requested[0]] : requested;
    expectedCorrect += order === 0 ? requested.length - 1 : requested.length;
    expectedExtra += order === 0 ? 1 : 0;
    expectedMissing += order === 0 ? 1 : 0;
    for (const id of packed) await page.keyboard.press(String(id + 1));
    await expect(desk(packed.length)).toBeVisible();
    if (order === 0) await page.screenshot({ path: "test-results/swag-packing-desktop.png" });
    // Both the physical Done button and the HUD action ship to the next person.
    if (order === 0) await clickProp(0.45, 0.264, -0.194);
    else await done.click();
    if (order < 9) await expect(desk(0)).toBeVisible();
  }
  expect(recipients.size).toBe(10);
  const results = game.getByRole("region", { name: "Shipping results" });
  const value = (label: string) => results.locator("dl div").filter({ has: page.getByText(label, { exact: true }) }).locator("dd");
  const totalRequired = SWAG_SPRINT.orderSizes.reduce<number>((total, count) => total + count, 0);
  await expect(game.getByRole("heading", { name: "All 10 orders shipped" })).toBeVisible();
  await expect(value("Correct items")).toHaveText(`${expectedCorrect} / ${totalRequired}`);
  await expect(value("Missing items")).toHaveText(String(expectedMissing));
  await expect(value("Extra items")).toHaveText(String(expectedExtra));
  await expect(value("Perfect orders")).toHaveText("9 / 10");
  const itemPoints = expectedCorrect * 100 - expectedExtra * 50;
  await expect(value("Item points")).toHaveText(String(itemPoints));
  const elapsedText = await results.locator(".swag-result-headline span").innerText();
  const [minutes, seconds] = elapsedText.replace(" total time", "").split(":").map(Number);
  const elapsed = minutes * 60 + seconds;
  const speedBonus = Number((await value("Speed bonus").innerText()).replace("+", ""));
  expect(speedBonus).toBeGreaterThan(0);
  expect(Math.abs(speedBonus - Math.round(2000 * expectedCorrect / (totalRequired + expectedExtra) / (1 + elapsed / 60)))).toBeLessThanOrEqual(3);
  await expect(game.getByLabel("Score")).toHaveText(`${itemPoints + speedBonus} pts`);
  await page.screenshot({ path: "test-results/swag-results-desktop.png" });
  const frozenTime = await results.locator(".swag-result-headline span").innerText();
  await page.waitForTimeout(250);
  await expect(results.locator(".swag-result-headline span")).toHaveText(frozenTime);

  await game.getByRole("button", { name: "Play again" }).click();
  await expect(game.getByLabel("Score")).toHaveText("0 pts");
  await expect(ticket.getByText("ORDER 1 / 10", { exact: true })).toBeVisible();
  await expect(desk(0)).toBeVisible();
  // Empty orders are allowed, but earn neither item points nor a speed bonus.
  for (let index = 0; index < 10; index++) await done.click();
  await expect(value("Correct items")).toHaveText(`0 / ${totalRequired}`);
  await expect(value("Missing items")).toHaveText(String(totalRequired));
  await expect(value("Speed bonus")).toHaveText("+0");
  await expect(game.getByLabel("Score")).toHaveText("0 pts");

  await game.getByRole("button", { name: "Play again" }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  // CSS resizes before the renderer. Wait for its drawing buffer and the
  // next station frame to apply the portrait camera zoom before picking.
  await expect(page.locator(".scene-layer canvas")).toHaveJSProperty("width", 390);
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await clickProp(-0.50, 0.08, -0.17);
  await expect(desk(1)).toBeVisible();
  await page.screenshot({ path: "test-results/swag-packing-mobile.png" });
  await clickProp(-0.50, 0.09, 0.15);
  await expect(desk(0)).toBeVisible();
  await game.getByRole("button", { name: "Exit" }).click();
  await expect(game).toHaveCount(0);
  await expect(page.locator(".scene-name.is-local")).toBeVisible();
  await expect(play).toBeVisible();
});

test("an event player can aim, finish a basketball round, and return to the office", async ({ page }) => {
  await page.goto("/");
  await openAvatarEditor(page, "BasketballPlayer");
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toBeVisible();
  const elevator = page.getByRole("button", { name: /Use the elevator/ });
  await holdUntil(page, "d", () => expect(elevator).toBeVisible());
  await elevator.click();
  await page.getByRole("button", { name: /Floor 3/ }).click();
  await expect(page.getByRole("dialog", { name: "Elevator" })).toHaveCount(0);
  await expect(page.locator(".floor-status")).toHaveText("3F Conference & Lounge");
  await walkToCoordinate(page, 3, "a", "x", 7.2, false);

  const play = page.getByRole("button", { name: /Play basketball/ });
  await holdUntil(page, "w", () => expect(play).toBeVisible());
  await play.click();
  const court = page.getByRole("region", { name: "Basketball" });
  const shoot = court.getByRole("button", { name: "Shoot" });
  const score = court.getByLabel("Baskets");
  await expect(court).toBeFocused();
  await expect(page.getByRole("button", { name: "Event games" })).toHaveCount(0);
  await expect(page.locator(".scene-name.is-local")).toBeHidden();
  await expect(score).toHaveText("0 / 5");

  await page.keyboard.press("Space");
  await expect(court.getByText("Miss", { exact: true })).toBeVisible();
  await page.mouse.move(850, 490);
  await page.mouse.down();
  await page.mouse.move(821, 490);
  await page.mouse.up();
  await shoot.click();
  await expect(court.getByText("Basket!", { exact: true })).toBeVisible();
  await expect(score).toHaveText("1 / 5");

  for (let attempt = 3; attempt <= 5; attempt++) {
    await shoot.click();
    await expect(court.getByRole("img", { name: `${attempt} of 5 shots taken` })).toBeVisible();
  }
  await expect(court.getByRole("button", { name: "Play again" })).toBeFocused();
  await expect(court.getByRole("button", { name: "Back to office" })).toBeVisible();
  await expect(court.getByRole("button", { name: "Exit" })).toHaveCount(0);
  await page.keyboard.press("Space");
  await expect(score).toHaveText("0 / 5");
  await expect(shoot).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(court).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Exit", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Event games" })).toHaveCount(0);
  await expect(page.locator(".scene-name.is-local")).toBeVisible();
  await expect(play).toBeVisible();
});

for (const mode of ["event"] as const) {
  test(`Coffee Corner Pour-Off plays at the coffee cart in the shared ${mode} office`, async ({ page }) => {
    await page.goto("/");
    await openAvatarEditor(page, "CoffeePlayer");
    await page.getByRole("button", { name: "Enter the office" }).click();
    await expect(page.locator(".scene-name.is-local")).toBeVisible();
    await walkToCoordinate(page, 1, "d", "x", 7.3, true);
    await walkToCoordinate(page, 1, "w", "y", 5.2, false);

    const play = page.getByRole("button", { name: /Play Coffee Corner Pour-Off/ });
    await expect(play).toBeVisible();
    await expect(page.getByRole("button", { name: /Pour a coffee/ })).toHaveCount(0);
    await play.click();

    const coffee = page.getByRole("region", { name: "Coffee Corner Pour-Off" });
    const serve = coffee.getByRole("button", { name: "Serve latte" });
    await expect(coffee).toBeFocused();
    await expect(coffee.getByText("Heart · 1 / 3")).toBeVisible();
    await expect(coffee.getByLabel("Score")).toHaveText("0%");
    await expect(serve).toBeDisabled();

    for (const next of ["Leaf · 2 / 3", "This Dot · 3 / 3", "Three lattes served"]) {
      await page.mouse.move(800, 450);
      await page.mouse.down();
      await page.mouse.move(830, 455, { steps: 8 });
      await page.mouse.up();
      await expect(serve).toBeEnabled();
      await serve.click();
      await expect(coffee.getByText(next, { exact: true })).toBeVisible();
    }

    await expect(coffee.getByLabel("Score")).toHaveText(/\d+ \/ 300/);
    await coffee.getByRole("button", { name: "Play again" }).click();
    await expect(coffee.getByText("Heart · 1 / 3")).toBeVisible();
    await expect(serve).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(coffee).toHaveCount(0);
    await expect(page.locator(".scene-name.is-local")).toBeVisible();
    await expect(play).toBeVisible();
  });
}

test("Cup Catch scores drops, loses hearts on misses, and restarts at the cooler", async ({ page }) => {
  await page.goto("/");
  await openAvatarEditor(page, "CupCatcher");
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toBeVisible();
  await walkToCoordinate(page, 1, "d", "x", 4.43, true);
  const play = page.getByRole("button", { name: /Play Water Cooler Cup Catch/ });
  await holdUntil(page, "w", () => expect(play).toBeVisible());
  await play.click();

  const cooler = page.getByRole("region", { name: "Water Cooler Cup Catch" });
  const score = cooler.getByLabel("Score");
  const hearts = (remaining: number) => cooler.getByRole("img", { name: `${remaining} of 3 hearts remaining` });
  await expect(hearts(3)).toBeVisible();
  await expect(score).toHaveText("1");
  await page.keyboard.press("ArrowLeft");
  await expect(score).toHaveText("2");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(score).toHaveText("3");
  await expect(hearts(3)).toBeVisible();

  await expect(hearts(2)).toBeVisible();
  await expect(hearts(1)).toBeVisible();
  await expect(cooler.getByText("Game over")).toBeVisible();
  await expect(hearts(0)).toBeVisible();
  await cooler.getByRole("button", { name: "Play again" }).click();
  await expect(score).toHaveText("0");
  await expect(hearts(3)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(cooler).toHaveCount(0);
  await expect(play).toBeVisible();
});

test("Office RC Grand Prix races around the office floor", async ({ page }) => {
  await page.goto("/");
  await openAvatarEditor(page, "RaceDriver");
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toBeVisible();
  await walkToCoordinate(page, 1, "d", "x", 4.43, true);
  await walkToCoordinate(page, 1, "w", "y", -1.02, false);

  const play = page.getByRole("button", { name: /Play Office RC Grand Prix/ });
  await holdUntil(page, "a", () => expect(play).toBeVisible());
  await play.click();
  const track = page.getByRole("region", { name: "Office RC Grand Prix" });
  await expect(track).toBeVisible();
  await expect(page.locator(".scene-name.is-local")).toBeHidden();
  await expect(page.locator(".scene-layer canvas")).toBeVisible();
  await expect(page.getByRole("button", { name: "Run program" })).toHaveCount(0);
  await expect(track.getByText(/Lap 1 \/ 3/)).toBeVisible();
  const countdown = track.locator(".activity-countdown");
  await expect(countdown).toHaveText(/^[321]$/);
  const time = track.getByLabel("Score");
  await expect(time).toHaveText("0:00.0");
  await holdUntil(page, "w", () => expect(time).toHaveText(/0:0[1-9]\.\d/, { timeout: 8_000 }));
  await expect(countdown).toHaveCount(0);
  await expect(track.getByText(/Next: North aisle/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(track).toHaveCount(0);
  await expect(page.locator(".scene-name.is-local")).toBeVisible();
});

test("Desk Golf opens from the lounge and returns to the office after a putt", async ({ page }) => {
  await page.goto("/");
  await openAvatarEditor(page, "Golfer");
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toBeVisible();
  const elevator = page.getByRole("button", { name: /Use the elevator/ });
  await holdUntil(page, "d", () => expect(elevator).toBeVisible());
  await elevator.click();
  await page.getByRole("button", { name: /Floor 3/ }).click();
  await expect(page.getByRole("dialog", { name: "Elevator" })).toHaveCount(0);
  await expect(page.locator(".floor-status")).toHaveText("3F Conference & Lounge");
  await expect(elevator).toBeVisible();
  await walkToCoordinate(page, 3, "a", "x", 5.05, false);

  const play = page.getByRole("button", { name: /Play Desk Golf/ });
  await holdUntil(page, "w", () => expect(play).toBeVisible());
  await play.click();
  const golf = page.getByRole("region", { name: "Desk Golf" });
  await expect(golf).toBeFocused();
  await expect(page.locator(".scene-name.is-local")).toBeHidden();
  for (let step = 0; step < 3; step++) await page.keyboard.press("ArrowRight");
  await expect(golf.getByRole("slider")).toHaveCount(0);
  const meter = golf.getByRole("meter", { name: "Power" });
  const putt = golf.getByRole("button", { name: "Putt" });
  await putt.hover();
  await page.mouse.down();
  await expect(meter).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await page.mouse.up();
  await expect(meter).toHaveCount(0);
  await expect(golf.getByText("0 strokes")).toBeVisible();

  await page.keyboard.down("Space");
  await page.waitForFunction(() => Number(document.querySelector('[role="meter"][aria-label="Power"]')?.getAttribute("aria-valuenow")) >= 52);
  await page.keyboard.up("Space");
  await expect(golf.getByText("Sunk!", { exact: true })).toBeVisible();
  await expect(golf.getByRole("button", { name: "Next hole" })).toBeFocused();
  await page.keyboard.press("Space");
  await expect(golf.getByLabel("Current hole")).toHaveText("2 / 5");
  await putt.click();
  await expect(golf.getByText("1 stroke")).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(golf).toHaveCount(0);
  await expect(page.locator(".scene-name.is-local")).toBeVisible();
});

test("a refreshed employee look keeps personal clothing choices until reset", async ({ page }) => {
  const profile = EMPLOYEES.find(({ id }) => id === "tracy")!;
  await page.goto("/");
  // A draft saved before shapes were available, with a custom pair of jeans.
  await page.evaluate(() => {
    localStorage.setItem("clockedIn.employee.tracy", JSON.stringify({
      appearance: { skin: "beige", hairStyle: "longStraight", hairColor: "black",
        outfit: "navy", glasses: false, bottoms: "jeans" },
    }));
  });
  await page.getByRole("textbox", { name: "Access code" }).fill(profile.firstName + profile.birthdayDay);
  await page.getByRole("button", { name: "Enter office", exact: true }).click();
  const shape = page.getByRole("radio", { name: "Shape B" });
  await expect(shape).toBeChecked();
  await page.getByRole("radio", { name: "Shape A" }).check();
  await page.getByRole("tab", { name: "Bottoms" }).click();
  const bottoms = page.getByRole("combobox", { name: "Bottoms", exact: true });
  await expect(bottoms).toHaveValue("jeans");
  await page.getByRole("button", { name: "Reset my look" }).click();
  await expect(bottoms).toHaveValue("skirt");
  await page.getByRole("tab", { name: "Look" }).click();
  await expect(shape).toBeChecked();
});

test("Shape C presets update untouched looks and respect a saved shape until reset", async ({ page }) => {
  await page.goto("/");
  for (const id of ["elliott", "brandon", "daniel"]) {
    const profile = EMPLOYEES.find(employee => employee.id === id)!;
    // Cover a first visit, a legacy draft, and a deliberate switch from A to B.
    if (id !== "elliott") {
      await page.evaluate(({ id, appearance }) => {
        const previous = { ...appearance, bodyShape: "a" };
        const saved = id === "brandon" ? { appearance: previous }
          : { appearance: { ...previous, bodyShape: "b" }, presetAppearance: previous };
        localStorage.setItem(`clockedIn.employee.${id}`, JSON.stringify(saved));
      }, { id, appearance: profile.appearance });
    }
    await page.getByRole("textbox", { name: "Access code" }).fill(profile.firstName + profile.birthdayDay);
    await page.getByRole("button", { name: "Enter office", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Your first name" })).toHaveValue(profile.firstName);
    if (id === "daniel") {
      await expect(page.getByRole("radio", { name: "Shape B" })).toBeChecked();
      await page.getByRole("button", { name: "Reset my look" }).click();
    }
    await expect(page.getByRole("radio", { name: "Shape C" })).toBeChecked();
    await page.getByRole("button", { name: "Back" }).click();
  }
});

test("a custom avatar is visible to coworkers in the shared event", async ({ page, browser }) => {
  const name = "CustomCoworker";
  await page.goto("/");
  const lobbyUrl = page.url();
  await openAvatarEditor(page, name);
  await expect(page.locator(".avatar-preview canvas")).toBeVisible();
  await page.getByRole("button", { name: "Randomize" }).click();
  const shapes = page.getByRole("group", { name: "Body shape" });
  await expect(shapes.getByRole("radio")).toHaveCount(3);
  await shapes.getByRole("radio", { name: "Shape A" }).check();
  await shapes.getByRole("radio", { name: "Shape B" }).check();
  await page.keyboard.press("ArrowRight");
  const selectedShape = shapes.getByRole("radio", { name: "Shape C" });
  await expect(selectedShape).toBeChecked();
  await page.getByRole("combobox", { name: "Hair style" }).selectOption("curlyLong");
  await page.getByRole("checkbox", { name: "Glasses" }).check();
  await page.getByRole("checkbox", { name: "Earrings" }).check();
  await page.getByRole("combobox", { name: "Facial hair" }).selectOption("mustache");
  await page.getByRole("tab", { name: "Tops" }).click();
  await page.getByRole("combobox", { name: "Top style" }).selectOption("jacket");
  await page.getByRole("tab", { name: "Bottoms" }).click();
  await page.getByRole("combobox", { name: "Bottoms", exact: true }).selectOption("skirt");
  await page.getByRole("group", { name: "Bottoms color" }).getByRole("button", { name: "Sand" }).click();
  await page.getByRole("group", { name: "Shoe color" }).getByRole("button", { name: "Cream" }).click();
  await page.getByRole("tab", { name: "Accessories" }).click();
  await page.getByRole("combobox", { name: "Accessory" }).selectOption("headphones");
  await page.getByRole("tab", { name: "Tops" }).click();
  const outfit = page.getByRole("group", { name: "Outfit color" }).getByRole("button", { name: "Coral" });
  await outfit.click();
  await expect(outfit).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Back" }).click();
  await openAvatarEditor(page, name);
  await page.getByRole("tab", { name: "Tops" }).click();
  await expect(outfit).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("combobox", { name: "Top style" })).toHaveValue("jacket");
  await page.getByRole("tab", { name: "Accessories" }).click();
  await expect(page.getByRole("combobox", { name: "Accessory" })).toHaveValue("headphones");
  await page.getByRole("button", { name: "Preview wave" }).click();
  await expect(page.locator(".avatar-preview .scene-emote")).toHaveText("👋");
  await page.reload();
  await openAvatarEditor(page, name);
  await expect(selectedShape).toBeChecked();
  await expect(page.getByRole("combobox", { name: "Hair style" })).toHaveValue("curlyLong");
  await expect(page.getByRole("checkbox", { name: "Earrings" })).toBeChecked();
  await page.getByRole("tab", { name: "Tops" }).click();
  await expect(outfit).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("combobox", { name: "Top style" })).toHaveValue("jacket");

  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page).toHaveURL(lobbyUrl);
  await expect(page.getByRole("combobox", { name: "Room" })).toHaveCount(0);
  await expect(page.locator(".scene-name.is-local")).toHaveText(name);

  const coworker = await browser.newPage();
  try {
    await coworker.goto(page.url());
    await openAvatarEditor(coworker, "OfficeGuest");
    await expect(coworker.getByRole("combobox", { name: "Room" })).toHaveCount(0);
    await coworker.getByRole("button", { name: "Enter the office" }).click();
    const remote = coworker.locator(".scene-name:not(.is-local)").filter({ hasText: name });
    await expect(remote).toHaveText(name);
    await expect(remote).toBeVisible();
    const appearance = await coworker.evaluate(async () => {
      const { net } = await import("/src/game/net.ts");
      return net.latest?.players.find((player: { name: string }) => player.name === "CustomCoworker")?.appearance;
    });
    expect(appearance).toMatchObject({ bodyShape: "c", outfitStyle: "jacket", bottoms: "skirt", bottomColor: "sand",
      shoes: "cream", accessory: "headphones", earrings: true, mustache: true });
    await page.bringToFront();
    await page.keyboard.press("q");
    await page.getByRole("button", { name: "Wave", exact: true }).click();
    await expect(page.locator(".scene-layer .scene-emote")).toHaveText("👋");
    await expect(coworker.locator(".scene-layer .scene-emote")).toHaveText("👋");
    await openDirectoryAtReception(coworker);
    const row = coworker.locator(".roster-row").filter({ hasText: name });
    await expect(row.locator(".roster-avatar")).toHaveCSS("--avatar-color", "#d96761");
  } finally {
    await coworker.request.post("/api/leave");
    await coworker.close();
  }
});

test("the elevator moves one coworker between the office floors and server room", async ({ page, browser }) => {
  async function walkToPrompt(keys: string[], label: string) {
    await page.bringToFront();
    await page.waitForFunction(() => document.hasFocus() && !document.hidden);
    for (const key of keys) await page.keyboard.down(key);
    try {
      await page.waitForFunction(
        (text) => document.querySelector(".prompt-pill")?.textContent?.includes(text),
        label,
        { timeout: 15_000 },
      );
    } finally {
      for (const key of keys) await page.keyboard.up(key);
    }
  }

  await page.goto("/");
  await openAvatarEditor(page, "FloorTraveler");
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".floor-status")).toHaveText("1F Reception");
  await expect(page.locator(".scene-name.is-local")).toHaveText("FloorTraveler");

  const guest = await browser.newPage();
  try {
    await guest.goto(page.url());
    await openAvatarEditor(guest, "LobbyCoworker");
    await guest.getByRole("button", { name: "Enter the office" }).click();
    const traveler = guest.locator(".scene-name:not(.is-local)").filter({ hasText: "FloorTraveler" });
    await expect(traveler).toHaveText("FloorTraveler");

    const elevator = page.getByRole("button", { name: /Use the elevator/ });
    await walkToPrompt(["d"], "Use the elevator");

    await elevator.click();
    const dialog = page.getByRole("dialog", { name: "Elevator" });
    await expect(dialog.getByRole("button", { name: /Floor 1/ })).toBeDisabled();
    await dialog.getByRole("button", { name: /Floor 2/ }).click();
    await expect(page.locator(".floor-status")).toHaveText("2F Team Rooms");
    await expect(traveler).toHaveCount(0);
    await expect(guest.locator(".floor-status")).toHaveText("1F Reception");
    await openDirectoryAtReception(guest);
    await expect(guest.locator(".roster-row").filter({ hasText: "FloorTraveler" })).toContainText("Floor 2");

    await page.bringToFront();
    await elevator.click();
    await dialog.getByRole("button", { name: /Floor 3/ }).click();
    await expect(page.locator(".floor-status")).toHaveText("3F Conference & Lounge");
    await expect(page.locator(".scene-name.is-npc").filter({ hasText: "Sam" })).toHaveCount(0);

    await elevator.click();
    await dialog.getByRole("button", { name: /B1 · Server Room/ }).click();
    await dialog.getByLabel("B1 password").fill("incorrect");
    await dialog.getByRole("button",{name:"Unlock B1"}).click();
    await expect(dialog.getByRole("alert")).toHaveText("Incorrect B1 password.");
    await dialog.getByLabel("B1 password").fill("admin1234");
    await dialog.getByRole("button",{name:"Unlock B1"}).click();
    await expect(page.locator(".floor-status")).toHaveText("B1 Server Room");
    await expect(guest.locator(".roster-row").filter({ hasText: "FloorTraveler" })).toContainText("B1");
    await expect(traveler).toHaveCount(0);
    await page.bringToFront();
    await elevator.click();
    await expect(dialog.getByRole("button", { name: /B1 · Server Room/ })).toBeDisabled();
    await dialog.getByRole("button", { name: "Close elevator" }).click();
    await walkToPrompt(["a"], "Use the DOT-9 console");
    await page.getByRole("button", { name: /Use the DOT-9 console/ }).click();
    await expect(page.getByRole("heading", { name: "DOT-9 console" })).toBeVisible();
    await page.getByRole("button", { name: "Close panel" }).click();
    // The main approach connects the operator desk directly to the lift.
    await walkToPrompt(["d"], "Use the elevator");
    await elevator.click();
    await dialog.getByRole("button", { name: /Floor 1/ }).click();
    await expect(page.locator(".floor-status")).toHaveText("1F Reception");
    await expect(traveler).toHaveText("FloorTraveler");
  } finally {
    await guest.request.post("/api/leave");
    await guest.close();
  }
});

test("a chair seats one coworker at a time and becomes free when they stand", async ({ page, browser }) => {
  const approachChair = async (coworker: Page, label: string) => {
    await coworker.bringToFront();
    await coworker.keyboard.down("a");
    try {
      await coworker.waitForFunction(
        (text) => document.querySelector(".prompt-pill")?.textContent?.includes(text),
        label,
      );
    } finally {
      await coworker.keyboard.up("a");
    }
  };

  await page.goto("/");
  await openAvatarEditor(page, "SeatedCoworker");
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toHaveText("SeatedCoworker");
  await approachChair(page, "Sit on chair");
  await page.getByRole("button", { name: /Sit on chair/ }).click();
  const stand = page.getByRole("button", { name: /Stand up/ });
  await expect(stand).toBeVisible();

  const guest = await browser.newPage();
  try {
    await guest.goto(page.url());
    await openAvatarEditor(guest, "SecondCoworker");
    await guest.getByRole("button", { name: "Enter the office" }).click();
    await expect(guest.locator(".scene-name.is-local")).toHaveText("SecondCoworker");
    await approachChair(guest, "Chair occupied");
    await guest.getByRole("button", { name: /Chair occupied/ }).click();
    await expect(guest.getByText("Someone is already sitting there.")).toBeVisible();
    await page.bringToFront();
    await stand.click();
    await expect(stand).toHaveCount(0);

    await guest.bringToFront();
    await guest.getByRole("button", { name: /Sit on chair/ }).click();
    await expect(guest.getByRole("button", { name: /Stand up/ })).toBeVisible();
  } finally {
    await guest.request.post("/api/leave");
    await guest.close();
  }
});
