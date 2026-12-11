import { expect, test, type Page } from "@playwright/test";

async function playerPosition(page: Page) {
  return page.evaluate(async () => {
    const { net } = await import("/src/game/net.ts");
    const player = net.latest?.players.find((entry: { id: string }) => entry.id === net.selfId);
    return player && { x: player.x, y: player.y, floor: player.floor };
  });
}

test.afterEach(async ({ page }) => {
  await page.request.post("/api/leave");
});

test("the elevator opens a first-person cabin with accessible floor buttons and restores the office", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByRole("textbox", { name: "Access code" }).fill("dot18");
  await page.getByRole("button", { name: "Enter office", exact: true }).click();
  await page.getByRole("textbox", { name: "Your first name" }).fill("CabinVisitor");
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toHaveText("CabinVisitor");

  const enter = page.getByRole("button", { name: /Use the elevator/ });
  await page.keyboard.down("d");
  try {
    await expect(enter).toBeVisible({ timeout: 15_000 });
  } finally {
    await page.keyboard.up("d");
  }
  await page.keyboard.press("e");
  const cabin = page.getByRole("dialog", { name: "Elevator", exact: true });
  await expect(cabin).toBeVisible();
  await expect(page.locator(".scene-name.is-local")).toBeHidden();
  await expect(cabin.getByRole("status")).toHaveAttribute("aria-label", "Current floor: Floor 1");
  await expect(cabin.getByRole("button", { name: /Floor 1/ })).toBeDisabled();
  await expect(cabin.getByRole("group", { name: "Choose a floor" }).getByRole("button")).toHaveCount(4);
  await page.screenshot({ path: "test-results/elevator-pov-desktop.png" });

  // Walking keys cannot accumulate or move the player while selecting a floor.
  const position = await playerPosition(page);
  await page.keyboard.down("w");
  await page.waitForTimeout(300);
  await page.keyboard.up("w");
  expect(await playerPosition(page)).toEqual(position);

  for (const viewport of [{ width: 844, height: 390 }, { width: 390, height: 844 }, { width: 320, height: 1000 }]) {
    await page.setViewportSize(viewport);
    const buttons = cabin.getByRole("group", { name: "Choose a floor" }).getByRole("button");
    for (const button of await buttons.all()) await expect(button).toBeInViewport({ ratio: 1 });
    await expect(cabin.getByRole("button", { name: "Close elevator" })).toBeInViewport({ ratio: 1 });
    const panel = await cabin.locator(".elevator-wall-panel").boundingBox();
    expect(panel!.x).toBeGreaterThanOrEqual(0);
    expect(panel!.x + panel!.width).toBeLessThanOrEqual(viewport.width);
    await page.screenshot({ path: `test-results/elevator-pov-${viewport.width}.png` });
  }

  await page.setViewportSize({ width: 1600, height: 900 });
  await page.keyboard.press("Escape");
  await expect(cabin).toHaveCount(0);
  await expect(page.locator(".scene-name.is-local")).toBeVisible();
  await expect(page.locator(".floor-status")).toHaveText("1F Reception");
  expect(await playerPosition(page)).toEqual(position);

  await enter.click();
  // A physical floor button also supports standard keyboard activation.
  await cabin.getByRole("button", { name: /Floor 2/ }).focus();
  await page.keyboard.press("Enter");
  await expect(cabin).toHaveCount(0);
  await expect(page.locator(".floor-status")).toHaveText("2F Team Rooms");
  await expect(page.locator(".scene-name.is-local")).toBeVisible();
  await page.screenshot({ path: "test-results/elevator-arrival.png" });
  expect(errors).toEqual([]);
});
