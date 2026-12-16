import { expect, test, type Page } from "@playwright/test";
import { DISCO_FLOOR } from "../shared/constants";
import type { AdminSnapshot } from "../shared/event";

async function join(page: Page, name: string) {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Access code" }).fill("dot10");
  await page.getByRole("button", { name: "Enter office", exact: true }).click();
  await page.getByRole("textbox", { name: "Your first name" }).fill(name);
  await expect(page.getByRole("combobox", { name: "Room" })).toHaveCount(0);
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toHaveText(name);
}

const viewLink = (page: Page, name: string) => page.getByRole("link", { name, exact: true });

test("admins can disable player-started Dance-offs independently of hosted rounds", async ({ page: admin, browser }, info) => {
  const player = await browser.newPage();
  const button = (name: string) => admin.getByRole("button", { name, exact: true });
  const toggle = admin.getByRole("checkbox", { name: "Allow player-started Dance-offs" });
  const stats = async (): Promise<AdminSnapshot<"group-games">> =>
    (await admin.request.get("/api/admin/state?view=group-games")).json();
  const dance = () => player.evaluate(async () => (await import("/src/game/net.ts")).net.latest!.danceOff);
  const invite = player.getByRole("button", { name: "Start dance-off" });
  let original: boolean | undefined;
  try {
    await admin.goto("/admin#group-games");
    await admin.getByLabel("Admin password").fill("DotHQ-Event-2026!");
    await button("Sign in").click();
    await expect(toggle).toBeVisible();
    original = (await stats()).localDanceEnabled;
    if (!original) await toggle.click();
    await expect(toggle).toBeChecked();
    const endpoint = "/api/admin/action";
    expect((await player.request.post(endpoint, { data: { action: "set-local-dance", enabled: false } })).status()).toBe(401);
    expect((await admin.request.post(endpoint, { data: { action: "set-local-dance", enabled: "false" } })).status()).toBe(400);
    await join(player, "DiscoGuest");
    const playerId = await player.evaluate(async () => (await import("/src/game/net.ts")).net.selfId);
    expect((await admin.request.post(endpoint, { data: { action: "move", from: 1, to: DISCO_FLOOR, playerId } })).ok()).toBe(true);
    await invite.click();
    await expect.poll(dance).toMatchObject({ phase: "joining", localEnabled: true });
    await toggle.click();
    await expect.poll(dance).toMatchObject({ phase: "idle", localEnabled: false, participants: [] });
    await expect(invite).toHaveCount(0);
    await player.evaluate(async () => (await import("/src/game/net.ts")).net.danceOff({ action: "start" }));
    await expect(player.getByText("Player-started Dance-offs are turned off.")).toBeVisible();
    expect((await dance()).phase).toBe("idle");
    await admin.reload();
    await expect(toggle).not.toBeChecked();
    await admin.locator(".admin-group-game").filter({ has: toggle }).screenshot({ path: info.outputPath("dance-toggle.png") });

    await admin.getByLabel("Start hosted games as practice").check();
    await button("Prepare Dance-off").click();
    await expect.poll(dance).toMatchObject({ phase: "prepared", hosted: true, localEnabled: false });
    const { roundId } = await dance();
    await button("Start game").click();
    await expect(player.getByRole("region", { name: "Dance-off countdown" })).toBeVisible();
    for (const enabled of [true, false]) {
      await toggle.click();
      await expect.poll(dance).toMatchObject({ roundId, hosted: true, localEnabled: enabled, participants: [{ id: playerId }] });
    }
    await button("End Dance-off").click();
    await player.getByRole("button", { name: "Close leaderboard" }).click();
    await expect.poll(dance).toMatchObject({ phase: "idle", localEnabled: false });
    await expect(invite).toHaveCount(0);
    await toggle.click();
    await invite.click();
    await expect.poll(dance).toMatchObject({ phase: "joining", localEnabled: true });
    await player.getByRole("button", { name: "Leave round" }).click();
    await expect.poll(dance).toMatchObject({ phase: "idle" });
  } finally {
    if (original !== undefined) {
      const current = await stats();
      if (current.hostedLobby?.game === "dance-off")
        await admin.request.post("/api/admin/action", { data: { action: "cancel-game", lobbyId: current.hostedLobby.id } });
      else if (current.danceOff)
        await admin.request.post("/api/admin/action", { data: { action: "end-dance", roundId: current.danceOff.id } });
      await admin.request.post("/api/admin/action", { data: { action: "set-local-dance", enabled: original } });
    }
    await player.request.post("/api/leave");
    await player.close();
    await admin.request.post("/api/admin/logout");
  }
});

