import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { PHOTO_BOOTH, PHOTO_POSE_IDS } from "../shared/photoBooth";

async function joinBooth(page: Page, admin: APIRequestContext, name: string) {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Access code" }).fill("dot10");
  await page.getByRole("button", { name: "Enter office", exact: true }).click();
  await page.getByRole("textbox", { name: "Your first name" }).fill(name);
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toHaveText(name);
  const playerId = await page.evaluate(async () => (await import("/src/game/net.ts")).net.selfId);
  const moved = await admin.post("/api/admin/action", {
    data: { action: "move", playerId, from: 1, to: PHOTO_BOOTH.floor },
  });
  expect(moved.ok()).toBe(true);
  const prompt = () => page.evaluate(async () => (await import("/src/store.ts")).useGame.getState().prompt?.id);
  await expect.poll(prompt).toBe("elevator");
  await page.keyboard.down("a");
  try {
    await expect.poll(prompt, { timeout: 15_000, intervals: [50] }).toBe(PHOTO_BOOTH.id);
  } finally {
    await page.keyboard.up("a");
  }
  await page.getByRole("button", { name: /Open Photo Booth/ }).click();
  await page.getByRole("button", { name: "Join queue" }).click();
  await expect(page.getByRole("button", { name: "Relaxed", pressed: true })).toBeVisible();
  return playerId;
}

const members = (page: Page) => page.evaluate(async () =>
  (await import("/src/game/net.ts")).net.latest?.photoBooth.members);

test("group members can mix poses and expressions and see one another's choices", async ({ page, browser, request }) => {
  const peer = await browser.newPage({ reducedMotion: "reduce" });
  try {
    expect((await request.post("/api/admin/login", { data: { password: "DotHQ-Event-2026!" } })).ok()).toBe(true);
    // Long names fill the roster even on a two-person phone preview.
    const hostId = await joinBooth(page, request, "Alexandria");
    const peerId = await joinBooth(peer, request, "Christopher");
    await expect(page.getByLabel("2 of 20 places filled")).toBeVisible();
    const face = page.getByRole("group", { name: "Expression" });
    const pose = page.getByRole("group", { name: "Pose" });
    await expect(face.getByRole("button")).toHaveCount(8);
    await expect(pose.getByRole("button")).toHaveCount(8);
    await face.getByRole("button", { name: "Wink" }).click();
    await pose.getByRole("button", { name: "Wave" }).click();
    await peer.getByRole("button", { name: "Heart" }).click();
    await peer.getByRole("group", { name: "Expression" }).getByRole("button", { name: "Laugh" }).click();
    const choices = [
      { id: hostId, reaction: "wink", pose: "wave" },
      { id: peerId, reaction: "laugh", pose: "heart" },
    ];
    for (const tab of [page, peer]) await expect.poll(() => members(tab)).toEqual(choices);
    await expect(face.getByRole("button", { pressed: true })).toHaveAccessibleName("Wink");
    await expect(pose.getByRole("button", { pressed: true })).toHaveAccessibleName("Wave");
    // The moving preview must settle on the same image as the reduced-motion one.
    const preview = (tab: Page) => tab.getByRole("img", { name: "Live group portrait preview" })
      .evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
    await expect.poll(async () => await preview(page) === await preview(peer)).toBe(true);
    for (const viewport of [{ width: 1280, height: 800 }, { width: 360, height: 740 }, { width: 844, height: 390 }]) {
      await page.setViewportSize(viewport);
      await expect(page.getByRole("img", { name: "Live group portrait preview" })).toBeInViewport({ ratio: 1 });
      await expect(pose.getByRole("button", { name: "Flex" })).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole("button", { name: "Take photo" })).toBeInViewport({ ratio: 1 });
    }
    await pose.getByRole("button", { name: "Relaxed" }).click();
    await expect.poll(() => members(peer)).toEqual([{ ...choices[0], pose: "relaxed" }, choices[1]]);
    await page.getByRole("button", { name: "Exit Photo Booth" }).click();
    await expect.poll(() => members(peer)).toEqual([choices[1]]);
  } finally {
    await peer.request.post("/api/leave");
    await peer.close();
    await page.request.post("/api/leave");
    await request.post("/api/admin/logout");
  }
});

