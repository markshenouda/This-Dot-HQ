import { expect, test, type Page } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test.afterEach(async ({ page }) => { await page.request.post("/api/leave"); });

async function playerPosition(page: Page) {
  return page.evaluate(async () => {
    const moduleUrl = performance.getEntriesByType("resource")
      .find(({ name }) => new URL(name).pathname === "/src/game/net.ts")?.name;
    if (!moduleUrl) throw new Error("The game network module has not loaded.");
    const { net } = await import(moduleUrl);
    const player = net.latest?.players.find((entry: { id: string }) => entry.id === net.selfId);
    return player && { id: player.id, x: player.x, y: player.y, floor: player.floor };
  });
}

test("portrait touch play supports movement, exit confirmation, rotation, and the elevator", async ({ page, context }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByRole("textbox", { name: "Access code" }).fill("dot10");
  await page.getByRole("button", { name: "Enter office", exact: true }).tap();
  await page.getByRole("textbox", { name: "Your first name" }).fill("PortraitVisitor");
  await page.getByRole("button", { name: "Enter the office", exact: true }).tap();
  await expect(page.locator(".scene-name.is-local")).toHaveText("PortraitVisitor");
  await expect(page.locator(".loading-screen")).toHaveCount(0);
  const initial = await playerPosition(page);
  expect(initial).toBeTruthy();

  const joystick = page.getByRole("application", { name: "Movement joystick" });
  const touch = await context.newCDPSession(page);
  const dragRightUntil = async (reached: () => Promise<unknown>) => {
    const bounds = await joystick.boundingBox();
    expect(bounds).toBeTruthy();
    const point = { x: bounds!.x + bounds!.width / 2, y: bounds!.y + bounds!.height / 2, id: 1 };
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    try {
      await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ ...point, x: point.x + 42 }] });
      await reached();
    } finally {
      await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    }
    await expect(joystick).not.toHaveClass(/is-active/);
  };

  for (const viewport of [
    { width: 390, height: 844 },
    { width: 320, height: 740 },
    { width: 844, height: 390 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    await expect(page.getByRole("dialog", { name: "Rotate your device" })).toHaveCount(0);
    await expect(page.locator(".scene-layer canvas")).toHaveCSS("width", `${viewport.width}px`);
    await expect(page.locator(".scene-layer canvas")).toHaveCSS("height", `${viewport.height}px`);
    await expect(joystick).toBeInViewport({ ratio: 1 });
    const exit = page.getByRole("button", { name: "Exit", exact: true });
    await expect(exit).toBeInViewport({ ratio: 1 });
    const toolbar = await page.getByRole("toolbar", { name: "Office controls" }).boundingBox();
    const badge = await page.getByRole("region", { name: "Player status" }).boundingBox();
    expect(badge!.x + badge!.width <= toolbar!.x || badge!.y >= toolbar!.y + toolbar!.height).toBe(true);
    await exit.tap();
    const confirm = page.getByRole("dialog", { name: "Leave the office" });
    await expect(confirm.getByRole("button", { name: "Leave office" })).toBeInViewport({ ratio: 1 });
    await expect(joystick).toHaveClass(/is-blocked/);
    await confirm.getByRole("button", { name: "Stay" }).tap();
    await expect(confirm).toHaveCount(0);
    await expect(joystick).not.toHaveClass(/is-blocked/);

    const before = await playerPosition(page);
    await dragRightUntil(() => expect.poll(async () => (await playerPosition(page))?.x, { intervals: [50] })
      .toBeGreaterThan(before!.x + 0.3));
    const after = await playerPosition(page);
    expect(after!.id).toBe(initial!.id);
    expect(after!.floor).toBe(initial!.floor);
    await page.screenshot({ path: `test-results/touch-office-${viewport.width}x${viewport.height}.png` });
  }

  const elevator = page.getByRole("button", { name: /Use the elevator/ });
  await dragRightUntil(() => expect(elevator).toBeVisible());
  await elevator.tap();
  const cabin = page.getByRole("dialog", { name: "Elevator", exact: true });
  await expect(cabin).toBeVisible();
  const floorTwo = cabin.getByRole("button", { name: /Floor 2/ });
  await expect(floorTwo).toBeInViewport({ ratio: 1 });
  await floorTwo.tap();
  await expect(cabin).toHaveCount(0);
  await expect(page.locator(".floor-status")).toHaveText("2F Team Rooms");
  await expect(joystick).not.toHaveClass(/is-blocked/);
  expect(errors).toEqual([]);
});