test("sidebar navigation loads only the selected dashboard view and revalidates standings", async ({ page }) => {
  await page.setViewportSize({ width: 740, height: 375 });
  await page.clock.install();
  const reads: string[] = [];
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.pathname === "/api/admin/state") reads.push(url.searchParams.get("view") ?? "all");
  });
  await page.goto("/admin");
  const signIn = page.getByRole("button", { name: "Sign in", exact: true });
  await expect(signIn).toBeInViewport({ ratio: 1 });
  await page.getByLabel("Admin password").fill("DotHQ-Event-2026!");
  const overview = page.waitForResponse("**/api/admin/state?view=overview");
  await signIn.click();
  const attendance = await (await overview).json();
  expect(Object.keys(attendance).sort()).toEqual(
    ["active", "away", "capacity", "inOffice", "online", "peak", "updatedAt", "view"],
  );
  await expect(page.getByRole("button", { name: "Sign out" })).toBeInViewport({ ratio: 1 });
  await expect(page.locator("#overview")).toBeVisible();
  await expect(page.locator(".admin-panel")).toHaveCount(0);
  expect((await page.request.get("/api/admin/state?view=unknown")).status()).toBe(400);
  await page.setViewportSize({ width: 690, height: 825 });

  for (const [name, view, field] of [
    ["Blackout", "blackout", "blackout"],
    ["Group games", "group-games", "hostedLobby"],
    ["Players", "players", "players"],
    ["Leaderboard", "event-standings", "eventStandings"],
  ]) {
    const link = viewLink(page, name);
    const response = page.waitForResponse("**/api/admin/state?view=" + view);
    await link.click();
    const data = await (await response).json();
    expect(data.view).toBe(view);
    expect(data).toHaveProperty(field);
    for (const unrelated of ["blackout", "hostedLobby", "players", "eventStandings"].filter(key => key !== field))
      expect(data).not.toHaveProperty(unrelated);
    await expect(link).toHaveAttribute("aria-current", "page");
    await expect(page.locator("main > section")).toHaveCount(1);
    await expect(page.locator("main > section")).toHaveId(view);
    await expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeInViewport();
  }

  await page.locator(".event-scoring summary").click();
  reads.length = 0;
  const revalidation = page.waitForResponse("**/api/admin/state?view=event-standings");
  await page.clock.fastForward(2100);
  expect((await revalidation).status()).toBe(304);
  expect(reads).toEqual(["event-standings"]);
  await expect(page.locator(".event-scoring-table")).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel("Search players")).toBeVisible();
  reads.length = 0;
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.clock.fastForward(6000);
  expect(reads).toEqual([]);
  const resumed = page.waitForResponse("**/api/admin/state?view=players");
  await page.evaluate(() => {
    Reflect.deleteProperty(document, "visibilityState");
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await resumed;
  expect(reads).toEqual(["players"]);
  await page.goForward();
  await expect(page.locator("#event-standings")).toBeVisible();
  await page.goto("/admin#unknown");
  await expect(viewLink(page, "Overview")).toHaveAttribute("aria-current", "page");
  expect(reads).not.toContain("all");
});

