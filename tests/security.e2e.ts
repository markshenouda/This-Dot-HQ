import { expect, test, type Page } from "@playwright/test";
import type { Camera, Mesh, PlaneGeometry, Scene } from "three";
import { ELEVATOR } from "../shared/world";
import type { PlayerView } from "../shared/protocol";

type OfficeWindow = Window & { __officeNet: typeof import("../client/src/game/net").net };

async function join(page: Page, name: string, returning = false) {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Access code" }).fill("dot10");
  await page.getByRole("button", { name: "Enter office", exact: true }).click();
  await page.getByRole("textbox", { name: "Your first name" }).fill(name);
  await page.getByRole("button", { name: "Enter the office" }).click();
  if (returning) await expect(page.getByRole("timer")).toBeVisible({timeout: 20000});
  else await expect(page.locator(".scene-name.is-local")).toHaveText(name, {timeout: 20000});
}

async function player(page: Page, id?: string): Promise<PlayerView> {
  return page.evaluate(id => {
    const net = (window as OfficeWindow).__officeNet;
    return net.latest!.players.find(p => p.id === (id ?? net.selfId))!;
  }, id);
}

// Observe the camera actually rendering each player's scene.
async function observeSecurity(page: Page) {
  await page.addInitScript(() => {
    const inspector = new EventTarget();
    inspector.addEventListener("observe", event => {
      const scene = (event as CustomEvent).detail as Scene;
      if (!scene.isScene) return;
      scene.onAfterRender = (_renderer, _scene, camera) => {
        if (scene.getObjectByName("office-floor-1")) Object.assign(window, { officeView: { scene, camera } });
        const glass = scene.getObjectByName("conduct-screen");
        if (glass) Object.assign(window, { trainingDisplay: { glass, camera } });
      };
    });
    Object.assign(window, { __THREE_DEVTOOLS__: inspector });
  });
}

async function officeFrame(page: Page) {
  return page.evaluate(() => {
    const { scene, camera } = (window as Window & { officeView: { scene: Scene; camera: Camera } }).officeView;
    const guards = scene.children.filter(child => child.name === "security-guard" && child.visible);
    return {
      caps: guards.filter(guard => guard.getObjectByName("peaked-cap")?.visible).length,
      guards: guards.map(guard => guard.position.x),
      camera: camera.matrixWorld.toArray(), cameraX: camera.position.x,
    };
  });
}

function trainingFrame(page: Page) {
  return page.evaluate(() => {
    const display = (window as Window & { trainingDisplay?: { glass: Mesh<PlaneGeometry>; camera: Camera } }).trainingDisplay;
    if (!display) return null;
    const { glass, camera } = display;
    const { width, height } = glass.geometry.parameters;
    const project = (sign: number) =>
      glass.localToWorld(glass.position.clone().set(sign * width / 2, -sign * height / 2, 0)).project(camera);
    const center = project(0), a = project(-1), b = project(1);
    const rect = document.querySelector(".conduct-terminal")?.getBoundingClientRect();
    // Portrait phones crop the sides of the screen, just like B1 consoles.
    return {
      x: (1 + center.x) * innerWidth / 2, y: (1 - center.y) * innerHeight / 2,
      aligned: !!rect && Math.abs(rect.left - Math.max(0, (1 + a.x) * innerWidth / 2)) < 1 &&
        Math.abs(rect.right - Math.min(innerWidth, (1 + b.x) * innerWidth / 2)) < 1 &&
        Math.abs(rect.top - (1 - a.y) * innerHeight / 2) < 1 &&
        Math.abs(rect.bottom - (1 - b.y) * innerHeight / 2) < 1,
    };
  });
}

