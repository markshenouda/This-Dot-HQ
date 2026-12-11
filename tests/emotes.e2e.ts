import { expect, test, type Page } from "@playwright/test";

test.afterEach(async ({ page }) => { await page.request.post("/api/leave"); });

async function join(page: Page, name: string) {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Access code" }).fill("dot18");
  await page.getByRole("button", { name: "Enter office", exact: true }).click();
  await page.getByRole("textbox", { name: "Your first name" }).fill(name);
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toHaveText(name);
}

test("Q opens a circular emote menu with keyboard, pointer and small-screen controls", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await join(page, "RadialVisitor");
  await page.keyboard.press("q");
  const wheel = page.getByRole("dialog", { name: "Office emotes", exact: true });
  await expect(page.locator(".emote-backdrop")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(page.locator(".emote-backdrop")).toHaveCSS("backdrop-filter", "none");
  await expect(wheel.locator(".emote-center")).toHaveCount(0);
  await expect(wheel.getByText("EXPRESS YOURSELF", { exact: true })).toHaveCount(0);
  await expect(wheel.getByRole("heading")).toHaveCount(0);
  await expect(wheel.getByRole("button", { name: "Close emotes" })).toHaveCount(0);
  await expect(wheel.locator(".emote-wedge-label")).toHaveCount(0);
  await expect(wheel.locator(".emote-orbit")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  const choices = wheel.getByRole("group", { name: "Choose an emote" });
  await expect(choices.locator(".emote-wedge")).toHaveCount(8);
  await expect(wheel.getByRole("button", { name: "Wave", exact: true })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(wheel.getByRole("button", { name: "Laugh", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(wheel.getByRole("button", { name: "Shrug", exact: true })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(wheel.getByRole("button", { name: "Laugh", exact: true })).toBeFocused();
  await page.screenshot({ path: "test-results/emote-wheel-desktop.png" });

  for (const viewport of [{ width: 320, height: 740 }, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport);
    const bounds = await choices.boundingBox();
    expect(Math.abs(bounds!.width - bounds!.height)).toBeLessThan(1);
    const radius = bounds!.width * .365;
    for (const button of await choices.locator(".emote-wedge").all()) {
      await expect(button).toBeInViewport({ ratio: 1 });
      const box = await button.boundingBox();
      expect(Math.abs(Math.hypot(box!.x + box!.width / 2 - bounds!.x - bounds!.width / 2,
        box!.y + box!.height / 2 - bounds!.y - bounds!.height / 2) - radius)).toBeLessThan(1);
    }
    await page.screenshot({ path: `test-results/emote-wheel-${viewport.width}.png` });
  }
  await page.keyboard.press("q");
  await expect(wheel).toHaveCount(0);
  await page.keyboard.press("q");
  await page.keyboard.press("8");
  await expect(wheel).toHaveCount(0);
  await expect(page.locator(".scene-layer .scene-emote")).toHaveText("😭");
  await page.keyboard.press("q");
  await page.keyboard.press("Escape");
  await expect(wheel).toHaveCount(0);
  await page.keyboard.press("q");
  await page.mouse.click(5, 5);
  await expect(wheel).toHaveCount(0);
  await expect(page.locator(".scene-layer .scene-emote")).toHaveCount(0);
  await page.keyboard.press("q");
  await wheel.getByRole("button", { name: "Wave", exact: true }).click();
  await expect(wheel).toHaveCount(0);
  await expect(page.locator(".scene-layer .scene-emote")).toHaveText("👋");
  expect(errors).toEqual([]);
});

test("the radial menu supports touch selection with reduced motion", async ({ browser }) => {
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 320, height: 740 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
  const page = await context.newPage();
  try {
    await join(page, "TouchEmotes");
    await page.getByRole("button", { name: "Game menu" }).tap();
    await page.getByRole("button", { name: "Emotes", exact: true }).tap();
    const wheel = page.getByRole("dialog", { name: "Office emotes", exact: true });
    await expect(wheel.locator(".emote-orbit")).toHaveCSS("animation-name", "none");
    const bounds = await wheel.locator(".emote-orbit").boundingBox();
    await page.touchscreen.tap(bounds!.x + bounds!.width / 2, bounds!.y + bounds!.height / 2);
    await expect(wheel).toHaveCount(0);
    await page.getByRole("button", { name: "Game menu" }).tap();
    await page.getByRole("button", { name: "Emotes", exact: true }).tap();
    await wheel.getByRole("button", { name: "Heart", exact: true }).tap();
    await expect(wheel).toHaveCount(0);
    await expect(page.locator(".scene-layer .scene-emote")).toHaveText("❤️");
  } finally {
    await page.request.post("/api/leave");
    await context.close();
  }
});
