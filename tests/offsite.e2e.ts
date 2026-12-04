import { expect, test } from "@playwright/test";

test("the organizer starts all three shared games from the dashboard", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const context = await browser.newContext();
  const admin = await browser.newPage();
  try {
    await page.goto("/");
    await page.getByRole("button", { name: "Join", exact: true }).click();
    await page.getByRole("textbox", { name: "Your name" }).fill("Offsite Host");
    await page.getByRole("button", { name: "Join event" }).click();
    await expect(
      page.getByRole("button", { name: "Event games" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Chat", exact: true }),
    ).toHaveCount(0);
    const guest = await context.newPage();
    await guest.goto("/");
    await guest.getByRole("button", { name: "Join", exact: true }).click();
    await guest
      .getByRole("textbox", { name: "Your name" })
      .fill("Offsite Guest");
    await expect(guest.getByRole("combobox", { name: "Room" })).toHaveCount(0);
    await guest.getByRole("button", { name: "Join event" }).click();
    await expect(
      guest.getByRole("button", { name: "Chat", exact: true }),
    ).toHaveCount(0);
    await guest.getByRole("button", { name: "Event games" }).click();
    await expect(
      guest.getByText("Waiting for the event organizer to start a game."),
    ).toBeVisible();
    await expect(
      guest.getByRole("button", { name: "Start Dot Raid" }),
    ).toHaveCount(0);

    await page.getByRole("button", { name: "Event games" }).click();
    expect((await page.request.get("/api/admin/state")).status()).toBe(401);
    expect(
      (
        await page.request.post("/api/admin/command", {
          data: { action: "start", game: "raid", stageId: 0 },
        })
      ).status(),
    ).toBe(401);
    await admin.goto("/admin");
    await admin.getByLabel("Admin password").fill("DotHQ-Event-2026!");
    await admin.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(
      admin.getByRole("heading", { name: "Event overview" }),
    ).toBeVisible();
    await expect(admin.getByLabel("Online now", { exact: true })).toHaveText(
      "2",
    );
    await expect(admin.locator(".scene-layer canvas")).toHaveCount(0);
    await admin.getByRole("button", { name: "Start Dot Raid" }).click();
    await expect(
      guest.getByRole("heading", { name: "Smoke in the kitchen" }),
    ).toBeVisible();
    await page.getByRole("button", { name: /Use Photosynth Boost/ }).click();
    await guest.getByRole("button", { name: /Evolve to Dotflare/ }).click();
    await expect(page.getByText(/2\/2 teammates ready/)).toBeVisible();
    await admin.getByRole("button", { name: "End stage early" }).click();
    await expect(
      guest.getByRole("heading", { name: "Dotflare", exact: true }),
    ).toBeVisible();
    await expect(page.getByText(/Wave 1 · 2\/2 power · Cleared/)).toBeVisible();
    await admin.getByRole("button", { name: "End stage early" }).click();
    await expect(
      page.getByRole("heading", { name: "Final power surge" }),
    ).toBeVisible();
    await admin.getByRole("button", { name: "End stage early" }).click();
    await expect(page.getByText("1/3 waves cleared")).toBeVisible();

    await admin.getByRole("button", { name: "Start Prompt Telephone" }).click();
    await expect(
      page.getByRole("group", { name: "Secret scene" }),
    ).toBeVisible();
    await expect(
      guest.getByRole("group", { name: "Secret scene" }),
    ).toHaveCount(0);
    await page
      .getByRole("textbox", { name: "Your prompt" })
      .fill("Pizza top left");
    await page.getByRole("button", { name: "Save prompt" }).click();
    await expect(page.getByText(/Prompt saved/)).toBeVisible();
    await expect(
      guest.getByText("Pizza top left", { exact: true }),
    ).toHaveCount(0);
    await admin.getByRole("button", { name: "End stage early" }).click();
    await expect(
      guest.getByText("Pizza top left", { exact: true }),
    ).toBeVisible();
    await guest.getByRole("button", { name: "Row 1, column 1: empty" }).click();
    await expect(
      page.getByRole("group", { name: "Team scene" }).getByText("Pizza"),
    ).toBeVisible();
    await admin.getByRole("button", { name: "End stage early" }).click();
    await expect(
      guest.getByRole("group", { name: "Original scene" }),
    ).toBeVisible();
    await expect(guest.getByText("1/5 props matched")).toBeVisible();

    await admin
      .getByRole("button", { name: "Start Water Cooler Majority" })
      .click();
    await expect(
      guest.getByRole("heading", { name: "What would This Dot save first?" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "The coffee machine" }).click();
    await guest.getByRole("button", { name: "The coffee machine" }).click();
    await expect(guest.getByText(/2\/2 teammates responded/)).toBeVisible();
    await admin.getByRole("button", { name: "End stage early" }).click();
    await expect(guest.getByText(/What did most people pick/)).toBeVisible();
    await expect(
      guest.getByRole("button", { name: "The coffee machine" }),
    ).toHaveAttribute("aria-pressed", "false");
    await guest.getByRole("button", { name: "The coffee machine" }).click();
    await expect(page.getByText(/1\/2 teammates responded/)).toBeVisible();
    for (const label of [
      /QUESTION 2 OF 3 · VOTE/,
      /QUESTION 2 OF 3 · PREDICT/,
      /QUESTION 3 OF 3 · VOTE/,
      /QUESTION 3 OF 3 · PREDICT/,
      "1/3 predictions",
    ]) {
      await admin.getByRole("button", { name: "End stage early" }).click();
      await expect(page.getByText(label)).toBeVisible();
    }
    await page.getByRole("button", { name: "See all Dot awards" }).click();
    await expect(
      page
        .getByRole("dialog", { name: "The Dots" })
        .getByText("Water Cooler Majority"),
    ).toBeVisible();
    await page.request.post("/api/leave");
    await context.request.post("/api/leave");
    await expect(admin.getByLabel("Online now", { exact: true })).toHaveText(
      "0",
    );
    const retained = await (await admin.request.get("/api/admin/state")).json();
    expect(retained.game.results).not.toBeNull();
    expect(retained.game.game).toBe("water");
    expect(retained.peak).toBeGreaterThanOrEqual(2);
  } finally {
    await page.request.post("/api/leave");
    await context.request.post("/api/leave");
    await admin.close();
    await context.close();
  }
});
