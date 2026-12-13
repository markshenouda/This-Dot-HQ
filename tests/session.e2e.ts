import { expect, test, type Page } from "@playwright/test";

async function join(page: Page, name: string) {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Access code" }).fill("dot18");
  await page.getByRole("button", { name: "Enter office", exact: true }).click();
  await page.getByRole("textbox", { name: "Your first name" }).fill(name);
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toHaveText(name);
}

async function self(page: Page) {
  return page.evaluate(() => {
    const net = (window as any).__officeNet;
    const player = net?.latest?.players.find((entry: { id: string }) => entry.id === net.selfId);
    return player && { x: player.x, y: player.y, floor: player.floor, connected: player.connected };
  });
}

async function adminState(admin: Page) {
  return (await admin.request.get("/api/admin/state")).json();
}

test("a hidden tab keeps its place; closing or leaving returns to reception", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const admin = await browser.newPage();
  const name = `AwayTest${Date.now().toString().slice(-6)}`;
  try {
    await admin.goto("/admin");
    await admin.getByLabel("Admin password").fill("DotHQ-Event-2026!");
    await admin.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(admin.getByRole("heading", { name: "Event overview" })).toBeVisible();

    await join(page, name);
    const before = await self(page);
    expect(before).not.toBeNull();
    await expect.poll(async () => (await adminState(admin)).players
      .find((player: { name: string }) => player.name === name)?.status)
      .toBe("active");

    const soundOn = page.getByRole("button", { name: "Mute game audio" });
    await expect(soundOn).toHaveAttribute("aria-pressed", "false");
    await soundOn.click();
    await expect(page.getByRole("button", { name: "Unmute game audio" }))
      .toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Unmute game audio" }).click();
    await expect(soundOn).toHaveAttribute("aria-pressed", "false");

    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    // The office stays on screen; a background tab is away, not a lobby visit.
    await expect(page.locator(".scene-name.is-local")).toHaveText(name);
    await expect(page.getByText("Connection lost. Join the event again when you’re ready.")).toHaveCount(0);
    await expect.poll(async () => (await adminState(admin)).players
      .find((player: { name: string }) => player.name === name)?.status)
      .toBe("away");

    // The old implementation removed the player after 20 seconds.
    await page.waitForTimeout(22_000);
    const retained = await adminState(admin);
    expect(retained.players.find((player: { name: string }) => player.name === name)?.status).toBe("away");
    expect(retained.away).toBeGreaterThanOrEqual(1);

    await page.evaluate(() => {
      delete (document as any).visibilityState;
      delete (document as any).hidden;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect.poll(async () => (await self(page))?.connected).toBe(true);
    const after = await self(page);
    expect(after).toEqual(expect.objectContaining({
      floor: before!.floor,
      x: before!.x,
      y: before!.y,
    }));
    await expect.poll(async () => (await adminState(admin)).players
      .find((player: { name: string }) => player.name === name)?.status)
      .not.toBe("away");

    // A refresh is a soft resume too.
    await page.reload();
    await expect(page.locator(".scene-name.is-local")).toHaveText(name);
    await expect.poll(async () => (await self(page))?.connected).toBe(true);
    const reloaded = await self(page);
    expect(reloaded).toEqual(expect.objectContaining({
      floor: before!.floor,
      x: before!.x,
      y: before!.y,
    }));

    // The host can broadcast a line and gather everyone at reception.
    await admin.getByRole("link", { name: "Players", exact: true }).click();
    await admin.getByLabel("Announcement").fill("Photo time at reception");
    await admin.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.getByText("Photo time at reception", { exact: true })).toBeVisible();
    await expect.poll(() => page.title()).toContain("Photo time at reception");
    const current = (await adminState(admin)).players.find((player: { name: string }) => player.name === name);
    await admin.request.post("/api/admin/action", {
      data: { action: "move", from: 1, to: 2, playerId: current.id },
    });
    await expect(page.locator(".floor-status")).toContainText("2F Team Rooms");
    const gather = admin.getByRole("button", { name: "Gather everyone at reception" });
    await expect(gather).toBeEnabled();
    await gather.click();
    await expect(page.locator(".floor-status")).toContainText("1F Reception");
    const gathered = await self(page);
    expect(gathered?.floor).toBe(1);
    expect(gathered?.x).toBeGreaterThan(-4);
    expect(gathered?.x).toBeLessThan(5);
    expect(gathered?.y).toBeGreaterThan(6);
    expect(gathered?.y).toBeLessThan(9);

    // Confirming Exit releases the player's place immediately.
    await page.getByRole("button", { name: "Exit", exact: true }).click();
    await page.getByRole("dialog", { name: "Leave the office" })
      .getByRole("button", { name: "Leave office" }).click();
    await expect(page.getByRole("button", { name: "Enter office", exact: true })).toBeVisible();
    await expect.poll(async () => (await adminState(admin)).players
      .some((player: { name: string }) => player.name === name)).toBe(false);

    // Entering the code again starts a fresh place at reception.
    await page.getByRole("textbox", { name: "Access code" }).fill("dot18");
    await page.getByRole("button", { name: "Enter office", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Your first name" })).toBeVisible();
    await page.getByRole("textbox", { name: "Your first name" }).fill(name);
    await page.getByRole("button", { name: "Enter the office" }).click();
    await expect(page.locator(".scene-name.is-local")).toHaveText(name);
    const respawn = await self(page);
    expect(respawn?.floor).toBe(1);
    expect(respawn?.x).toBeGreaterThan(-4);
    expect(respawn?.x).toBeLessThan(5);
    expect(respawn?.y).toBeGreaterThan(6);
    expect(respawn?.y).toBeLessThan(9);

    // Closing the document is a hard exit after the short refresh grace.
    await page.evaluate(() => (window as any).__officeNet?.pageHide());
    await page.waitForTimeout(6_000);
    expect((await page.request.get("/api/session")).status()).toBe(204);
    await page.reload();
    await expect(page.getByRole("button", { name: "Enter office", exact: true })).toBeVisible();
  } finally {
    await page.evaluate(async () => {
      await (window as any).__officeNet?.leave();
    }).catch(() => {});
    await admin.close();
  }
});
