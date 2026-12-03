import { expect, test } from "@playwright/test";

test("hosts an invite-only offsite and plays all three games with a guest", async ({ page, browser }) => {
  const context = await browser.newContext();
  try {
    await page.goto("/");
    await page.getByRole("button", { name: "Join", exact: true }).click();
    await page.getByRole("textbox", { name: "Your name" }).fill("Offsite Host");
    await page.getByRole("combobox", { name: "Room" }).selectOption("offsite");
    await page.getByRole("button", { name: "Host offsite" }).click();
    await expect(page.getByRole("button", { name: "Offsite games" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Chat", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Game menu" }).click();
    await page.getByRole("button", { name: "Invite a coworker" }).click();
    const invite = await page.getByRole("textbox", { name: "Invite link" }).inputValue();
    await page.getByRole("button", { name: "Close invite" }).click();

    const guest = await context.newPage();
    await guest.goto(invite);
    await guest.getByRole("button", { name: "Join", exact: true }).click();
    await guest.getByRole("textbox", { name: "Your name" }).fill("Offsite Guest");
    await expect(guest.getByRole("textbox", { name: "Invite code" })).not.toHaveValue("");
    await guest.getByRole("button", { name: "Join offsite" }).click();
    await expect(guest.getByRole("button", { name: "Chat", exact: true })).toHaveCount(0);
    await guest.getByRole("button", { name: "Offsite games" }).click();
    await expect(guest.getByText("Waiting for the host to start a game.")).toBeVisible();
    await expect(guest.getByRole("button", { name: "Start Dot Raid" })).toHaveCount(0);

    await page.getByRole("button", { name: "Offsite games" }).click();
    await page.getByRole("button", { name: "Start Dot Raid" }).click();
    await expect(guest.getByRole("heading", { name: "Smoke in the kitchen" })).toBeVisible();
    await page.getByRole("button", { name: /Use Photosynth Boost/ }).click();
    await guest.getByRole("button", { name: /Evolve to Dotflare/ }).click();
    await expect(page.getByText(/2\/2 teammates ready/)).toBeVisible();
    await page.getByRole("button", { name: "End stage early" }).click();
    await expect(guest.getByRole("heading", { name: "Dotflare", exact: true })).toBeVisible();
    await expect(page.getByText(/Wave 1 · 2\/2 power · Cleared/)).toBeVisible();
    await page.getByRole("button", { name: "End stage early" }).click();
    await expect(page.getByRole("heading", { name: "Final power surge" })).toBeVisible();
    await page.getByRole("button", { name: "End stage early" }).click();
    await expect(page.getByText("1/3 waves cleared")).toBeVisible();

    await page.getByRole("button", { name: "Start Prompt Telephone" }).click();
    await expect(page.getByRole("group", { name: "Secret scene" })).toBeVisible();
    await expect(guest.getByRole("group", { name: "Secret scene" })).toHaveCount(0);
    await page.getByRole("textbox", { name: "Your prompt" }).fill("Pizza top left");
    await page.getByRole("button", { name: "Save prompt" }).click();
    await expect(page.getByText(/Prompt saved/)).toBeVisible();
    await expect(guest.getByText("Pizza top left", { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "End stage early" }).click();
    await expect(guest.getByText("Pizza top left", { exact: true })).toBeVisible();
    await guest.getByRole("button", { name: "Row 1, column 1: empty" }).click();
    await expect(page.getByRole("group", { name: "Team scene" }).getByText("Pizza")).toBeVisible();
    await page.getByRole("button", { name: "End stage early" }).click();
    await expect(guest.getByRole("group", { name: "Original scene" })).toBeVisible();
    await expect(guest.getByText("1/5 props matched")).toBeVisible();

    await page.getByRole("button", { name: "Start Water Cooler Majority" }).click();
    await expect(guest.getByRole("heading", { name: "What would This Dot save first?" })).toBeVisible();
    await page.getByRole("button", { name: "The coffee machine" }).click();
    await guest.getByRole("button", { name: "The coffee machine" }).click();
    await expect(guest.getByText(/2\/2 teammates responded/)).toBeVisible();
    await page.getByRole("button", { name: "End stage early" }).click();
    await expect(guest.getByText(/What did most people pick/)).toBeVisible();
    await expect(guest.getByRole("button", { name: "The coffee machine" })).toHaveAttribute("aria-pressed", "false");
    await guest.getByRole("button", { name: "The coffee machine" }).click();
    await expect(page.getByText(/1\/2 teammates responded/)).toBeVisible();
    for (const label of [/QUESTION 2 OF 3 · VOTE/, /QUESTION 2 OF 3 · PREDICT/, /QUESTION 3 OF 3 · VOTE/, /QUESTION 3 OF 3 · PREDICT/, "1/3 predictions"]) {
      await page.getByRole("button", { name: "End stage early" }).click();
      await expect(page.getByText(label)).toBeVisible();
    }
    await page.getByRole("button", { name: "See all Dot awards" }).click();
    await expect(page.getByRole("dialog", { name: "The Dots" }).getByText("Water Cooler Majority")).toBeVisible();
  } finally {
    await context.close();
  }
});