test("security escorts a coworker, preserves training and releases them to reception", async ({ page, browser }) => {
  test.setTimeout(90000);
  const subject = await browser.newPage({viewport: {width: 1240, height: 780}});
  const witness = await browser.newPage({viewport: {width: 900, height: 580}});
  const errors: string[] = [];
  for (const tab of [page, subject, witness]) tab.on("pageerror", e => errors.push(e.message));
  const action = (data: object) => page.request.post("/api/admin/action?view=players", { data });
  try {
    await observeSecurity(subject);
    await observeSecurity(witness);
    await join(subject, "SkyPilot");
    await join(witness, "GroundCrew");
    // Pick up beside the back of reception, where the default angle looks through the wall.
    for (const [key, reached] of [
      ["d", (p: PlayerView) => p.x > 4.28],
      ["w", (p: PlayerView) => p.y < 4.45],
    ] as const) {
      await subject.keyboard.down(key);
      try {
        await expect.poll(async () => reached(await player(subject)), {intervals: [30]}).toBe(true);
      } finally {
        await subject.keyboard.up(key);
      }
    }
    await expect.poll(async () => (await player(subject)).moving).toBe(false);
    const { id, x } = await player(subject);
    expect((await action({ action: "call-security", playerId: id, seconds: 120 })).status()).toBe(401);
    await page.goto("/admin#players");
    await page.getByLabel("Admin password").fill("DotHQ-Event-2026!");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    const row = page.locator("tbody tr").filter({hasText: "SkyPilot"});
    await expect(row).toBeVisible();
    expect((await action({ action: "call-security", playerId: id, seconds: -1 })).status()).toBe(400);
    await row.getByRole("button", {name: "Call security"}).click();
    const duration = row.getByLabel("Timeout for SkyPilot");
    await expect(duration).toHaveValue("120");
    await expect(duration.locator("option")).toHaveCount(4);
    await row.getByRole("button", {name:"Send guards"}).click();
    await expect.poll(async () => !!(await player(subject)).security?.escort).toBe(true);
    const visit = (await player(subject)).security!;
    expect(visit.endsAt - visit.arrivesAt).toBe(120000);
    await expect.poll(async () => (await player(witness, id))?.security).toEqual(visit);
    await expect(subject.getByRole("timer")).toHaveText("02:00");
    await expect.poll(async () => (await officeFrame(witness)).caps).toBe(2);
    await expect(witness.getByRole("timer")).toHaveCount(0);
    expect((await action({ action: "call-security", playerId: id, seconds: 60 })).status()).toBe(409);
    expect((await action({ action: "move", playerId: id, from: 1, to: 2 })).status()).toBe(409);
    await expect(witness.locator(".scene-bubble").filter({hasText:"You’re coming with us."})).toBeVisible({timeout: 15000});
    // Watch both guards head back to the lift while the bystander's view stays put.
    const pickup = await officeFrame(witness);
    expect(pickup.caps).toBe(2);
    // The escorted player gets a clear view from the open (east) end of the partition.
    await expect.poll(async () => (await officeFrame(subject)).cameraX, {intervals: [50]}).toBeGreaterThan(x + 1);
    await expect.poll(async () => {
      const frame = await officeFrame(witness);
      return frame.guards.length === 2 && frame.guards.every(x => x > Math.max(...pickup.guards) + 2);
    }).toBe(true);
    const returning = await officeFrame(witness);
    returning.camera.forEach((value, i) => expect(value).toBeCloseTo(pickup.camera[i], 3));
    await expect.poll(async () => (await player(subject)).security?.escort, {timeout: 18000}).toBeNull();
    await expect(witness.locator(".scene-name").filter({hasText: "SkyPilot"})).toHaveCount(0);
    await expect.poll(async () => (await officeFrame(witness)).guards).toHaveLength(0);
    await expect(row).toContainText("Security room");
    await expect.poll(() => trainingFrame(subject)).not.toBeNull();
    const center = (await trainingFrame(subject))!;
    await subject.mouse.click(center.x, center.y);
    const terminal = subject.getByRole("dialog", {name:"Mandatory Workplace Conduct Training"});
    const aligned = async () => (await trainingFrame(subject))?.aligned;
    await expect(terminal).toBeVisible();
    await expect(witness.locator(".conduct-terminal")).toHaveCount(0);
    await expect(witness.getByRole("toolbar", {name:"Office controls"})).toBeVisible();
    await expect(terminal).toHaveClass(/computer-monitor.*is-aligned/);
    await expect(terminal.getByRole("timer")).toBeVisible();
    await expect(subject.getByRole("toolbar", {name:"Office controls"})).toHaveCount(0);
    const cameraReady = () => subject.evaluate(async () =>
      (await import("/src/store.ts")).useGame.getState().computerViewReady);
    await expect.poll(cameraReady).toBe(true);
    await expect.poll(aligned).toBe(true);
    await terminal.getByText("Only during lunch.").click();
    await expect(terminal.getByRole("status")).toContainText("Try again");
    await subject.keyboard.press("Escape");
    await expect(terminal).toHaveCount(0);
    await expect.poll(cameraReady).toBe(false);
    await subject.keyboard.press("e");
    await terminal.getByText("No. Retire the fleet.").click();
    await expect.poll(async () => (await player(subject)).security?.completed).toBe(1);
    await subject.reload();
    await expect(subject.getByRole("button", {name:/Resume training/})).toBeVisible({timeout: 20000});
    const resumed = await player(subject);
    expect(resumed.security?.endsAt).toBe(visit.endsAt);
    await subject.evaluate(() => {
      const net = (window as OfficeWindow).__officeNet;
      net.takeElevator({ from: 1, to: 2 });
      net.sendMove({ floor: 1, x: 8, y: 6, moving: true, dir: "left" });
      net.answerTraining(net.serverNow(), 1, 1);
    });
    await subject.getByRole("button", {name: "Exit", exact: true}).click();
    await subject.getByRole("button", {name: "Leave office", exact: true}).click();
    await expect(row).toHaveCount(0);
    await join(subject, "SkyPilot", true);
    const rejoined = await player(subject);
    expect(rejoined.id).not.toBe(id);
    expect(rejoined.profileId).toBe(resumed.profileId);
    expect(rejoined.security).toEqual(resumed.security);
    await subject.setViewportSize({width: 390, height: 844});
    await subject.getByRole("button", {name:/Resume training/}).click();
    await expect(terminal).toBeVisible();
    await expect(terminal).toHaveClass(/computer-monitor.*is-aligned/);
    await expect(terminal.getByRole("status")).toBeInViewport();
    await expect.poll(aligned).toBe(true);
    await terminal.getByText(/who it belongs to/).click();
    await subject.setViewportSize({width: 844, height: 390});
    await expect(terminal.getByText(/Off the main path/)).toBeInViewport();
    await expect.poll(aligned).toBe(true);
    await terminal.getByText(/Off the main path/).click();
    await subject.setViewportSize({width: 390, height: 844});
    await expect(terminal.getByRole("status")).toContainText("Training complete");
    await expect(terminal.getByText("SkyPilot")).toBeVisible();
    await expect.poll(aligned).toBe(true);
    expect(await player(subject)).toMatchObject({floor: 1, x: resumed.x, y: resumed.y, security:{completed:3}});
    expect((await action({action:"release-security", playerId: rejoined.id, startedAt: 0})).status()).toBe(409);
    await row.getByRole("button", { name:"Release early" }).click();
    await expect.poll(async () => (await player(subject)).security).toBeUndefined();
    await expect(terminal).toHaveCount(0);
    await expect.poll(cameraReady).toBe(false);
    expect(await player(subject)).toMatchObject({ floor: 1, x: ELEVATOR.landingX, y: ELEVATOR.z });
    await expect(witness.locator(".scene-name").filter({hasText: "SkyPilot"})).toBeAttached();
    await subject.keyboard.down("a");
    try {
      await expect.poll(async () => (await player(subject)).x).toBeLessThan(ELEVATOR.landingX - 0.25);
    } finally {
      await subject.keyboard.up("a");
    }
    await expect(row.getByRole("button", {name:"Call security"})).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    for (const tab of [subject, witness]) {
      const current = await player(tab).catch(() => undefined);
      if (current?.security) await action({action:"release-security", playerId:current.id, startedAt:current.security.startedAt});
      await tab.request.post("/api/leave");
      await tab.close();
    }
  }
});

