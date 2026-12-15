import { expect, test } from "@playwright/test";
import type { PerspectiveCamera } from "three";
import type { StationActivity, StationRound } from "../client/src/game/three/activities/StationActivity";

type LabWindow = Window & {
  __lab?: {
    state: () => StationRound;
    pause: () => void;
    run: (seconds: number) => void;
    primary: () => void;
    press: (key: string) => boolean;
    camera: PerspectiveCamera;
    activity: Pick<StationActivity, "hold" | "tap" | "group">;
  };
};

test("retired stations cannot be launched from a Game Lab link", async ({ page }) => {
  for (const game of ["pizza-shuffle", "find-bug", "production-is-haunted"]) {
    await page.goto("/lab.html?game=" + game);
    await expect(page.locator(".lab-error")).toContainText("Unknown lab game");
    expect(await page.evaluate(() => "__lab" in window)).toBe(false);
  }
});

test("Swag Box Sprint picks all eight labeled bins, returns individual items and ships from the workshop", async ({ page }) => {
  await page.goto("/lab.html?game=swag-sprint&seed=7");
  await page.waitForFunction(() => Boolean((window as LabWindow).__lab));
  const { opening, counts, result, replay } = await page.evaluate(() => {
    const lab = (window as LabWindow).__lab!;
    lab.pause();
    const { activity, camera } = lab;
    const tap = (x: number, y: number, z: number) => {
      const point = activity.group.localToWorld(camera.position.clone().set(x, y, z)).project(camera);
      activity.tap(camera, point.x, point.y);
    };
    const bin = (id: number) => tap((id - 3.5) * 0.154, 0.11, -0.051);
    const opening = lab.state().swag!;
    const counts: number[] = [];
    for (let id = 0; id < 8; id++) {
      bin(id);
      lab.run(0.25);
      counts.push(lab.state().swag!.packedCount);
      tap(-0.48, 0.065, 0.143);
      counts.push(lab.state().swag!.packedCount);
    }
    for (let i = 0; i < opening.totalOrders; i++) {
      for (const { id, quantity } of lab.state().swag!.items) {
        for (let j = 0; j < quantity; j++) bin(id);
      }
      tap(0.42, 0.28, -0.224);
    }
    const result = lab.state();
    lab.primary();
    lab.run(0);
    return { opening, counts, result, replay: lab.state() };
  });
  expect(opening).toMatchObject({ order: 1, packedCount: 0 });
  expect(counts).toEqual(Array(8).fill([1, 0]).flat());
  expect(result).toMatchObject({ finished: true, swag: { packedCount: 0, result: { accuracy: 100, perfectOrders: 10 } } });
  expect(replay.swag).toMatchObject({ order: 1, packedCount: 0 });
});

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

test("Sticker Flick can rotate, cancel, and release once without a slider", async ({ page }) => {
  await page.goto("/lab.html?game=sticker-flick&seed=11");
  await page.waitForFunction(() => Boolean((window as unknown as LabWindow).__lab));
  const states = await page.evaluate(() => {
    const lab = (window as unknown as LabWindow).__lab!;
    lab.pause();
    lab.activity.hold("start");
    lab.run(1.3);
    const holding = lab.state();
    lab.activity.hold("cancel");
    lab.activity.hold("release");
    lab.run(0.35);
    const canceled = lab.state();
    // Lead the mug to the left edge and match its tilt during the hold.
    for (let i = 0; i < 15; i++) lab.press("arrowleft");
    lab.activity.hold("start");
    lab.run(1.45);
    lab.activity.hold("release");
    const launched = lab.state();
    lab.run(1.2);
    lab.activity.hold("release");
    lab.run(1.2);
    return { holding, canceled, launched, final: lab.state() };
  });
  expect(states.holding).toMatchObject({ progress: "0 / 5 stickers", holding: true, busy: false });
  expect(states.canceled).toMatchObject({ progress: "0 / 5 stickers", holding: false, busy: false });
  expect(states.launched).toMatchObject({ holding: false, busy: true });
  expect(states.final).toMatchObject({ progress: "1 / 5 stickers", busy: false, score: "3", feedback: "Perfect!" });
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
