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

test("a custom avatar is visible to coworkers in a private office", async ({ page, browser }) => {
  const name = "Custom Coworker";
  await page.goto("/");
  await page.getByPlaceholder("e.g. Sam from accounting").fill(name);
  const option = page.getByRole("button", { name: /Custom Avatar/ });
  await option.click();
  await expect(option).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => option.locator("img").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);

  await page.getByRole("button", { name: "Start a private office" }).click();
  await expect(page).toHaveURL(/[?&]room=/);
  await expect(page.locator(".hud-identity")).toContainText("Custom Avatar");
  await expect(page.locator(".scene-name.is-local")).toHaveText(name);

  const coworker = await browser.newPage();
  try {
    await coworker.goto(page.url());
    await coworker.getByPlaceholder("e.g. Sam from accounting").fill("Office Guest");
    await coworker.getByRole("button", { name: "Join this office" }).click();
    const remote = coworker.locator(".scene-name:not(.is-local)").filter({ hasText: name });
    await expect(remote).toHaveText(name);
    await expect(remote).toBeVisible();
    await coworker.getByRole("button", { name: /Employee directory/ }).click();
    const row = coworker.locator(".roster-row").filter({ hasText: name });
    await expect(row).toContainText("Custom Avatar");
  } finally {
    await coworker.close();
  }
});

test("the elevator moves one coworker between all three floors", async ({ page, browser }) => {
  await page.goto("/");
  await page.getByPlaceholder("e.g. Sam from accounting").fill("Floor Traveler");
  await page.getByRole("button", { name: "Start a private office" }).click();
  await expect(page.locator(".floor-status")).toHaveText("Floor 1 · Sales & Reception");
  await expect(page.locator(".scene-name.is-local")).toHaveText("Floor Traveler");

  const guest = await browser.newPage();
  try {
    await guest.goto(page.url());
    await guest.getByPlaceholder("e.g. Sam from accounting").fill("Lobby Coworker");
    await guest.getByRole("button", { name: "Join this office" }).click();
    const traveler = guest.locator(".scene-name:not(.is-local)").filter({ hasText: "Floor Traveler" });
    await expect(traveler).toHaveText("Floor Traveler");

    await page.bringToFront();
    const elevator = page.getByRole("button", { name: /Use the elevator/ });
    await page.keyboard.down("d");
    try {
      await page.waitForFunction(
        () => document.querySelector(".prompt-pill")?.textContent?.includes("Use the elevator"),
        null,
        { timeout: 15_000 },
      );
    } finally {
      await page.keyboard.up("d");
    }

    await elevator.click();
    const dialog = page.getByRole("dialog", { name: "Elevator" });
    await expect(dialog.getByRole("button", { name: /Floor 1/ })).toBeDisabled();
    await dialog.getByRole("button", { name: /Floor 2/ }).click();
    await expect(page.locator(".floor-status")).toHaveText("Floor 2 · Operations");
    await expect(traveler).toHaveCount(0);
    await expect(guest.locator(".floor-status")).toHaveText("Floor 1 · Sales & Reception");
    await guest.getByRole("button", { name: /Employee directory/ }).click();
    await expect(guest.locator(".roster-row").filter({ hasText: "Floor Traveler" })).toContainText("Floor 2");

    await elevator.click();
    await dialog.getByRole("button", { name: /Floor 3/ }).click();
    await expect(page.locator(".floor-status")).toHaveText("Floor 3 · Management & Lounge");
    await expect(page.locator(".scene-name.is-npc").filter({ hasText: "Pam" })).toHaveCount(0);

    await elevator.click();
    await dialog.getByRole("button", { name: /Floor 1/ }).click();
    await expect(page.locator(".floor-status")).toHaveText("Floor 1 · Sales & Reception");
    await expect(traveler).toHaveText("Floor Traveler");
  } finally {
    await guest.close();
  }
});
