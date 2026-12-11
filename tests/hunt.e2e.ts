import { expect, test, type Page } from "@playwright/test";

async function join(page: Page, name: string) {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Access code" }).fill("dot18");
  await page.getByRole("button", { name: "Enter office", exact: true }).click();
  await page.getByRole("textbox", { name: "Your first name" }).fill(name);
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toHaveText(name);
}

test("a solo scored hunt explains its no-coin result", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const admin = await browser.newPage();
  try {
    await admin.goto("/admin");
    await admin.getByLabel("Admin password").fill("DotHQ-Event-2026!");
    await admin.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(admin.getByRole("heading", { name: "Event overview" })).toBeVisible();
    await join(page, "Scout");
    const joinedState = await (await admin.request.get("/api/admin/state")).json();
    test.skip(joinedState.online !== 1, "Another player is in the office; the solo-coin test must not disrupt them.");
    await expect(admin.getByLabel("Online now", { exact: true })).toHaveText("1", { timeout: 10_000 });
    await admin.getByRole("button", { name: "Prepare Office Scavenger Hunt" }).click();
    await expect(admin.getByRole("button", { name: "Start game" })).toBeVisible();
    await admin.getByRole("button", { name: "Start game" }).click();

    const hud = page.locator(".hunt-hud");
    await expect(hud).toBeVisible();
    await expect(hud).toContainText("Office Scavenger Hunt");
    await expect(hud).toContainText("Clue 1 of 12");
    await expect(hud).toContainText("Solo hunt");
    await expect(hud.getByRole("button", { name: "Leave hunt" })).toBeVisible();

    await admin.getByRole("button", { name: "End hunt" }).click();
    const results = page.locator("dialog.rc-results-panel");
    await expect(results).toBeVisible();
    await expect(results).toContainText("Scavenger Hunt results");
    await expect(results).toContainText("No prize coins: a solo scored hunt pays only on a full 13-stop finish.");
    await expect(results).toContainText("Scored round");
    expect(errors).toEqual([]);
  } finally {
    await page.request.post("/api/leave");
    await admin.close();
  }
});
