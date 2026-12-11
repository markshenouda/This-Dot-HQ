import { expect, test, type Page } from "@playwright/test";
test.use({ actionTimeout: 15_000 });

test.afterEach(async ({ page }) => { await page.request.post("/api/leave"); });

async function join(page: Page, name: string) {
  await page.bringToFront();
  await page.goto("/");
  await page.getByRole("textbox", { name: "Access code" }).fill("dot18");
  await page.getByRole("button", { name: "Enter office", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Your first name" })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("textbox", { name: "Your first name" }).fill(name);
  await page.getByRole("button", { name: "Enter the office", exact: true }).click();
  await expect(page.locator(".scene-name.is-local")).toHaveText(name);
  await expect(page.locator(".loading-screen")).toHaveCount(0);
}
async function state(page: Page) {
  return page.evaluate(async () => {
    const url = performance.getEntriesByType("resource").find(({ name }) => new URL(name).pathname === "/src/game/net.ts")?.name;
    if (!url) throw new Error("The game network module has not loaded.");
    const { net } = await import(url);
    return { ...net.latest, self: net.latest?.players.find((entry: { id: string }) => entry.id === net.selfId) };
  });
}
async function requestFood(page: Page, payload: unknown) {
  await page.evaluate(async (payload) => {
    const url = performance.getEntriesByType("resource").find(({ name }) => new URL(name).pathname === "/src/game/net.ts")?.name;
    if (!url) throw new Error("The game network module has not loaded.");
    const [{ net }, { bus }] = await Promise.all([import(url), import("/src/game/bus.ts")]);
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => { off(); reject(new Error("No response to food action")); }, 3_000);
      const off = bus.on("snapshot", () => { window.clearTimeout(timer); off(); resolve(); });
      net.food(payload);
    });
  }, payload);
}
async function walk(page: Page, key: string, axis: "x" | "y", limit: number, increasing: boolean) {
  await page.keyboard.down(key);
  try {
    await expect.poll(async () => { const player = (await state(page)).self; return player && (increasing ? player[axis] >= limit : player[axis] <= limit); }, { timeout: 10_000, intervals: [30] }).toBe(true);
  } catch (error) {
    throw new Error(`Walking ${key} to ${axis}=${limit}; stopped at ${JSON.stringify((await state(page)).self)}: ${error}`);
  } finally { await page.keyboard.up(key); }
  await page.waitForTimeout(140);
  for (let attempt = 0; attempt < 7; attempt++) {
    const actual = (await state(page)).self?.[axis];
    if (actual === undefined || Math.abs(actual - limit) < 0.16) break;
    const correction = axis === "x" ? actual > limit ? "a" : "d" : actual > limit ? "w" : "s";
    await page.keyboard.down(correction); await page.waitForTimeout(40); await page.keyboard.up(correction); await page.waitForTimeout(140);
  }
}
async function approachKitchen(page: Page) {
  await walk(page, "d", "x", 8.25, true);
  await walk(page, "w", "y", -2.7, false);
  await walk(page, "a", "x", 7.8, false);
  await walk(page, "w", "y", -4.3, false);
  await walk(page, "d", "x", 9.25, true);
  await walk(page, "w", "y", -5.45, false);
}
async function fridge(page: Page) {
  await walk(page, "w", "y", -7.4, false);
  await page.getByRole("button", { name: /Open the fridge/ }).click();
  return page.getByRole("dialog", { name: "Break-room fridge" });
}
async function microwave(page: Page) {
  await walk(page, "a", "x", 7.45, false);
  await page.getByRole("button", { name: /Use microwave/ }).click();
  return page.getByRole("dialog", { name: "Microwave", exact: true });
}

