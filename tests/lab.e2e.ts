import { expect, test } from "@playwright/test";

type LabWindow = Window & {
  __lab?: {
    state: () => Record<string, unknown>;
    pause: () => void;
    run: (seconds: number) => void;
    primary: () => void;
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

test("Sticker Flick counts five launches even on double taps and resets for replay", async ({ page }) => {
  await page.goto("/lab.html?game=sticker-flick&seed=11");
  await page.waitForFunction(() => Boolean((window as unknown as LabWindow).__lab));
  const [opening, first, end, replay] = await page.evaluate(() => {
    const lab = (window as unknown as LabWindow).__lab!;
    lab.pause();
    const opening = lab.state();
    lab.primary();
    lab.primary();
    lab.run(1.2);
    const first = lab.state();
    for (let shot = 1; shot < 5; shot++) {
      lab.primary();
      lab.run(1.2);
    }
    const end = lab.state();
    lab.primary();
    return [opening, first, end, lab.state()];
  });
  expect(opening).toMatchObject({ progress: "0 / 5 stickers", busy: false });
  expect(first).toMatchObject({ progress: "1 / 5 stickers", busy: false });
  expect(end).toMatchObject({ progress: "5 / 5 stickers", finished: true, action: "Play again" });
  expect(replay).toMatchObject({ progress: "0 / 5 stickers", score: "0", busy: false });
});
