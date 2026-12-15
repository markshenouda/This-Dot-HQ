import { expect, test, type Page } from "@playwright/test";
import { approachComputer } from "./computerHelpers";

test.afterEach(async ({ page }) => { await page.request.post("/api/leave"); });
async function workstation(page: Page, name: string) {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Access code" }).fill("dot18");
  await page.getByRole("button", { name: "Enter office", exact: true }).click();
  await page.getByRole("textbox", { name: "Your first name" }).fill(name);
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toHaveText(name);
  await approachComputer(page);
}
async function app(page: Page, name: string) {
  const computer = page.getByRole("dialog", { name: "Office computer", exact: true });
  await computer.getByRole("button", { name: "This Dot OS apps" }).click();
  await computer.getByRole("navigation", { name: "App launcher" }).getByRole("button", { name: new RegExp(`^${name}\\b`) }).click();
  const region = computer.getByRole("region", { name, exact: true });
  await expect(region).toBeVisible();
  return region;
}

test("desktop apps save drawings, wallpapers, avatar photos, notes and plant progress", async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
  await workstation(page, "CreativeVisitor");
  const paint = await app(page, "Dot Paint");
  await paint.getByRole("textbox", { name: "Drawing title" }).fill("My pixel flower");
  await paint.getByRole("button", { name: "Color 3", exact: true }).click();
  const canvas = paint.locator("canvas"); const box = await canvas.boundingBox();
  expect(Math.abs(box!.width - box!.height)).toBeLessThan(2);
  await page.mouse.move(box!.x + box!.width * .25, box!.y + box!.height * .25);
  await page.mouse.down(); await page.mouse.move(box!.x + box!.width * .75, box!.y + box!.height * .75, { steps: 12 }); await page.mouse.up();
  await paint.getByRole("button", { name: "Save drawing", exact: true }).click();
  await expect(paint.getByRole("status")).toHaveText("Drawing saved in File Cabinet.");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("clocked-in:branch-os:files:creativevisitor")!)[0].pixels.filter((pixel: number) => pixel !== 0).length)).toBeGreaterThan(10);
  await paint.getByRole("button", { name: "Use as wallpaper" }).click();
  expect(await page.locator(".branch-workspace").evaluate((element) => element.getAttribute("style")?.includes("data:image/png"))).toBe(true);
  await page.screenshot({ path: "test-results/apps-paint-desktop.png" });
  let cabinet = await app(page, "File Cabinet");
  await cabinet.getByRole("button", { name: "My pixel flower, drawing", exact: true }).click();
  await cabinet.getByRole("button", { name: "Open in Dot Paint" }).click();
  await expect(paint.getByRole("textbox", { name: "Drawing title" })).toHaveValue("My pixel flower");
  const notes = await app(page, "Notepad");
  await notes.getByRole("textbox", { name: "Note title" }).fill("Plant reminders");
  await notes.getByRole("textbox", { name: "Notes", exact: true }).fill("A little water and a little patience.");
  cabinet = await app(page, "File Cabinet");
  await cabinet.getByRole("button", { name: "Notes", exact: true }).click();
  await cabinet.getByRole("button", { name: "Plant reminders, note", exact: true }).click();
  await cabinet.getByRole("button", { name: "Open in Notepad" }).click();
  await expect(notes.getByRole("textbox", { name: "Notes", exact: true })).toHaveValue("A little water and a little patience.");

  const booth = await app(page, "Photo Booth");
  await expect(booth.locator(".avatar-preview canvas")).toBeVisible();
  await booth.getByRole("textbox", { name: "Photo caption" }).fill("First office portrait");
  await booth.getByRole("combobox", { name: "Photo backdrop" }).selectOption("sunset");
  await booth.getByRole("combobox", { name: "Photo filter" }).selectOption("warm");
  await booth.getByRole("button", { name: "Preview wave" }).click();
  await booth.getByRole("button", { name: "Take photo", exact: true }).click();
  await expect(booth.getByRole("status")).toHaveText("Picture saved in File Cabinet. Looking good!");
  await page.screenshot({ path: "test-results/apps-photo-booth-desktop.png" });
  cabinet = await app(page, "File Cabinet");
  await cabinet.getByRole("button", { name: "Photos", exact: true }).click();
  await cabinet.getByRole("button", { name: "First office portrait, photo", exact: true }).click();
  const preview = cabinet.getByRole("img", { name: "First office portrait", exact: true });
  expect(await preview.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBe(480);
  const download = page.waitForEvent("download"); await cabinet.getByRole("button", { name: "Download PNG" }).click();
  expect((await download).suggestedFilename()).toBe("First office portrait.png");
  await page.screenshot({ path: "test-results/apps-cabinet-desktop.png" });

  const plant = await app(page, "My Desk Plant");
  await plant.getByRole("textbox", { name: "Plant name" }).fill("Desk buddy");
  await plant.getByRole("button", { name: "blue", exact: true }).click();
  await plant.getByRole("button", { name: "Water plant", exact: true }).click();
  await expect(plant.getByRole("button", { name: "Water plant", exact: true })).toBeDisabled();
  await plant.getByRole("button", { name: "Close My Desk Plant", exact: true }).click();
  await app(page, "My Desk Plant");
  await expect(plant.getByRole("textbox", { name: "Plant name" })).toHaveValue("Desk buddy");
  await expect(plant.getByRole("button", { name: "blue", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(plant.getByRole("status")).toContainText("1 watering so far");
  await page.screenshot({ path: "test-results/apps-plant-desktop.png" });
  for (const viewport of [{ width: 320, height: 740 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport);
    for (const name of ["Dot Paint", "Photo Booth", "Office Radio", "Dot Arcade", "My Desk Plant", "File Cabinet"]) {
      const region = await app(page, name);
      await expect(region).toHaveClass(/is-maximized/);
      expect(await region.locator(".os-app").evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
      await expect(page.getByRole("button", { name: "Exit computer", exact: true })).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: `test-results/apps-${name.toLowerCase().replaceAll(" ", "-")}-${viewport.width}.png` });
    }
  }
  expect(errors).toEqual([]);
});

test("Camel Crossing keeps the play button on screen in portrait and landscape", async ({ page }) => {
  await workstation(page, "CamelPlayer");
  await page.setViewportSize({ width: 390, height: 844 });
  const camel = await app(page, "Camel Crossing");
  const start = camel.getByRole("button", { name: "Start game" });
  await expect(start).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(start).toBeInViewport({ ratio: 1 });
  await start.click();
  await expect(camel.getByRole("button", { name: "Pause", exact: true })).toBeEnabled();
  await page.keyboard.press("Space");
  await expect(camel.getByRole("button", { name: "Resume game" })).toBeInViewport({ ratio: 1 });
});

test("Web Audio radio produces sound, respects mute, and stops on close; Snake pauses between apps", async ({ page }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    const target = window as typeof window & { radioContexts: AudioContext[]; radioMeters: AnalyserNode[] };
    target.radioContexts = []; target.radioMeters = [];
    const NativeAudioContext = window.AudioContext;
    window.AudioContext = class extends NativeAudioContext {
      constructor(options?: AudioContextOptions) { super(options); target.radioContexts.push(this); }
      createAnalyser() { const meter = super.createAnalyser(); target.radioMeters.push(meter); return meter; }
    };
  });
  await workstation(page, "RadioVisitor");
  const radio = await app(page, "Office Radio");
  const contextState = () => page.evaluate(() => (window as any).radioContexts.at(-1)?.state);
  const level = () => page.evaluate(() => { const meter = (window as any).radioMeters.at(-1); if (!meter) return 0; const data = new Float32Array(meter.fftSize); meter.getFloatTimeDomainData(data); return Math.max(...data.map(Math.abs)); });
  // Ambient office audio may own contexts; the radio must add exactly its own.
  const contextsBefore = await page.evaluate(() => (window as any).radioContexts.length);
  await radio.getByRole("button", { name: "Play radio", exact: true }).click();
  await expect.poll(contextState).toBe("running");
  await expect.poll(() => page.evaluate((base) => (window as any).radioContexts.length, contextsBefore)).toBe(contextsBefore + 1);
  await expect.poll(level).toBeGreaterThan(.0001);
  await radio.getByRole("button", { name: /101.8.*Pixel FM/ }).click();
  await radio.getByRole("slider", { name: "Radio volume" }).focus(); await page.keyboard.press("ArrowRight");
  await expect(radio.getByRole("slider", { name: "Radio volume" })).toHaveValue("36");
  await radio.getByRole("button", { name: "Mute", exact: true }).click();
  await expect.poll(level).toBeLessThan(.00001);
  await radio.getByRole("button", { name: "Unmute", exact: true }).click();
  await expect.poll(level).toBeGreaterThan(.0001);
  await page.screenshot({ path: "test-results/apps-radio-desktop.png", animations: "disabled" });
  await radio.getByRole("button", { name: "Minimize Office Radio" }).click();
  await expect.poll(contextState).toBe("running");
  const arcade = await app(page, "Dot Arcade");
  await arcade.getByRole("button", { name: "Start game", exact: true }).click();
  await arcade.getByRole("button", { name: "Pause game", exact: true }).click();
  await expect(arcade.getByRole("button", { name: "Resume game", exact: true })).toBeVisible();
  await arcade.getByRole("button", { name: "Resume game", exact: true }).click();
  await app(page, "Notepad");
  await app(page, "Dot Arcade");
  await expect(arcade.getByRole("button", { name: "Resume game", exact: true })).toBeVisible();
  await page.screenshot({ path: "test-results/apps-arcade-desktop.png" });
  await app(page, "Office Radio");
  await radio.getByRole("button", { name: "Close Office Radio" }).click();
  await expect.poll(contextState).toBe("closed");
  await app(page, "Office Radio");
  await expect(radio.getByRole("button", { name: "Play radio", exact: true })).toBeVisible();
  await expect(radio.getByRole("slider", { name: "Radio volume" })).toHaveValue("36");
  await expect(radio.getByRole("button", { name: /101.8.*Pixel FM/ })).toHaveAttribute("aria-pressed", "true");
  await radio.getByRole("button", { name: "Play radio", exact: true }).click();
  await expect.poll(contextState).toBe("running");
  await page.getByRole("button", { name: "Exit computer", exact: true }).click();
  await expect.poll(contextState).toBe("closed");
});