test("snacks dispense, can be carried, and are consumed; lunch heats and can be eaten at a seat", async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
  await join(page, "KitchenVisitor");
  await approachKitchen(page);
  await page.getByRole("button", { name: /Use vending machine/ }).click();
  const vending = page.getByRole("dialog", { name: "Vending machine" });
  await vending.getByRole("button", { name: /Sea salt crisps/ }).click();
  await expect(vending.getByRole("button", { name: "Dispensing…" })).toBeDisabled();
  await expect(vending.getByRole("button", { name: "Pick up snack" })).toBeEnabled();
  await page.screenshot({ path: "test-results/kitchen-vending-desktop.png" });
  await vending.getByRole("button", { name: "Pick up snack" }).click();
  await expect(page.getByRole("region", { name: "Carried food" })).toContainText("sea salt crisps");
  await page.waitForTimeout(300);
  await page.screenshot({ path: "test-results/kitchen-carry-snack.png" });
  // Selecting another snack with full hands cannot manufacture a second item.
  await page.getByRole("button", { name: /Use vending machine/ }).click();
  await expect(vending.locator(".kitchen-choices")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await walk(page, "s", "y", -4.3, true);
  await walk(page, "a", "x", 7.8, false);
  await walk(page, "s", "y", -1.1, true);
  await walk(page, "a", "x", 5.5, false);
  await page.getByRole("button", { name: /Drink water/ }).click();
  await expect.poll(async () => (await state(page)).self?.drinking).toBe(true);
  await expect.poll(async () => (await state(page)).self?.drinking).toBe(false);
  expect((await state(page)).self?.food?.id).toBe("crisps");
  await page.keyboard.press("f");
  await expect(page.getByRole("region", { name: "Carried food" })).toContainText("Eating…");
  await expect(page.getByRole("region", { name: "Carried food" })).toHaveCount(0);
  await approachKitchen(page);
  const fridgePanel = await fridge(page);
  await expect.poll(async () => (await state(page)).kitchen?.fridge.openUntil ?? 0).toBeGreaterThan(Date.now());
  await page.screenshot({ path: "test-results/kitchen-fridge-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: "test-results/kitchen-fridge-portrait.png" });
  await page.setViewportSize({ width: 1600, height: 900 });
  await fridgePanel.getByRole("button", { name: /Pasta bake/ }).click();
  await expect(page.getByRole("region", { name: "Carried food" })).toContainText("Cold pasta bake");
  await page.keyboard.press("f");
  await expect.poll(async () => (await state(page)).self?.eatingUntil).toBe(0);
  const oven = await microwave(page);
  await oven.getByRole("button", { name: "Put lunch in microwave" }).click();
  await oven.getByRole("button", { name: "Start microwave · 6 seconds" }).click();
  await expect(oven.getByRole("progressbar", { name: "Heating progress" })).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: "test-results/kitchen-microwave-desktop.png" });
  await expect(oven.getByRole("button", { name: "Take hot lunch" })).toBeEnabled({ timeout: 10_000 });
  await expect.poll(async () => (await state(page)).kitchen?.microwave.food?.heated).toBe(true);
  await oven.getByRole("button", { name: "Take hot lunch" }).click();
  await expect(page.getByRole("region", { name: "Carried food" })).toContainText("Hot pasta bake");
  await walk(page, "a", "x", 6.75, false);
  const sit = page.getByRole("button", { name: /Sit on chair/ });
  await page.keyboard.down("s");
  try { await expect(sit).toBeVisible(); } finally { await page.keyboard.up("s"); }
  await sit.click();
  await expect.poll(async () => (await state(page)).self?.seatId).not.toBe("");
  await page.getByRole("button", { name: /Eat lunch/ }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: "test-results/kitchen-seated-lunch.png" });
  await expect(page.getByRole("region", { name: "Carried food" })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("appliance ownership and carried food are shared; remote and invalid food actions are rejected", async ({ page, browser }) => {
  test.setTimeout(90_000);
  await join(page, "LunchOwner"); await approachKitchen(page);
  await (await fridge(page)).getByRole("button", { name: /Veggie curry/ }).click();
  const oven = await microwave(page);
  await oven.getByRole("button", { name: "Put lunch in microwave" }).click();
  await oven.getByRole("button", { name: "Start microwave · 6 seconds" }).click();
  await page.keyboard.press("Escape");
  const peer = await browser.newPage({ baseURL: test.info().project.use.baseURL, viewport: { width: 1600, height: 900 } });
  try {
    await join(peer, "SnackGuest");
    // The guest is at reception: a raw request cannot take food from distant appliances.
    await requestFood(peer, { action: "take-lunch", id: "rice" });
    await requestFood(peer, { action: "collect-lunch" });
    await expect.poll(async () => (await state(peer)).self?.food).toBeNull();
    await expect.poll(async () => (await state(peer)).kitchen?.microwave.food?.id).toBe("curry");
    await peer.bringToFront(); await approachKitchen(peer);
    await walk(peer, "w", "y", -7.4, false);
    const guestOven = await microwave(peer);
    await expect(guestOven).toContainText("LunchOwner’s lunch");
    await expect(guestOven.getByRole("button", { name: "Take hot lunch" })).toHaveCount(0);
    await requestFood(peer, { action: "collect-lunch" });
    await expect(peer.locator(".toast-stack")).toContainText("belongs to another coworker");
    await page.bringToFront();
    await page.getByRole("button", { name: /Use microwave/ }).click();
    await oven.getByRole("button", { name: "Take hot lunch" }).click();
    await expect.poll(async () => (await state(peer)).players?.find((entry: { name: string }) => entry.name === "LunchOwner")?.food?.heated).toBe(true);
    await page.getByRole("button", { name: /Eat lunch/ }).click();
    await expect.poll(async () => (await state(peer)).players?.find((entry: { name: string }) => entry.name === "LunchOwner")?.eatingUntil ?? 0).toBeGreaterThan(0);
    await expect.poll(async () => (await state(peer)).players?.find((entry: { name: string }) => entry.name === "LunchOwner")?.food).toBeNull();
  } finally { await peer.request.post("/api/leave"); await peer.close(); }
});

test.describe("touch kitchen", () => {
test.use({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });
test("the kitchen fits small touch screens, returns lunch to the fridge, and cancels heating", async ({ page }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => { const now = Date.now.bind(Date); Date.now = () => now() + 30_000; });
  await join(page, "TouchLunch"); await approachKitchen(page);
  const fridgePanel = await fridge(page);
  await page.screenshot({ path: "test-results/kitchen-fridge-mobile.png" });
  const bounds = await fridgePanel.boundingBox(); expect(bounds?.width).toBeLessThanOrEqual(350); expect(bounds?.x).toBeGreaterThanOrEqual(0);
  await fridgePanel.getByRole("button", { name: /Rice bowl/ }).tap();
  await page.getByRole("button", { name: /Open the fridge/ }).tap();
  await fridgePanel.getByRole("button", { name: "Put lunch back in fridge" }).tap();
  await expect.poll(async () => (await state(page)).self?.food).toBeNull();
  await page.getByRole("button", { name: /Open the fridge/ }).click();
  await fridgePanel.getByRole("button", { name: /Veggie curry/ }).click();
  const oven = await microwave(page);
  await oven.getByRole("button", { name: "Put lunch in microwave" }).click();
  await oven.getByRole("button", { name: "Start microwave · 6 seconds" }).click();
  await oven.getByRole("button", { name: "Stop and take lunch back" }).click();
  await expect.poll(async () => (await state(page)).kitchen?.microwave.food).toBeNull();
  await expect(page.getByRole("region", { name: "Carried food" })).toContainText("Cold veggie curry");
  await page.screenshot({ path: "test-results/kitchen-carry-mobile.png" });
});
});
