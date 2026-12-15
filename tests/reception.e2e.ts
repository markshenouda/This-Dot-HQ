import { expect, test, type Page } from "@playwright/test";
import type { Scene } from "three";

test.afterEach(async ({ page }) => { await page.request.post("/api/leave"); });

async function joinAtDesk(page: Page) {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Access code" }).fill("dot18");
  await page.getByRole("button", { name: "Enter office", exact: true }).click();
  await page.getByRole("textbox", { name: "Your first name" }).fill("Riley");
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toHaveText("Riley");
  await expect(page.locator(".loading-screen")).toHaveCount(0);
  const { x } = await playerPosition(page);
  // All event spawn points are on this aisle, on either side of the robot.
  if (x < 0.3 || x > 2) await walkTo(page, x < 0.3 ? "d" : "a", 1);
  await expect(page.getByRole("button", { name: /Meet DOT-01/ })).toBeVisible();
}

async function playerPosition(page: Page) {
  return page.evaluate(() => {
    const net = (window as any).__officeNet;
    const { x, y } = net.latest.players.find((player: { id: string }) => player.id === net.selfId);
    return { x, z: y } as { x: number; z: number };
  });
}

async function walkTo(page: Page, key: "a" | "d" | "w", target: number) {
  await page.keyboard.down(key);
  try {
    await expect.poll(async () => {
      const { x, z } = await playerPosition(page);
      return key === "w" ? z <= target : key === "d" ? x >= target : x <= target;
    }, { intervals: [25], timeout: 6000 }).toBe(true);
  } finally {
    await page.keyboard.up(key);
  }
}

test("a visitor can wave to DOT-01 and get game tips", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // Observe the live WebGL scene through Three's inspector hook.
  await page.addInitScript(() => {
    const scenes: Scene[] = [];
    const inspector = new EventTarget();
    inspector.addEventListener("observe", event => {
      const object = (event as CustomEvent).detail;
      if (object.isScene) scenes.push(object);
    });
    Object.assign(window, { __THREE_DEVTOOLS__: inspector, scenes });
  });
  await joinAtDesk(page);
  await page.keyboard.press("q");
  await page.getByRole("button", { name: "Wave", exact: true }).click();
  await expect(page.locator(".scene-layer .scene-emote")).toHaveText("👋");
  // They wave with opposite arms. On both raised hands the thumb should be
  // closest to the face, even when the visitor turned to walk to the desk.
  const order = ["thumb", "index", "middle", "ring", "pinky"];
  await expect.poll(() => page.evaluate(digits => {
    const { scenes } = window as typeof window & { scenes: Scene[] };
    const office = scenes.find(scene => scene.getObjectByName("avatar-Riley"))!;
    return ["avatar-Riley", "DOT-01"].map(name => {
      const model = office.getObjectByName(name)!;
      const center = model.getWorldPosition(model.position.clone());
      const raised: { name: string; distance: number }[] = [];
      model.traverseVisible(part => {
        if (!digits.includes(part.name)) return;
        const { x, y, z } = part.getWorldPosition(part.position.clone()).sub(center);
        if (y > 1.5) raised.push({ name: part.name, distance: Math.hypot(x, z) });
      });
      return raised.sort((a, b) => a.distance - b.distance).map(part => part.name);
    });
  }, order), { intervals: [50] }).toEqual([order, order]);
  if (process.env.RECEPTION_PREVIEW) await page.screenshot({ path: info.outputPath("avatar-wave.png") });
  await page.keyboard.press("e");
  const greeting = page.getByRole("dialog", { name: "DOT-01 at reception" });
  await expect(greeting).toContainText("Welcome, Riley! Need a game tip?");
  await expect(greeting.getByRole("button", { name: "Find coworkers" })).toHaveCount(0);
  await expect(page.locator(".scene-name.is-local")).toBeHidden();
  if (process.env.RECEPTION_PREVIEW) await page.screenshot({ path: info.outputPath("greeting.png") });
  await greeting.getByRole("button", { name: "Game tip" }).click();
  await expect(greeting).toContainText("Coffee Corner");
  await greeting.getByRole("button", { name: "Next tip" }).click();
  await expect(greeting).toContainText("Swag Store");
  await greeting.getByRole("button", { name: "Next tip" }).click();
  await expect(greeting).toContainText("Desk Golf");
  await greeting.getByRole("button", { name: "Next tip" }).click();
  await expect(greeting).toContainText("The Dots outside Conference Room 2 on Floor 3");
  await page.keyboard.press("Escape");
  await expect(greeting).toHaveCount(0);
  await expect(page.locator(".scene-name.is-local")).toBeVisible();
  await page.getByRole("button", { name: /Meet DOT-01/ }).click();
  await expect(greeting.getByRole("button", { name: "Game tip" })).toBeVisible();
  await greeting.getByRole("button", { name: "Close greeting" }).click();
  await expect(greeting).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the reception and desk phones have no interaction prompts", async ({ page }) => {
  await joinAtDesk(page);
  await walkTo(page, "d", 2.7);
  await page.keyboard.press("e");
  const greeting = page.getByRole("dialog", { name: "DOT-01 at reception" });
  await expect(greeting).toBeVisible();
  await greeting.getByRole("button", { name: "Close greeting" }).click();
  await expect(page.getByRole("button", { name: /Answer the reception phone/ })).toHaveCount(0);

  await walkTo(page, "a", -3.3);
  await walkTo(page, "w", 4.9);
  await expect(page.getByRole("button", { name: /Answer the desk phone/ })).toHaveCount(0);
});

test.describe("touch reception", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test("a tap opens DOT-01 and closing restores movement", async ({ page }, info) => {
    await joinAtDesk(page);
    await page.getByRole("button", { name: /Meet DOT-01/ }).tap();
    const greeting = page.getByRole("dialog", { name: "DOT-01 at reception" });
    await expect(greeting).toContainText("Welcome, Riley!");
    await expect(page.locator(".scene-name.is-local")).toBeHidden();
    await expect(greeting.getByRole("button")).toHaveCount(2);
    for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 568 }, { width: 844, height: 390 }]) {
      await page.setViewportSize(viewport);
      for (const button of await greeting.getByRole("button").all()) await expect(button).toBeInViewport({ ratio: 1 });
      if (process.env.RECEPTION_PREVIEW) await page.screenshot({ path: info.outputPath(`greeting-${viewport.width}.png`) });
    }
    await greeting.getByRole("button", { name: "Game tip" }).tap();
    await expect(greeting).toContainText("Coffee Corner");
    await greeting.getByRole("button", { name: "Close greeting" }).tap();
    await expect(greeting).toHaveCount(0);
    await expect(page.locator(".scene-name.is-local")).toBeVisible();
    await expect(page.getByRole("application", { name: "Movement joystick" })).toBeVisible();
  });
});
