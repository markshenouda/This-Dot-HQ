import { expect, test } from "@playwright/test";

// The Office Scavenger Hunt is retired. The servers and UI no longer know
// about it, and already-owned reindeer trophies must keep working.
test("the scavenger hunt is gone while the office, admin and mounts still work", async ({
  page,
  browser,
}) => {
  const admin = await browser.newPage();
  try {
    await page.goto("/");
    await page.getByRole("textbox", { name: "Access code" }).fill("dot10");
    await page.getByRole("button", { name: "Enter office", exact: true }).click();
    await page.getByRole("textbox", { name: "Your first name" }).fill("Retirement");
    await page.getByRole("button", { name: "Enter the office" }).click();
    await expect(page.locator(".scene-name.is-local")).toHaveText("Retirement");

    await expect(page.getByRole("toolbar", { name: "Office controls" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Scavenger Hunt results" })).toHaveCount(0);

    await admin.goto("/admin");
    await admin.getByLabel("Admin password").fill("DotHQ-Event-2026!");
    await admin.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(admin.getByRole("heading", { name: "Event overview" })).toBeVisible();
    await admin.getByRole("link", { name: "Group games", exact: true }).click();
    await expect(admin.locator("#group-games")).toBeVisible();
    await expect(admin.getByRole("heading", { name: "Office Scavenger Hunt" })).toHaveCount(0);
    await expect(admin.getByRole("button", { name: "Prepare Office Scavenger Hunt" })).toHaveCount(0);

    const retiredPrepare = await admin.request.post("/api/admin/action", {
      data: { action: "prepare-game", game: "scavenger-hunt", scored: false },
    });
    expect(retiredPrepare.status()).toBe(400);
    const retiredEnd = await admin.request.post("/api/admin/action", {
      data: { action: "end-hunt", huntId: "any" },
    });
    expect(retiredEnd.status()).toBe(400);

    const stats = await (await admin.request.get("/api/admin/state")).json();
    expect(stats).not.toHaveProperty("hunt");
    expect(stats).not.toHaveProperty("huntResults");
  } finally {
    await page.request.post("/api/leave");
    await admin.close();
  }
});
