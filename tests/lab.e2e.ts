import { expect, test } from "@playwright/test";

type LabWindow = Window & {
  __lab?: {
    state: () => Record<string, unknown>;
    pause: () => void;
    run: (seconds: number) => void;
  };
};

test("the firewall floor clock runs out in virtual time", async ({ page }) => {
  await page.goto("/lab.html?game=firewall-floor&seed=7");
  await page.waitForFunction(() => Boolean((window as unknown as LabWindow).__lab));

  const before = await page.evaluate(() => (window as unknown as LabWindow).__lab!.state());
  expect(before.finished).not.toBe(true);

  await page.evaluate(() => {
    const lab = (window as unknown as LabWindow).__lab!;
    lab.pause();
    lab.run(61);
  });

  const after = await page.evaluate(() => (window as unknown as LabWindow).__lab!.state());
  expect(after.finished).toBe(true);
  expect(String(after.feedback ?? "")).toContain("Board");
});

test("cup catch mounts the real activity and publishes its HUD", async ({ page }) => {
  await page.goto("/lab.html?game=cup-catch&seed=3");
  await page.waitForFunction(() => Boolean((window as unknown as LabWindow).__lab));

  const state = await page.evaluate(() => {
    const lab = (window as unknown as LabWindow).__lab!;
    lab.pause();
    return lab.state();
  });

  expect(state.lives).toBe(3);
  expect(String(state.hint ?? "")).toContain("Move cup");
  expect(String(state.score)).toBe("0");
});