test("security withdraws a hosted player and keeps them out of gatherings and the next round", async ({page, browser}) => {
  const subject = await browser.newPage({viewport: {width: 720, height: 460}});
  const peer = await browser.newPage({viewport: {width: 720, height: 460}});
  const host = async (data: object) => {
    const res = await page.request.post("/api/admin/action", {data});
    expect(res.ok(), await res.text()).toBeTruthy();
    return (await res.json()).stats;
  };
  let lobbyId: string | undefined, shootoutId: string | undefined;
  const begin = async () => {
    const stats = await host({action:"prepare-game", game:"basketball-shootout", scored:false});
    lobbyId = stats.hostedLobby.id;
    const round = await host({action:"start-game", lobbyId});
    lobbyId = undefined;
    shootoutId = round.shootout.id;
    return round.shootout.players;
  };
  try {
    await page.goto("/admin#players");
    await page.getByLabel("Admin password").fill("DotHQ-Event-2026!");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.locator("#players")).toBeVisible();
    await join(subject, "TimeoutTest");
    await join(peer, "FreeThrow");
    const {id} = await player(subject);
    expect(await begin()).toBe(2);
    await expect.poll(async () => (await player(subject)).floor).toBe(3);
    const stats = await host({action:"call-security", playerId:id, seconds:30});
    expect(stats.shootout.players).toBe(1);
    await expect.poll(async () => !!(await player(subject)).security).toBe(true);
    const visit = (await player(subject)).security!;
    expect(visit.endsAt - visit.arrivesAt).toBe(30000);
    await host({action:"end-shootout", shootoutId});
    shootoutId = undefined;
    await host({action:"gather"});
    expect(await begin()).toBe(1);
    await expect.poll(() => subject.evaluate(() =>
      (window as OfficeWindow).__officeNet.latest?.shootout?.players.length)).toBe(1);
    expect((await player(subject)).security?.startedAt).toBe(visit.startedAt);
    await expect(subject.getByRole("timer")).toBeVisible();
    await host({action:"end-shootout", shootoutId});
    shootoutId = undefined;
    await host({action:"release-security", playerId:id, startedAt:visit.startedAt});
    await expect.poll(async () => (await player(subject)).floor).toBe(1);
    await expect(subject.getByRole("timer")).toHaveCount(0);
  } finally {
    if (lobbyId) await page.request.post("/api/admin/action", {data:{action:"cancel-game", lobbyId}});
    if (shootoutId) await page.request.post("/api/admin/action", {data:{action:"end-shootout", shootoutId}});
    const current = await player(subject).catch(() => undefined);
    if (current?.security) await page.request.post("/api/admin/action", {
      data:{action:"release-security", playerId: current.id, startedAt:current.security.startedAt},
    });
    for (const tab of [subject, peer]) {
      await tab.request.post("/api/leave");
      await tab.close();
    }
  }
});
