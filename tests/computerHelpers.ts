import { expect, type Page } from "@playwright/test";

async function position(page: Page) {
  return page.evaluate(async () => {
    const { net } = await import("/src/game/net.ts");
    const player = net.latest?.players.find((entry: { id: string }) => entry.id === net.selfId);
    return player && { x: player.x, y: player.y };
  });
}
async function walk(page: Page, key: string, axis: "x" | "y", limit: number, increasing: boolean) {
  await page.keyboard.down(key);
  try { await expect.poll(async () => { const player = await position(page); return player && (increasing ? player[axis] >= limit : player[axis] <= limit); }, { timeout: 8_000, intervals: [30] }).toBe(true); }
  finally { await page.keyboard.up(key); }
}

export async function approachComputer(page: Page) {
  await walk(page, "d", "x", 8.8, true);
  await walk(page, "w", "y", 2.1, false);
  // Authoritative snapshots lag local movement. Let key-up settle, then make
  // short corrections inside the narrow aisle between the two desk rows.
  await page.waitForTimeout(160);
  for (let attempt = 0; attempt < 8; attempt++) {
    const player = await position(page);
    if (player && player.y >= 1.35 && player.y <= 1.7) break;
    const key = player && player.y > 1.7 ? "w" : "s";
    await page.keyboard.down(key); await page.waitForTimeout(60); await page.keyboard.up(key); await page.waitForTimeout(160);
  }
  const player = await position(page);
  expect(player?.y).toBeGreaterThanOrEqual(1.35);
  expect(player?.y).toBeLessThanOrEqual(1.7);
  await walk(page, "a", "x", -3.75, false);
  await page.waitForTimeout(160);
  for (let attempt = 0; attempt < 8; attempt++) {
    const player = await position(page);
    if (player && player.x >= -4.05 && player.x <= -3.55) break;
    const key = player && player.x > -3.55 ? "a" : "d";
    await page.keyboard.down(key); await page.waitForTimeout(60); await page.keyboard.up(key); await page.waitForTimeout(160);
  }
  const sit = page.getByRole("button", { name: /Sit at cubicle/ });
  await page.keyboard.down("s");
  try { await expect(sit).toBeVisible(); }
  catch (error) { throw new Error(`Could not approach the cubicle at ${JSON.stringify(await position(page))}: ${error}`); }
  finally { await page.keyboard.up("s"); }
  await sit.click();
  await page.getByRole("button", { name: /Use computer/ }).click();
  await expect(page.locator(".branch-desktop")).toBeVisible();
}