test("team photos fit up to 20 players and print the 7–6–7 preview", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/lab.html?game=cup-catch&seed=3");
  const result = await page.evaluate(async () => {
    const { PhotoBoothCamera, BOOTH_IMAGE } = await import("/src/game/three/PhotoBoothCamera.ts");
    const camera = new PhotoBoothCamera();
    const canvas = Object.assign(document.createElement("canvas"), BOOTH_IMAGE);
    const subjects = Array.from({ length: 20 }, (_, i) => ({
      id: String(i), name: `Guest${i + 1}`, preset: "custom", appearance: null, reaction: "smile", pose: "handsUp",
    }));
    try {
      camera.preview(canvas, subjects.slice(0, 6));
      const small = canvas.toDataURL();
      const clipped: string[] = [];
      const rows = new Map<number, number>();
      for (let count = 7; count <= subjects.length; count++) {
        const group = subjects.slice(0, count);
        camera.preview(canvas, group);
        rows.clear();
        for (const subject of group) {
          const avatar = camera.scene.getObjectByName("avatar-" + subject.name);
          const y = avatar.position.y;
          rows.set(y, (rows.get(y) ?? 0) + 1);
          for (const name of ["head", "left-hand", "right-hand"]) {
            const part = avatar.getObjectByName(name);
            const point = part.getWorldPosition(part.position.clone()).project(camera.camera);
            if (Math.abs(point.x) >= 1 || Math.abs(point.y) >= 1) clipped.push(`${count}: ${subject.name} ${name}`);
          }
        }
      }
      const preview = canvas.toDataURL();
      const print = new Image();
      print.src = camera.capture({ id: "team", capturedAt: 1000, subjects });
      await print.decode();
      const border = (print.width - canvas.width) / 2;
      canvas.getContext("2d")!.drawImage(print, -border, -border);
      const matches = canvas.toDataURL() === preview;
      camera.preview(canvas, subjects.slice(0, 6));
      return { clipped, rows: [...rows.values()], matches, restored: canvas.toDataURL() === small };
    } finally {
      camera.dispose();
    }
  });
  expect(result).toEqual({ clipped: [], rows: [7, 6, 7], matches: true, restored: true });
});

test("raised hands stay above and in front of the elbows in the booth", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/lab.html?game=cup-catch&seed=3");
  const arms = await page.evaluate(async () => {
    const { PhotoBoothCamera, BOOTH_IMAGE } = await import("/src/game/three/PhotoBoothCamera.ts");
    const camera = new PhotoBoothCamera();
    const canvas = Object.assign(document.createElement("canvas"), BOOTH_IMAGE);
    const samples = [];
    try {
      // Use the rendered hierarchy to check depth, which the front view hides.
      for (const preset of ["custom", "sales"]) {
        for (const pose of ["wave", "handsUp"]) {
          camera.preview(canvas, [{ id: "1", name: "Ana", preset, appearance: null, reaction: "smile", pose }]);
          for (const side of pose === "wave" ? ["left"] : ["left", "right"]) {
            const hand = camera.scene.getObjectByName(side + "-hand");
            const elbow = hand.parent;
            const reach = hand.getWorldPosition(hand.position.clone())
              .sub(elbow.getWorldPosition(elbow.position.clone()));
            samples.push({ preset, pose, side, height: reach.y, depth: reach.z });
          }
        }
      }
      return samples;
    } finally {
      camera.dispose();
    }
  });
  for (const arm of arms) {
    const label = [arm.preset, arm.pose, arm.side].join(" ");
    expect(arm.height, label).toBeGreaterThan(0.2);
    expect(arm.depth, label).toBeGreaterThan(0);
  }
});

