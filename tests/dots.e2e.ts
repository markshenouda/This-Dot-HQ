import { expect, test, type Page } from "@playwright/test";
import { DOT_BADGES } from "../shared/dots";

type OfficeWindow = typeof window & { __officeNet: typeof import("../client/src/game/net").net };

async function self(page: Page) {
  return page.evaluate(() => {
    const { __officeNet: net } = window as OfficeWindow;
    return net.latest?.players.find((player) => player.id === net.selfId);
  });
}

async function walk(page: Page, key: string, reached: () => Promise<boolean>) {
  await page.keyboard.down(key);
  try {
    await expect.poll(reached, { intervals: [30], timeout: 12_000 }).toBe(true);
  } finally {
    await page.keyboard.up(key);
  }
}

async function visitThirdFloor(page: Page, name: string) {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Access code" }).fill("dot10");
  await page.getByRole("button", { name: "Enter office", exact: true }).click();
  await page.getByRole("textbox", { name: "Your first name" }).fill(name);
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toHaveText(name);
  const elevator = page.getByRole("button", { name: /Use the elevator/ });
  await walk(page, "d", () => elevator.isVisible());
  await elevator.click();
  await page.getByRole("button", { name: /Floor 3/ }).click();
  await expect.poll(async () => (await self(page))?.floor).toBe(3);
  await expect(page.getByRole("dialog", { name: "Elevator" })).toHaveCount(0);
}

test.use({ hasTouch: true });
test.afterEach(async ({ page }) => { await page.request.post("/api/leave"); });

test("the Dots pinboard lets coworkers browse, wear, swap and remove illustrated badges", async ({ page, browser }) => {
  await visitThirdFloor(page, "Harper");
  // A valid pin request sent over the socket from the elevator must be ignored.
  await page.evaluate(() => (window as OfficeWindow).__officeNet.pinDot("pizza-pro"));
  await walk(page, "a", async () => (await self(page))!.x <= -7.3);
  const prompt = page.getByRole("button", { name: /Browse the Dots pinboard/ });
  await walk(page, "w", () => prompt.isVisible());
  await expect.poll(async () => (await self(page))?.moving).toBe(false);
  expect((await self(page))?.dotPin).toBeFalsy();
  await page.keyboard.press("e");
  const board = page.getByRole("dialog", { name: "The Dots" });
  const grid = board.getByRole("group", { name: "Dot badges" });
  const details = board.getByRole("region", { name: "Badge details" });
  const search = board.getByRole("searchbox");
  await expect(grid.getByRole("button")).toHaveCount(DOT_BADGES.length);
  await expect(details.getByRole("heading")).toHaveText("Out Of (Off)Site!");
  await search.fill("Butcher");
  await expect(details.getByRole("heading")).toHaveText("Butcher, Baker, Team Member Maker");
  for (const [width, height] of [[320, 568], [568, 320], [667, 375], [1600, 900]]) {
    await page.setViewportSize({ width, height });
    await expect(details.getByRole("button", { name: "Pin to my name" })).toBeInViewport({ ratio: 1 });
    await expect(board.getByRole("button", { name: "Close pinboard" })).toBeInViewport({ ratio: 1 });
  }
  await search.clear();
  await grid.getByRole("button", { name: "Out Of (Off)Site!" }).press("ArrowRight");
  await expect(details.getByRole("heading")).toHaveText("Pizza Pro");
  await expect(details).toContainText("Pizza Pentek");
  await board.getByRole("combobox").selectOption("Teaching");
  await expect(grid.getByRole("button")).toHaveCount(2);
  await search.fill("Pizza");
  await expect(board.getByText("No Dots match that search.")).toBeVisible();
  await board.getByRole("button", { name: "Clear filters" }).click();
  await search.fill("pizza");
  await expect(grid.getByRole("button")).toHaveCount(1);

  const peer = await browser.newPage();
  try {
    await visitThirdFloor(peer, "DotViewer");
    const remote = peer.locator(".scene-name:not(.is-local)").filter({ hasText: "Harper" });
    const before = await self(page);
    await board.getByRole("button", { name: "Pin to my name" }).click();
    await expect.poll(async () => (await self(page))?.dotPin).toBe("pizza-pro");
    await expect(remote.locator("img")).toHaveAttribute("alt", "Pizza Pro pin");
    await page.keyboard.press("Escape");
    await expect(board).toHaveCount(0);
    await expect(page.locator(".scene-name.is-local img")).toHaveAttribute("src", "/dots/pizza-pro.png");
    // Only catalog IDs can replace the pin, even beside the board.
    await page.evaluate(() => (window as OfficeWindow).__officeNet.pinDot("unknown" as never));
    await walk(page, "s", async () => (await self(page))!.y >= 4.3);
    await expect.poll(async () => (await self(page))?.moving).toBe(false);
    expect((await self(page))?.dotPin).toBe("pizza-pro");
    await page.reload();
    await expect(page.locator(".scene-name.is-local img")).toHaveAttribute("alt", "Pizza Pro pin");
    await walk(page, "w", () => prompt.isVisible());
    await prompt.tap();
    await expect(details.getByRole("heading")).toHaveText("Pizza Pro");
    await page.setViewportSize({ width: 390, height: 844 });
    await search.fill("Globe");
    await expect(details.getByRole("heading")).toHaveText("The GlobeDotter");
    const swap = board.getByRole("button", { name: "Swap my pin" });
    await expect(swap).toBeInViewport({ ratio: 1 });
    await swap.tap();
    await expect(remote.locator("img")).toHaveAttribute("alt", "The GlobeDotter pin");
    await page.setViewportSize({ width: 844, height: 390 });
    const unpin = board.getByRole("button", { name: "Unpin from my name" });
    await expect(unpin).toBeInViewport({ ratio: 1 });
    await unpin.tap();
    await expect.poll(async () => (await self(page))?.dotPin).toBeNull();
    await expect(remote.locator("img")).toHaveCount(0);
    await board.getByRole("button", { name: "Close pinboard" }).tap();
    await expect(prompt).toBeVisible();
    expect((await self(page))?.eventCoins).toBe(before?.eventCoins);
  } finally {
    await peer.request.post("/api/leave");
    await peer.close();
  }
});
