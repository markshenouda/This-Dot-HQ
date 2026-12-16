import { expect, test } from "@playwright/test";

test.afterEach(async ({ page }) => {
  await page.request.post("/api/leave");
});

test("Employee ID entry loads game assets before avatar creation", async ({ page }) => {
  const requestedAssets: string[] = [];
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (/\/assets\/(models|textures|portraits)\/|this-dot-card-art\.jpg/.test(path)) requestedAssets.push(path);
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "This Dot HQ", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Enter office", exact: true })).toBeVisible();
  await expect(page.locator(".scene-layer canvas")).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Your name" })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Access code" })).toBeVisible();
  for (const label of [
    "WORKSTATION 01", "One office. Everyone together.",
    "THIS DOT HQ / OFFICE SYSTEM", "Ready to power on", "WELCOME TO YOUR WORKSTATION",
  ]) await expect(page.getByText(label, { exact: true })).toHaveCount(0);
  expect(requestedAssets).toEqual([]);
  await page.screenshot({ path: "test-results/workstation-login-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("button", { name: "Enter office", exact: true })).toBeInViewport();
  expect(await page.evaluate(() => document.querySelector(".office-entry")!.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: "test-results/workstation-login-mobile.png" });
  await page.setViewportSize({ width: 1600, height: 900 });

  await page.getByRole("textbox", { name: "Access code" }).fill("dot10");
  await page.getByRole("textbox", { name: "Access code" }).press("Enter");
  await expect(page.getByRole("progressbar", { name: "Loading office assets" })).toBeVisible();
  await expect.poll(() => requestedAssets).toContain("/assets/textures/carpet.webp");
  await expect(page.getByRole("button", { name: "Entering…", exact: true })).toBeDisabled();
  await expect(page.getByRole("heading", { name: "Your avatar", exact: true })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Your name" })).toHaveCount(0);
  await page.screenshot({ path: "test-results/workstation-boot.png" });

  await expect(page.getByRole("heading", { name: "Your avatar", exact: true })).toBeVisible({ timeout: 25_000 });
  await expect(page.locator(".avatar-preview canvas")).toBeVisible();
  expect(requestedAssets).toEqual(expect.arrayContaining([
    "/assets/textures/carpet.webp", "/assets/textures/wood.webp",
    "/assets/textures/wall.webp", "/assets/textures/sky.webp",
    "/assets/portraits/player-manager.webp",
  ]));
  await page.getByRole("textbox", { name: "Your first name" }).fill("BootVisitor");
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toHaveText("BootVisitor");
  await expect(page.locator(".loading-screen")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Exit", exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test("a failed startup stays out of avatar creation and can be retried", async ({ page }) => {
  let failTexture = true;
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/assets/textures/carpet.webp", async (route) => {
    if (failTexture) {
      failTexture = false;
      await route.abort();
    } else await route.continue();
  });
  await page.goto("/");
  await page.getByRole("textbox", { name: "Access code" }).fill("dot10");
  await page.getByRole("button", { name: "Enter office", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Couldn’t open the office.");
  await expect(page.getByRole("textbox", { name: "Your name" })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Access code" })).toHaveValue("dot10");
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your avatar", exact: true })).toBeVisible({ timeout: 25_000 });
  await expect(page.locator(".avatar-preview canvas")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(errors).toEqual([]);
});