test("thumbs up shows the thumb above and beside four evenly aligned fingers", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/lab.html?game=cup-catch&seed=3");
  const { digits, reach } = await page.evaluate(async () => {
    const { PhotoBoothCamera, BOOTH_IMAGE } = await import("/src/game/three/PhotoBoothCamera.ts");
    const camera = new PhotoBoothCamera();
    const canvas = Object.assign(document.createElement("canvas"), BOOTH_IMAGE);
    try {
      camera.preview(canvas, [{ id: "1", name: "Ana", preset: "custom", appearance: null, reaction: "smile", pose: "thumbsup" }]);
      const hand = camera.scene.getObjectByName("left-hand");
      const point = hand.position.clone();
      const digits: { name: string; x: number; y: number; tipX: number; tipY: number }[] = [];
      hand.traverseVisible(part => {
        if (!["thumb", "index", "middle", "ring", "pinky"].includes(part.name)) return;
        const { x, y } = part.getWorldPosition(point);
        const tip = part.localToWorld(point.set(0, -part.geometry.parameters.height / 2, 0));
        digits.push({ name: part.name, x, y, tipX: tip.x, tipY: tip.y });
      });
      const reach = hand.parent.getWorldPosition(point).x - hand.getWorldPosition(point).x;
      return { digits: digits.sort((a, b) => b.y - a.y), reach };
    } finally {
      camera.dispose();
    }
  });
  expect(reach).toBeGreaterThan(0.15);
  expect(digits.map(digit => digit.name)).toEqual(["thumb", "index", "middle", "ring", "pinky"]);
  const [thumb, ...fingers] = digits;
  const spacing = fingers[0].y - fingers[1].y;
  for (const [i, finger] of fingers.entries()) {
    expect(thumb.x - finger.x).toBeGreaterThan(0.03);
    expect(finger.x).toBeCloseTo(fingers[0].x, 6);
    expect(finger.tipX).toBeCloseTo(fingers[0].tipX, 6);
    expect(finger.tipY).toBeCloseTo(finger.y, 6);
    expect(finger.y).toBeCloseTo(fingers[0].y - i * spacing, 6);
  }
});

test("body shapes change shoulder width while the heart pose still meets in the middle", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/lab.html?game=cup-catch&seed=3");
  const [a, b, c] = await page.evaluate(async () => {
    const { PhotoBoothCamera, BOOTH_IMAGE } = await import("/src/game/three/PhotoBoothCamera.ts");
    const camera = new PhotoBoothCamera();
    const canvas = Object.assign(document.createElement("canvas"), BOOTH_IMAGE);
    try {
      return ["a", "b", "c"].map(bodyShape => {
        const appearance = { bodyShape, skin: "tan", hairStyle: "short", hairColor: "brown", outfit: "teal" };
        camera.preview(canvas, [{ id: "1", name: "Sam", preset: "custom", appearance, reaction: "smile", pose: "heart" }]);
        const hand = camera.scene.getObjectByName("left-hand");
        const shoulder = hand.parent.parent;
        // Check the innermost point of the thumb against the centered portrait.
        const thumb = hand.getObjectByName("thumb");
        const vertices = thumb.geometry.getAttribute("position");
        const point = thumb.position.clone();
        let tip = Infinity;
        for (let i = 0; i < vertices.count; i++) {
          tip = Math.min(tip, point.fromBufferAttribute(vertices, i).applyMatrix4(thumb.matrixWorld).x);
        }
        return { shoulder: shoulder.getWorldPosition(point).x, tip };
      });
    } finally {
      camera.dispose();
    }
  });
  expect(b.shoulder).toBeLessThan(a.shoulder);
  expect(c.shoulder).toBeGreaterThan(a.shoulder);
  for (const pose of [a, b, c]) expect(Math.abs(pose.tip)).toBeLessThan(0.01);
});

test("the shutter prints the selected pose even mid-animation and resets hands for retakes", async ({ page }) => {
  await page.goto("/lab.html?game=cup-catch&seed=3");
  const result = await page.evaluate(async (poses) => {
    const { PhotoBoothCamera, BOOTH_IMAGE } = await import("/src/game/three/PhotoBoothCamera.ts");
    const camera = new PhotoBoothCamera();
    const canvas = Object.assign(document.createElement("canvas"), BOOTH_IMAGE);
    const subject = { id: "1", name: "Ana", preset: "manager", appearance: null, reaction: "wink" };
    const print = (pose: string) => {
      const subjects = [{ ...subject, pose }];
      camera.preview(canvas, subjects);
      return camera.capture({ id: "test", capturedAt: 1000, subjects });
    };
    try {
      const prints = poses.map(print);
      return {
        unique: new Set(prints).size,
        wave: print("wave") === prints[poses.indexOf("wave")],
        relaxed: print("relaxed") === prints[poses.indexOf("relaxed")],
      };
    } finally {
      camera.dispose();
    }
  }, PHOTO_POSE_IDS);
  expect(result).toEqual({ unique: PHOTO_POSE_IDS.length, wave: true, relaxed: true });
});
