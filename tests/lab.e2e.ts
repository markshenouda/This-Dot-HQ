import { expect, test } from "@playwright/test";
import type { InstancedMesh, PerspectiveCamera } from "three";
import type { StationActivity, StationRound } from "../client/src/game/three/activities/StationActivity";

type LabWindow = Window & {
  __lab?: {
    state: () => StationRound;
    pause: () => void;
    run: (seconds: number) => void;
    key: (key: string, down: boolean) => boolean;
    primary: () => void;
    press: (key: string) => boolean;
    camera: PerspectiveCamera;
    activity: Pick<StationActivity, "hold" | "tap" | "group" | "joystick">;
  };
};

test("RC Grand Prix slides through the first bends, keeps the chase view and fades its tire trails", async ({ page }) => {
  await page.goto("/lab.html?game=rc-race&seed=7&paused");
  await page.waitForFunction(() => Boolean((window as LabWindow).__lab));
  const result = await page.evaluate(() => {
    const lab = (window as LabWindow).__lab!;
    const { group } = lab.activity;
    const car = group.getObjectByName("shell")!.parent!;
    const dust = group.getObjectByName("rc-dust") as InstancedMesh;
    const marks = group.getObjectByName("rc-tracks") as InstancedMesh;
    const view = () => ({
      ...lab.state(), dust: dust.count, marks: marks.count,
      angle: (car.rotation.y - Math.PI / 2) * 180 / Math.PI,
      distance: lab.camera.position.distanceTo(car.position.clone().add(group.position)),
    });
    const opening = view();
    lab.run(181 / 60);
    lab.key("w", true);
    lab.run(188 / 60);
    const straight = view();
    lab.key("a", true);
    lab.run(35 / 60);
    const corner = view();
    lab.key("a", false);
    lab.run(78 / 60);
    // Take the second left with the touch pad pushed to its diagonal limit.
    lab.key("w", false);
    lab.activity.joystick(-Math.SQRT1_2, -Math.SQRT1_2, true);
    lab.run(34 / 60);
    lab.activity.joystick(0, -1, true);
    lab.run(38 / 60);
    const exit = view();
    lab.activity.joystick(0, 0, false);
    lab.run(2);
    return { opening, straight, corner, exit, stopped: view() };
  });
  expect(result.opening).toMatchObject({ countdown: "3", marks: 0, dust: 0 });
  expect(result.straight).toMatchObject({ feedback: "Gate 1 / 9", marks: 0 });
  expect(result.straight.dust).toBeGreaterThan(0);
  expect(result.corner.angle).toBeGreaterThan(75);
  expect(result.corner.angle).toBeLessThan(95);
  expect(result.corner.distance).toBeGreaterThan(result.straight.distance * 0.9);
  expect(result.corner.marks).toBeGreaterThan(0);
  expect(result.corner.dust).toBeGreaterThan(result.straight.dust);
  expect(result.exit.feedback).toBe("Gate 3 / 9");
  expect(result.exit.angle).toBeCloseTo(180, 0);
  expect(result.stopped).toMatchObject({ marks: 0, dust: 0 });
});

test("group RC keeps both cars moving through jitter and eases back after a one-second stall", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  await page.goto("/lab.html?game=rc-race&seed=7&paused");
  await page.waitForFunction(() => Boolean((window as LabWindow).__lab));
  await page.clock.pauseAt(new Date("2026-01-01T00:00:30Z"));
  await page.evaluate(async () => {
    const { groupRcRace } = await import("/src/game/three/activities/RcRace.ts");
    const { StationActivity } = await import("/src/game/three/activities/StationActivity.ts");
    const lab = (window as LabWindow).__lab!;
    const net = (window as any).__officeNet;
    const start = net.serverNow();
    net.selfId = "local";
    const race = { id: "grid", phase: "racing", startsAt: start, endsAt: start + 300_000 };
    const sample = (ms: number) => {
      const car = {
        id: "local", number: 1, x: 2.1 - 3.6 * ms / 1000, z: -2.32, speed: 3.6, heading: Math.PI / 2,
        steering: 0, slip: 0, gate: 0, lap: 0, bumps: 0, retired: false, finishedAt: 0,
      };
      const rival = { ...car, id: "peer", number: 2, z: -2.04 };
      if (ms === 1600) rival.heading += 0.9;
      // The replay has drifted a metre beyond the server when replies return.
      const local = { ...car, x: car.x + (ms >= 1600 ? 1 : 0), driveAck: { inputAt: start, simulatedMs: ms } };
      const racers = ms >= 1600 ? [rival, local] : [local, rival];
      net.latest = { serverTime: start + ms, rcRace: { ...race, racers } };
    };
    sample(0);
    const scene = lab.activity.group.parent!;
    lab.activity.group.visible = false;
    const activity: StationActivity = new StationActivity(scene, "rc-race", groupRcRace(race.id), () => {});
    activity.key("w", true);
    activity.update(0);
    const [local, rival] = activity.group.children.filter(child => child.getObjectByName("shell"));
    const frames: number[][] = [];
    (window as any).poses = frames;
    let ms = 0;
    const timer = setInterval(() => {
      ms += 20;
      // Alternate 60 and 140 ms delivery intervals for regular 100 ms server ticks.
      if (ms <= 600 || ms >= 1600) {
        if (ms % 200 === 0) sample(ms);
        if (ms % 200 === 140) sample(ms - 40);
      }
      activity.update(0.02);
      frames.push([local.position.x, rival.position.x, rival.rotation.y]);
      if (ms === 2600) {
        clearInterval(timer);
        activity.dispose();
      }
    }, 20);
  });
  await page.clock.runFor(2600);
  const poses: number[][] = await page.evaluate(() => (window as any).poses);
  expect(poses).toHaveLength(130);
  for (const index of [0, 1]) {
    const steps = poses.slice(1).map((p, i) => poses[i][index] - p[index]);
    expect(Math.min(...steps.slice(10, 29))).toBeGreaterThan(0.055);
    expect(Math.min(...steps.slice(40, 75))).toBeGreaterThan(0.02);
    expect(Math.max(...steps.map(Math.abs))).toBeLessThan(0.125);
  }
  const turns = poses.slice(1).map((p, i) => Math.abs(p[2] - poses[i][2]));
  expect(Math.max(...turns)).toBeGreaterThan(0.04);
  expect(Math.max(...turns)).toBeLessThan(0.11);
  expect(poses.at(-1)![0]).toBeCloseTo(-3.6 * 2.6 + 1, 1);
  // Opponents follow roughly one broadcast behind the server, even across a ranking change.
  expect(poses.at(-1)![1]).toBeCloseTo(-3.6 * 2.47, 1);
});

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
