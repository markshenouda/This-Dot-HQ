import { expect, test, type Page } from "@playwright/test";

async function join(page: Page, name: string) {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Access code" }).fill("dot18");
  await page.getByRole("button", { name: "Enter office", exact: true }).click();
  await page.getByRole("textbox", { name: "Your first name" }).fill(name);
  await expect(page.getByRole("combobox", { name: "Room" })).toHaveCount(0);
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toHaveText(name);
}

test("admin password protects live attendance and refresh preserves one participant", async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const first = await browser.newPage();
  const second = await browser.newPage();
  try {
    expect((await page.request.get("/api/admin/state")).status()).toBe(401);
    expect((await page.request.post("/api/admin/logout")).status()).toBe(401);
    await page.goto("/admin");
    await page.getByLabel("Admin password").fill("wrong-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("alert")).toHaveText("Incorrect password.");
    await page.getByLabel("Admin password").fill("DotHQ-Event-2026!");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Event overview" }),
    ).toBeVisible();
    await expect(page.getByLabel("Online now", { exact: true })).toHaveText(
      "0",
    );
    expect(
      (await page.context().cookies()).find(
        (cookie) => cookie.name === "event_admin",
      )?.httpOnly,
    ).toBe(true);
    expect(
      (
        await page.request.post("/api/admin/logout", {
          headers: { Origin: "https://another-site.example" },
        })
      ).status(),
    ).toBe(403);
    // The high-water mark survives earlier sessions on a reused local server.
    const previousPeak = (await (await page.request.get("/api/admin/state")).json()).peak;
    await join(first, "EventAlice");
    await join(second, "EventBob");
    await expect(
      first
        .locator(".scene-name:not(.is-local)")
        .filter({ hasText: "EventBob" }),
    ).toBeVisible();
    await expect(first.locator(".scene-name.is-npc")).toHaveCount(0);
    await first.getByRole("button", { name: "Game menu" }).click();
    await expect(
      first.getByRole("button", { name: "Invite a coworker" }),
    ).toHaveCount(0);
    await expect(page.getByLabel("Online now", { exact: true })).toHaveText(
      "2",
    );
    await expect(
      page.getByLabel("Actively playing", { exact: true }),
    ).toHaveText("2");
    await expect(page.getByLabel("Peak online", { exact: true })).toHaveText(
      String(Math.max(2, previousPeak)),
    );
    await expect(page.locator(".scene-layer canvas")).toHaveCount(0);
    await first.reload();
    await expect(first.locator(".scene-name.is-local")).toHaveText(
      "EventAlice",
    );
    await expect(page.getByLabel("Online now", { exact: true })).toHaveText(
      "2",
    );
    await expect(
      page.locator("#players").getByRole("row").filter({ hasText: "EventAlice" }),
    ).toHaveCount(1);
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Event overview" }),
    ).toBeVisible();
    await page.getByLabel("Search players").fill("EventAlice");
    await expect(
      page.locator("#players").getByRole("row").filter({ hasText: "EventBob" }),
    ).toHaveCount(0);
    await expect(
      page.locator("#players").getByRole("row").filter({ hasText: "EventAlice" }),
    ).toHaveCount(1);
    await page.getByLabel("Search players").fill("");
    await page.screenshot({
      path: "test-results/admin-desktop.png",
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByLabel("Online now", { exact: true })).toBeVisible();
    await page.screenshot({
      path: "test-results/admin-mobile.png",
      fullPage: true,
    });
    await first.request.post("/api/leave");
    await expect(page.getByLabel("Online now", { exact: true })).toHaveText(
      "1",
    );
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByLabel("Admin password")).toBeVisible();
    expect((await page.request.get("/api/admin/state")).status()).toBe(401);
  } finally {
    await first.request.post("/api/leave");
    await second.request.post("/api/leave");
    await first.close();
    await second.close();
  }
});
