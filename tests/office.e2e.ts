import { expect, test } from "@playwright/test";

test("a new hire can clock in, chat, and emote", async ({ page }) => {
  const name = `E2E Coworker ${Date.now().toString(36).slice(-4)}`;
  const message = "Testing the office line.";

  await page.goto("/");
  await expect(page.locator(".lobby-card")).toBeVisible();
  await expect(page.getByText("You're hired.")).toBeVisible();

  await page.getByPlaceholder("e.g. Sam from accounting").fill(name);
  await page.getByRole("button", { name: /The Boss/ }).click();
  await page.getByRole("button", { name: /^Clock in$/ }).click();

  await expect(page.locator(".hud")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".loading-screen")).toHaveCount(0, { timeout: 25_000 });
  await expect(page.locator(".scene-layer canvas")).toBeVisible();
  await expect(page.locator(".timecard")).toContainText("ON THE CLOCK");
  await expect(page.locator(".clock-display")).toContainText("AM");
  await expect(page.locator(".chat-panel")).toBeVisible();

  await page.locator(".chat-form input").click();
  await page.locator(".chat-form input").fill(message);
  await page.locator(".chat-form input").press("Enter");
  await expect(page.locator(".chat-list")).toContainText(message);
  await expect(page.locator(".chat-list")).toContainText(name);

  await page.keyboard.press("q");
  await expect(page.locator(".emote-panel")).toBeVisible();
  await page.getByRole("button", { name: /Wave/ }).click();
  await expect(page.locator(".emote-panel")).toHaveCount(0);

  await expect(page.getByRole("button", { name: /Employee directory/ })).toBeVisible();
});