test("admin password protects live attendance and refresh preserves one participant", async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  // Keep the two WebGL clients small while the dashboard checks attendance.
  const viewport = { width: 640, height: 400 };
  const first = await browser.newPage({ viewport });
  const second = await browser.newPage({ viewport });
  try {
    expect((await page.request.get("/api/admin/state?view=players")).status()).toBe(401);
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
    await expect(
      first.getByRole("button", { name: "Invite a coworker" }),
    ).toHaveCount(0);
    await first.bringToFront();
    await first.getByRole("button", { name: "Exit", exact: true }).click();
    await expect(first.getByRole("dialog", { name: "Leave the office" })).toBeVisible();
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
      { timeout: 25_000 },
    );
    await expect(first.getByRole("dialog", { name: "Leave the office" })).toHaveCount(0);
    await expect(page.getByLabel("Online now", { exact: true })).toHaveText(
      "2",
    );
    await viewLink(page, "Players").click();
    await expect(
      page.locator("#players").getByRole("row").filter({ hasText: "EventAlice" }),
    ).toHaveCount(1);
    await page.reload();
    await expect(viewLink(page, "Players")).toHaveAttribute("aria-current", "page");
    await page.getByLabel("Search players").fill("EventAlice");
    await expect(
      page.locator("#players").getByRole("row").filter({ hasText: "EventBob" }),
    ).toHaveCount(0);
    await expect(
      page.locator("#players").getByRole("row").filter({ hasText: "EventAlice" }),
    ).toHaveCount(1);
    await page.getByLabel("Search players").fill("");
    await page.evaluate(() => document.fonts.ready);
    for (const width of [1440, 950, 690, 390, 320]) {
      await page.setViewportSize({ width, height: 825 });
      const officeActions = page.getByRole("button", { name: "Office-wide actions" });
      if (width <= 390) {
        await expect(page.getByLabel("Source floor")).toBeHidden();
        await expect(page.getByRole("button", { name: "Move EventAlice" })).toBeInViewport();
        await officeActions.click();
      }
      const layout = await page.locator("#players").evaluate(panel => {
        const floorFields = Array.from(panel.querySelectorAll(".admin-bulk-transfer select"),
          field => field.getBoundingClientRect());
        return {
          floorFields,
          windowScroll: window.scrollY,
          overflow: [panel, panel.parentElement!, panel.querySelector("table")!]
            .some(el => el.scrollWidth > el.clientWidth),
          lastColumn: panel.querySelector("tbody tr td:last-child")!.getBoundingClientRect().right,
          panelRight: panel.getBoundingClientRect().right,
        };
      });
      expect(layout.windowScroll).toBe(0);
      expect(layout.overflow, `Players overflow at ${width}px`).toBe(false);
      expect(layout.lastColumn).toBeLessThanOrEqual(layout.panelRight);
      const [source, destination] = layout.floorFields;
      expect(source.top).toBe(destination.top);
      expect(source.right).toBeLessThan(destination.left);
      expect(source.height).toBeGreaterThanOrEqual(35);
      await expect(viewLink(page, "Players")).toBeInViewport();
      if (width <= 390) await officeActions.click();
    }
    await page.getByLabel("Destination for EventAlice").selectOption("2");
    const move = page.waitForResponse("**/api/admin/action?view=players");
    await page.getByRole("button", { name: "Move EventAlice", exact: true }).click();
    const { stats } = await (await move).json();
    expect(stats.view).toBe("players");
    expect(stats).not.toHaveProperty("eventStandings");
    expect(stats.players).toContainEqual(expect.objectContaining({ name: "EventAlice", floor: 2 }));
    await expect(page.locator("#players").getByRole("row").filter({ hasText: "EventAlice" })).toContainText("Floor 2");
    await viewLink(page, "Players").click();
    await expect(page.getByRole("heading", { level: 1, name: "Players" })).toBeInViewport();
    await page.setViewportSize({ width: 390, height: 844 });
    await viewLink(page, "Leaderboard").click();
    const standings = page.getByRole("table", { name: "Event coin standings" });
    const player = standings.getByRole("button", { name: "EventAlice", exact: true }).first();
    await expect(player).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await player.click();
    await expect(player).toHaveAttribute("aria-expanded", "true");
    expect(await standings.evaluate(table => table.scrollWidth <= table.parentElement!.clientWidth)).toBe(true);
    await viewLink(page, "Overview").click();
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
