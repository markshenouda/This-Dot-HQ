import { expect, test } from "@playwright/test";

test("event games are unavailable while the office and attendance still work", async ({
  page,
  browser,
}) => {
  const admin = await browser.newPage();
  const messageTypes: string[] = [];
  page.on("websocket", (socket) => {
    socket.on("framereceived", ({ payload }) => {
      const message = JSON.parse(String(payload));
      messageTypes.push(message.type);
    });
  });
  try {
    await page.goto("/");
    await page.getByRole("textbox", { name: "Access code" }).fill("dot18");
    await page.getByRole("button", { name: "Enter office", exact: true }).click();
    await page.getByRole("textbox", { name: "Your first name" }).fill("OfficeExplorer");
    await page.getByRole("button", { name: "Enter the office" }).click();
    await expect(page.locator(".scene-name.is-local")).toHaveText("OfficeExplorer");
    const controls = page.getByRole("toolbar", { name: "Office controls" });
    await expect(controls.getByRole("button")).toHaveCount(3);
    await expect(controls.getByRole("button", { name: "Exit", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Event games" })).toHaveCount(0);

    await admin.goto("/admin");
    await admin.getByLabel("Admin password").fill("DotHQ-Event-2026!");
    await admin.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(admin.getByRole("heading", { name: "Event overview" })).toBeVisible();
    await expect(admin.getByLabel("Online now", { exact: true })).toHaveText("1");
    await admin.getByRole("link", { name: "Players", exact: true }).click();
    await expect(admin.locator("#players").getByRole("row").filter({ hasText: "OfficeExplorer" })).toBeVisible();
    await admin.getByRole("link", { name: "Group games", exact: true }).click();
    await expect(admin.locator("#group-games")).toBeVisible();
    await expect(admin.getByRole("link", { name: "Team games" })).toHaveCount(0);
    await expect(admin.getByRole("heading", { name: "Team games" })).toHaveCount(0);
    await expect(admin.getByRole("button", { name: "Start game" })).toHaveCount(0);
    await expect(admin.getByRole("button", { name: /End stage early/ })).toHaveCount(0);
    const retiredCommand = await admin.request.post("/api/admin/command", {
      data: { action: "start", game: "raid", stageId: 0 },
    });
    expect(retiredCommand.status()).toBe(404);
    const stats = await (await admin.request.get("/api/admin/state")).json();
    expect(stats).not.toHaveProperty("game");
    await expect(page.getByRole("dialog", { name: "Event games" })).toHaveCount(0);

    await page.reload();
    await expect(page.locator(".scene-name.is-local")).toHaveText("OfficeExplorer");
    await expect(controls.getByRole("button")).toHaveCount(3);
    await expect(page.getByRole("button", { name: "Event games" })).toHaveCount(0);
    expect(messageTypes).toContain("snapshot");
    expect(messageTypes).not.toContain("offsite:state");
    await page.screenshot({ path: "test-results/event-games-removed.png" });
  } finally {
    await page.request.post("/api/leave");
    await admin.close();
  }
});
