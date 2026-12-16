import { expect, test, type Page } from "@playwright/test";
import * as THREE from "three";
import { EMPLOYEES } from "../server/src/employees";
import { BASEMENT_FLOOR, DISCO_FLOOR } from "../shared/constants";
import type { EventStats } from "../shared/event";
import { ACTIVITY_MOUNTS } from "../shared/soloGames";
import { SWAG_CATALOG, SWAG_SPRINT } from "../shared/swagSprint";

type OfficeWindow = typeof window & { __officeNet: typeof import("../client/src/game/net").net };

test.afterEach(async ({ page }) => {
  await page.request.post("/api/leave");
});

async function openAvatarEditor(page: Page, name: string) {
  await page.getByRole("textbox", { name: "Access code" }).fill("dot18");
  await page.getByRole("button", { name: "Enter office", exact: true }).click();
  await page.getByRole("textbox", { name: "Your first name" }).fill(name);
}

async function holdUntil(page: Page, key: string, condition: () => Promise<unknown>) {
  await page.keyboard.down(key);
  try {
    await condition();
  } finally {
    await page.keyboard.up(key);
  }
}

async function walkToCoordinate(page: Page, floor: number, key: string, axis: "x" | "y", limit: number, increasing: boolean) {
  const reachedCoordinate = () => page.evaluate(async ({ floor, axis, limit, increasing }) => {
    const moduleUrl = performance.getEntriesByType("resource")
      .find(({ name }) => new URL(name).pathname === "/src/game/net.ts")?.name;
    if (!moduleUrl) return false;
    const { net } = await import(moduleUrl);
    const player = net.latest?.players.find((entry: { id: string }) => entry.id === net.selfId);
    return player?.floor === floor && (increasing ? player[axis] >= limit : player[axis] <= limit);
  }, { floor, axis, limit, increasing });
  await holdUntil(page, key, () => expect.poll(reachedCoordinate, { timeout: 8_000, intervals: [30] }).toBe(true));
}

test("a visitor can join, emote without chat and exit through the confirmation", async ({ page }) => {
  const name = `E2E${Date.now().toString(36).slice(-4)}`;

  await page.goto("/");
  await expect(page).toHaveTitle("This Dot HQ");
  await expect(page.getByRole("heading", { name: "This Dot HQ" })).toBeVisible();
  await expect(page.getByRole("main").getByRole("button")).toHaveCount(1);
  await expect(page.getByRole("textbox", { name: "Your name" })).toHaveCount(0);
  await expect(page.locator(".scene-name.is-npc")).toHaveCount(0);

  await openAvatarEditor(page, name);
  await expect(page.getByRole("heading", { name: "Your avatar" })).toBeVisible();
  await expect(page.locator(".hud")).toHaveCount(0);
  await page.getByRole("button", { name: "Enter the office" }).click();

  await expect(page.locator(".hud")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".loading-screen")).toHaveCount(0, { timeout: 25_000 });
  await expect(page.locator(".scene-layer canvas")).toBeVisible();
  await expect(page.getByRole("meter", { name: "Energy" })).toHaveCount(0);
  await expect(page.locator(".clock-display")).toHaveCount(0);
  await expect(page.getByText("Commission", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Chat", exact: true })).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("textbox", { name: "Chat message" })).toHaveCount(0);
  await expect(page.locator(".chat-panel")).toHaveCount(0);

  await page.keyboard.press("q");
  await expect(page.locator(".emote-panel")).toBeVisible();
  await page.getByRole("button", { name: /Wave/ }).click();
  await expect(page.locator(".emote-panel")).toHaveCount(0);

  const controls = page.getByRole("toolbar", { name: "Office controls" });
  await expect(controls.getByRole("button", { name: "Game menu" })).toHaveCount(0);
  const exit = controls.getByRole("button", { name: "Exit", exact: true });
  const confirm = page.getByRole("dialog", { name: "Leave the office", exact: true });
  await exit.click();
  await expect(confirm.getByRole("button", { name: "Stay" })).toBeFocused();
  await expect(confirm.getByRole("button")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(confirm).toHaveCount(0);
  await expect(exit).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(confirm).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(confirm).toHaveCount(0);
  await exit.click();
  await confirm.getByRole("button", { name: "Leave office", exact: true }).click();
  await expect(page.getByRole("heading", { name: "This Dot HQ" })).toBeVisible();
});

test("the shared event has no workday, paid jobs, or payday", async ({ page }) => {
  await page.goto("/");
  await openAvatarEditor(page, "OfficeVisitor");
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toHaveText("OfficeVisitor");
  await expect(page.getByRole("button", { name: "Chat", exact: true })).toHaveCount(0);
  await expect(page.getByRole("meter", { name: "Energy" })).toHaveCount(0);
  await expect(page.locator(".clock-display, .scene-task-icon, .payday-card")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Projects", exact: true })).toHaveCount(0);

  await walkToCoordinate(page, 1, "d", "x", 8.8, true);
  await expect(page.getByRole("button", { name: /Recover the failing build/ })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Build recovery minigame" })).toHaveCount(0);
});

async function enterOffice(page: Page, name: string) {
  await page.goto("/");
  await openAvatarEditor(page, name);
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toHaveText(name);
}

async function visitConferenceFloor(page: Page) {
  const elevator = page.getByRole("button", { name: /Use the elevator/ });
  await holdUntil(page, "d", () => expect(elevator).toBeVisible());
  await elevator.click();
  await page.getByRole("button", { name: /Floor 3/ }).click();
  await expect(page.getByRole("dialog", { name: "Elevator" })).toHaveCount(0);
  await expect(page.locator(".floor-status")).toContainText("3F");
}

async function approachTable(tab: Page, clash: boolean) {
  await walkToCoordinate(tab, 3, "a", "x", 5, false);
  await walkToCoordinate(tab, 3, "w", "y", -0.8, false);
  await walkToCoordinate(tab, 3, "a", "x", clash ? 0.9 : -6.5, false);
  const sit = tab.getByRole("button", { name: clash ? /Sit at the card table.*Dot Clash/ : /Sit at the card table.*Dot Bluff/ });
  await holdUntil(tab, "w", () => expect(sit).toBeVisible());
  return sit;
}

function officePlayer(tab: Page) {
  return tab.evaluate(() => {
    const net = (window as OfficeWindow).__officeNet;
    return net.latest!.players.find(p => p.id === net.selfId)!;
  });
}

// Observe the camera actually used by WebGL, including after a floor change.
async function observeOffice(page: Page) {
  await page.addInitScript(() => {
    const inspector = new EventTarget();
    inspector.addEventListener("observe", event => {
      const scene = (event as CustomEvent).detail as THREE.Scene;
      if (!scene.isScene) return;
      scene.onAfterRender = (_renderer, _scene, camera) => {
        if (scene.getObjectByName("office-floor-1") || scene.getObjectByName("office-floor-3"))
          Object.assign(window, { office: scene, camera });
      };
    });
    Object.assign(window, { __THREE_DEVTOOLS__: inspector });
  });
}

test("the office has no ambient dust particles", async ({ page }, info) => {
  await observeOffice(page);
  await enterOffice(page, "DustCheck");

  await expect.poll(() => page.evaluate(() => {
    const { office } = window as typeof window & { office?: THREE.Scene };
    return office?.children.filter(object => object.type === "Points").length;
  })).toBe(0);

  if (process.env.OFFICE_PREVIEW) await page.screenshot({ path: info.outputPath("office.png") });
});

function boardFrame(page: Page, id: string) {
  return page.evaluate(id => {
    const { office, camera } = window as typeof window & { office: THREE.Scene; camera: THREE.Camera };
    const board = office.getObjectByName(id) as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
    const { width, height } = board.geometry.parameters;
    const corner = (sign: number) => board.localToWorld(board.position.clone().set(sign * width / 2, sign * height / 2, 0)).project(camera);
    const a = corner(-1), b = corner(1);
    const controls = document.querySelector("dialog.whiteboard")?.getBoundingClientRect();
    const aligned = !!controls && Math.abs(a.x + b.x) < 0.001 && Math.abs(a.y + b.y) < 0.001 &&
      b.y > 0.6 && Math.abs(controls.height - b.y * innerHeight) < 1 &&
      Math.abs(controls.width - Math.min(1, b.x) * innerWidth) < 1;
    return { aligned, version: board.material.map!.version, distance: camera.position.distanceTo(board.getWorldPosition(board.position.clone())) };
  }, id);
}

test("the whiteboard zooms onto the west wall, paints new notes and releases the camera on Escape", async ({ page }, info) => {
  await observeOffice(page);
  await enterOffice(page, "Writer");
  await walkToCoordinate(page, 1, "a", "x", -0.9, false);
  await walkToCoordinate(page, 1, "w", "y", 5.5, false);
  await walkToCoordinate(page, 1, "a", "x", -9.2, false);
  await walkToCoordinate(page, 1, "w", "y", -0.15, false);
  const prompt = page.getByRole("button", { name: /Write on the whiteboard/ });
  await expect(prompt).toBeVisible();
  await page.keyboard.press("e");
  const frame = () => boardFrame(page, "whiteboard-west");
  const draft = page.getByRole("textbox", { name: "Leave a note" });
  await expect(draft).toBeFocused();
  await expect.poll(async () => (await frame()).aligned).toBe(true);
  const controls = page.getByRole("dialog", { name: "Office whiteboard" });
  await expect(controls).toHaveCSS("outline-style", "none");
  await expect(controls).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(page.locator(".scene-name.is-local")).toBeHidden();
  await expect(page.locator(".world-panel")).toHaveCount(0);
  if (process.env.BOARD_PREVIEW) await page.screenshot({ path: info.outputPath("west.png") });
  const before = await frame();
  const note = "Coffee at three? " + (await officePlayer(page)).id.slice(0, 8);
  await draft.fill(note);
  await draft.press("Enter");
  await expect.poll(() => page.evaluate(() => (window as OfficeWindow).__officeNet.latest?.board.at(-1)?.text)).toBe(note);
  await expect.poll(async () => (await frame()).version).toBeGreaterThan(before.version);
  await expect(draft).toHaveValue("");
  await draft.fill("Unfinished note");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(async () => (await frame()).aligned).toBe(true);
  await expect(draft).toHaveValue("Unfinished note");
  if (process.env.BOARD_PREVIEW) await page.screenshot({ path: info.outputPath("portrait.png") });
  await draft.press("Escape");
  await expect(draft).toHaveCount(0);
  await expect.poll(async () => (await frame()).distance).toBeGreaterThan(5);
  await expect(page.locator(".scene-name.is-local")).toBeVisible();
  await expect(prompt).toBeVisible();
});

test("the card table requires walking up to it on Floor 3 and practice stays in the selected room", async ({ page }, info) => {
  await observeOffice(page);
  await enterOffice(page, "CardVisitor");
  const tryRemoteSeat = (stationId: string) => page.evaluate(async stationId => {
    const net = (window as OfficeWindow).__officeNet;
    const url = performance.getEntriesByType("resource").find(r => new URL(r.name).pathname === "/src/game/bus.ts")!.name;
    const { bus } = await import(url);
    return new Promise((resolve) => {
      const off = bus.on("interact:rejected", (reply: { stationId: string }) => {
        if (reply.stationId !== stationId) return;
        off();
        resolve(reply);
      });
      net.interact(stationId);
    });
  }, stationId);
  expect(await tryRemoteSeat("card-table")).toMatchObject({ floor: 1, seatId: "", reason: "too-far" });
  await visitConferenceFloor(page);
  for (const table of ["card-table", "bluff-table"])
    expect(await tryRemoteSeat(table)).toMatchObject({ floor: 3, seatId: "", reason: "too-far" });

  const sit = await approachTable(page, true);
  expect(await tryRemoteSeat("bluff-table")).toMatchObject({ reason: "too-far" });
  await sit.click();
  await expect(page.getByText("Shared office table")).toBeVisible();
  await page.getByRole("button", { name: /Stand up/ }).click();
  await expect(page.getByRole("button", { name: "Exit", exact: true })).toBeVisible();
  await expect.poll(async () => (await officePlayer(page)).seatId).toBe("");
  await walkToCoordinate(page, 3, "s", "y", -1.4, true);
  if (process.env.CONFERENCE_PREVIEW) {
    await walkToCoordinate(page, 3, "a", "x", -3.2, false);
    await expect.poll(() => officePlayer(page)).toMatchObject({ moving: false });
    await page.screenshot({ path: info.outputPath("conference-rooms.png") });
  }
  await walkToCoordinate(page, 3, "a", "x", -6.6, false);
  const bluff = page.getByRole("button", { name: /Sit at the card table.*Dot Bluff/ });
  await holdUntil(page, "w", () => expect(bluff).toBeVisible());
  await bluff.click();
  await expect(page.getByText("CONFERENCE ROOM 2")).toBeVisible();
  await page.getByRole("button", { name: /PLAY COMPUTER.*two computers/ }).press("Enter");
  await expect(page.getByText(/Private game/)).toBeVisible();
  const seatId = (await officePlayer(page)).seatId;
  expect(seatId).toMatch(/^bluff-chair-/);
  await page.reload();
  await expect(page.getByText(/Private game/)).toBeVisible();
  await expect(page.getByText("CONFERENCE ROOM 2")).toBeVisible();
  expect((await officePlayer(page)).seatId).toBe(seatId);
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await officePlayer(page)).seatId).toBe("");

  // The second whiteboard is reachable from the table and posts to the office feed.
  await walkToCoordinate(page, 3, "d", "x", -4.7, true);
  const board = page.getByRole("button", { name: /Write on the whiteboard/ });
  await holdUntil(page, "w", () => expect(board).toBeVisible());
  await board.click();
  await expect.poll(async () => (await boardFrame(page, "conference-2-whiteboard")).aligned).toBe(true);
  const note = "Bluff in Room 2 " + (await officePlayer(page)).id.slice(0, 8);
  await page.getByRole("textbox", { name: "Leave a note" }).fill(note);
  await page.getByRole("button", { name: "Post note" }).click();
  await expect.poll(() => page.evaluate(() => (window as OfficeWindow).__officeNet.latest?.board.at(-1)?.text)).toBe(note);
  if (process.env.BOARD_PREVIEW) await page.screenshot({ path: info.outputPath("conference-board.png") });
  await page.getByRole("button", { name: "Close panel" }).click();
  await expect(board).toBeVisible();
});

test("solo card play hides only tablemates and only for the player facing the computers", async ({ page, browser }) => {
  const peer = await browser.newPage({ viewport: { width: 960, height: 600 } });
  const neighbor = await browser.newPage({ viewport: { width: 960, height: 600 } });
  const sit = async (tab: Page, name: string, clash: boolean) => {
    await observeOffice(tab);
    await enterOffice(tab, name);
    await visitConferenceFloor(tab);
    await (await approachTable(tab, clash)).click();
    await expect.poll(async () => (await officePlayer(tab)).seatId).toMatch(clash ? /^conf-chair-/ : /^bluff-chair-/);
  };
  const visible = (tab: Page, name: string) => tab.evaluate(name => {
    const { office } = window as typeof window & { office: THREE.Scene };
    return office.getObjectByName(`avatar-${name}`)?.visible;
  }, name);

  try {
    await Promise.all([sit(page, "Ada", false), sit(peer, "Ben", false), sit(neighbor, "Cara", true)]);
    await expect.poll(() => visible(page, "Ben")).toBe(true);
    await page.getByRole("button", { name: /PLAY COMPUTER/ }).press("Enter");
    await expect.poll(() => visible(page, "Ben")).toBe(false);
    await expect.poll(() => visible(page, "Cara")).toBe(true);
    await expect.poll(() => visible(peer, "Ada")).toBe(true);

    await peer.getByRole("button", { name: /PLAY COMPUTER/ }).press("Enter");
    await expect.poll(() => visible(peer, "Ada")).toBe(false);
    await page.getByRole("button", { name: /OFFICE MODE/ }).press("Enter");
    await expect.poll(() => visible(page, "Ben")).toBe(true);
    await expect.poll(() => visible(peer, "Ada")).toBe(false);

    await peer.keyboard.press("Escape");
    await expect.poll(async () => (await officePlayer(peer)).seatId).toBe("");
    await expect.poll(() => visible(peer, "Ada")).toBe(true);
  } finally {
    await Promise.all([peer, neighbor].map(async tab => {
      await tab.request.post("/api/leave");
      await tab.close();
    }));
  }
});

test("Floor 3 conference rooms run Dot Clash and Dot Bluff at the same time", async ({ page, browser }, info) => {
  test.setTimeout(120_000);
  const peers: Page[] = [];
  const cards = (tab: Page) => tab.evaluate(async () => {
    const url = performance.getEntriesByType("resource").find(r => new URL(r.name).pathname === "/src/store.ts")!.name;
    return (await import(url)).useGame.getState().cards;
  });
  const control = (tab: Page, name: RegExp) =>
    tab.getByRole("navigation", { name: "Tabletop keyboard controls" }).getByRole("button", { name });
  const seated: string[] = [];
  try {
    for (const [i, name] of ["Ada", "Ben", "Cara", "Dan", "Eva"].entries()) {
      const tab = i === 0 ? page : await browser.newPage({ viewport: { width: 960, height: 600 } });
      if (tab !== page) peers.push(tab);
      const clash = i < 2;
      await enterOffice(tab, name);
      await visitConferenceFloor(tab);
      await approachTable(tab, clash);
      await tab.keyboard.press("e");
      await expect(tab.getByText(clash ? "CONFERENCE ROOM 1" : "CONFERENCE ROOM 2")).toBeVisible();
      await expect(control(tab, /JOIN OFFICE GAME/)).toBeEnabled();
      const self = await officePlayer(tab);
      expect(self.seatId).toMatch(clash ? /^conf-chair-/ : /^bluff-chair-/);
      seated.push(self.seatId);
      if (process.env.CONFERENCE_PREVIEW && (i === 0 || i === 2)) await tab.screenshot({ path: info.outputPath(`table-${i}.png`) });
      if (i === 2) {
        await control(tab, /^RULES$/).press("Enter");
        await expect(tab.getByText(/Dot Bluff rules · Page/)).toBeVisible();
        await tab.keyboard.press("Escape");
        // A stale command for the other room must not take a Clash slot.
        await tab.evaluate(() => (window as OfficeWindow).__officeNet.cards({ game: "dot-clash", action: "join" }));
      }
      await control(tab, /JOIN OFFICE GAME/).press("Enter");
      await expect.poll(async () => (await cards(tab))[clash ? "clash" : "bluff"].players.map((p: { name: string }) => p.name)).toContain(name);
    }
    expect(new Set(seated).size).toBe(5);
    const bluffHost = peers[1]; // Cara was the first to join Room 2.
    await control(page, /START MATCH/).press("Enter");
    await control(bluffHost, /START MATCH/).press("Enter");
    await expect.poll(() => cards(page)).toMatchObject({
      clash: { phase: "choosing", players: [{ name: "Ada" }, { name: "Ben" }] },
      bluff: { phase: "claiming", players: [{ name: "Cara" }, { name: "Dan" }, { name: "Eva" }], privateCardId: null },
    });
    await control(page, /LOCK IN ATTACK/).press("Enter");
    await expect.poll(async () => (await cards(page)).clash.myChoice).toMatchObject({ move: "attack" });
    await page.keyboard.press("Escape");
    await expect.poll(async () => (await officePlayer(page)).seatId).toBe("");
    await expect.poll(() => cards(bluffHost)).toMatchObject({ clash: { phase: "lobby" }, bluff: { phase: "claiming" } });
    await bluffHost.keyboard.press("Escape");
    await expect.poll(async () => (await officePlayer(bluffHost)).seatId).toBe("");
    expect((await officePlayer(bluffHost)).x).toBeLessThan(-4);
    await expect.poll(async () => (await cards(page)).bluff.phase).toBe("lobby");
  } finally {
    await Promise.all(peers.map(async tab => {
      await tab.request.post("/api/leave");
      await tab.close();
    }));
  }
});

async function visitTeamRooms(page: Page) {
  const elevator = page.getByRole("button", { name: /Use the elevator/ });
  await holdUntil(page, "d", () => expect(elevator).toBeVisible());
  await elevator.click();
  await page.getByRole("button", { name: /Floor 2/ }).click();
  await expect(page.getByRole("dialog", { name: "Elevator" })).toHaveCount(0);
  await expect(page.locator(".floor-status")).toHaveText("2F Team Rooms");
}

test("the Floor 2 Team Room has no Office Notes board or writing prompt", async ({ page }, info) => {
  await enterOffice(page, "TeamVisitor");
  await visitTeamRooms(page);
  await walkToCoordinate(page, 2, "w", "y", -1.4, false);
  await walkToCoordinate(page, 2, "a", "x", 0.62, false);
  if (process.env.TEAM_PREVIEW) await page.screenshot({ path: info.outputPath("team-room.png") });
  // Follow the right doorjamb past the chairs, then cross behind the tables.
  await walkToCoordinate(page, 2, "w", "y", -3.5, false);
  await walkToCoordinate(page, 2, "d", "x", 0.7, true);
  await walkToCoordinate(page, 2, "w", "y", -3.93, false);
  await walkToCoordinate(page, 2, "d", "x", 1.05, true);
  await walkToCoordinate(page, 2, "w", "y", -7.42, false);
  await walkToCoordinate(page, 2, "a", "x", -2.55, false);
  const player = await officePlayer(page);
  expect(Math.hypot(player.x + 2.75, player.y + 7.95)).toBeLessThan(1);
  await page.keyboard.press("e");
  await expect(page.getByRole("button", { name: /Write on the whiteboard/ })).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "Office whiteboard" })).toHaveCount(0);
});

// Project real workstation props so pointer checks work in portrait and landscape.
function swagPicker(page: Page) {
  return async (x: number, y: number, z: number) => {
    // The ticket can update before the renderer has positioned a newly picked item.
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const bounds = await page.locator(".scene-layer canvas").boundingBox();
    if (!bounds) throw new Error("Missing 3D canvas");
    const mount = ACTIVITY_MOUNTS["swag-sprint"];
    const camera = new THREE.PerspectiveCamera(42, bounds.width / bounds.height, 0.1, 90);
    camera.position.set(...mount.eye!);
    camera.lookAt(new THREE.Vector3(...mount.focus!));
    camera.zoom = Math.min(1, camera.aspect / (mount.framingAspect ?? 1.12));
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    const point = new THREE.Vector3(x, y, z).project(camera);
    await page.mouse.click(bounds.x + (point.x + 1) * bounds.width / 2,
      bounds.y + (1 - point.y) * bounds.height / 2);
  };
}

test("sleep capsules are open from the front and side in the northwest corner of Floor 2", async ({ page, browser }, info) => {
  test.setTimeout(90_000);
  const sleeper = await browser.newPage({ viewport: { width: 1200, height: 760 } });
  const nap = (tab: Page) => tab.getByRole("button", { name: /Take a nap/ });
  const wake = (tab: Page) => tab.getByRole("button", { name: /Wake up/ });
  async function walkToPods(tab: Page, name: string, approach: "side" | "front") {
    await enterOffice(tab, name);
    await visitTeamRooms(tab);
    // Walk through the old capsule footprint, then cross the former partitions.
    await walkToCoordinate(tab, 2, "w", "y", 1.65, false);
    await expect(nap(tab)).toHaveCount(0);
    await walkToCoordinate(tab, 2, "w", "y", -1.38, false);
    await walkToCoordinate(tab, 2, "a", "x", approach === "side" ? -4.31 : -6.45, false);
    if (approach === "side") {
      await walkToCoordinate(tab, 2, "w", "y", -3.8, false);
      await walkToCoordinate(tab, 2, "a", "x", -6.43, false);
    }
    await walkToCoordinate(tab, 2, "w", "y", -4.73, false);
  }
  try {
    await walkToPods(sleeper, "Luna", "side");
    await nap(sleeper).click();
    await expect.poll(async () => (await officePlayer(sleeper)).seatId).toBe("capsule-2");
    await walkToPods(page, "Ari", "front");
    const occupied = page.getByRole("button", { name: /Tap on the glass/ });
    await occupied.click();
    await expect(sleeper.getByText(/Ari tapped on the glass/)).toBeVisible();
    await page.evaluate(() => (window as OfficeWindow).__officeNet.interact("capsule-2"));
    await expect(page.getByText("Someone is already asleep here.")).toBeVisible();
    expect((await officePlayer(page)).seatId).toBe("");
    await expect(page.locator(".scene-name.is-sleeping")).toHaveText("Luna");
    await walkToCoordinate(page, 2, "a", "x", -8.91, false);
    const approach = await officePlayer(page);
    await nap(page).click();
    await expect.poll(async () => (await officePlayer(page)).seatId).toBe("capsule-1");
    await expect(sleeper.locator(".scene-name.is-sleeping")).toHaveCount(2);
    if (process.env.SLEEP_PREVIEW) await sleeper.screenshot({ path: info.outputPath("capsules.png") });
    await wake(page).click();
    await expect.poll(async () => (await officePlayer(page)).seatId).toBe("");
    const awake = await officePlayer(page);
    expect(Math.hypot(awake.x - approach.x, awake.y - approach.y)).toBeLessThan(0.45);
    await wake(sleeper).click();
    await expect.poll(async () => (await officePlayer(sleeper)).seatId).toBe("");
    await expect(nap(sleeper)).toBeVisible();
    await walkToCoordinate(page, 2, "s", "y", -2, true);
    await expect(nap(page)).toHaveCount(0);
    if (process.env.SLEEP_PREVIEW) await page.screenshot({ path: info.outputPath("open-corner.png") });
  } finally {
    await sleeper.request.post("/api/leave");
    await sleeper.close();
  }
});

test("Swag Store fulfills ten first-person orders and scores accuracy and time", async ({ page }, info) => {
  await enterOffice(page, "SwagVisitor");
  await visitTeamRooms(page);
  await walkToCoordinate(page, 2, "a", "x", 6.35, false);
  await walkToCoordinate(page, 2, "w", "y", -1.2, false);
  await walkToCoordinate(page, 2, "d", "x", 7.9, true);

  const play = page.getByRole("button", { name: /Play Swag Box Sprint/ });
  await holdUntil(page, "w", () => expect(play).toBeVisible());
  await play.click();
  const game = page.getByRole("region", { name: "Swag Box Sprint" });
  const ticket = game.getByRole("complementary", { name: "Current order" });
  const done = game.getByRole("button", { name: "Done · ship order" });
  const desk = (count: number) => ticket.getByText(`On desk: ${count} / 6`, { exact: true });
  await expect(game).toBeFocused();
  await expect(ticket.getByText("ORDER 1 / 10", { exact: true })).toBeVisible();
  await expect(page.locator(".scene-name.is-local")).toBeHidden();
  await expect(game.getByLabel("Score")).toHaveText("0 pts");

  const clickProp = swagPicker(page);
  await clickProp(-0.50, 0.08, -0.17);
  await expect(desk(1)).toBeVisible();
  await clickProp(-0.487, 0.108, 0.143);
  await expect(desk(0)).toBeVisible();
  for (let index = 0; index < 7; index++) await page.keyboard.press("1");
  await expect(desk(6)).toBeVisible();
  await expect(game.getByText("Desk full · return an item before adding another.")).toBeVisible();
  for (let index = 0; index < 6; index++) await page.keyboard.press("Backspace");
  await expect(desk(0)).toBeVisible();

  let expectedCorrect = 0, expectedExtra = 0, expectedMissing = 0;
  const recipients = new Set<string>();
  for (let order = 0; order < 10; order++) {
    await expect(ticket.getByText(`ORDER ${order + 1} / 10`, { exact: true })).toBeVisible();
    recipients.add(await ticket.getByRole("heading").innerText());
    const requested = (await ticket.getByRole("listitem").allTextContents()).flatMap((text) => {
      const id = SWAG_CATALOG.findIndex((item) => text.includes(item.name));
      const quantity = Number(text.match(/×(\d+)/)?.[1]);
      expect(id).toBeGreaterThanOrEqual(0);
      return Array.from({ length: quantity }, () => id);
    });
    // Order one misses a requested item and includes a duplicate beyond its quantity.
    const packed = order === 0 ? [...requested.slice(0, -1), requested[0]] : requested;
    expectedCorrect += order === 0 ? requested.length - 1 : requested.length;
    expectedExtra += order === 0 ? 1 : 0;
    expectedMissing += order === 0 ? 1 : 0;
    for (const id of packed) await page.keyboard.press(String(id + 1));
    await expect(desk(packed.length)).toBeVisible();
    if (order === 0 && process.env.SWAG_PREVIEW) await page.screenshot({ path: info.outputPath("swag-packing-desktop.png") });
    // Both the physical Done button and the HUD action ship to the next person.
    if (order === 0) await clickProp(0.42, 0.28, -0.224);
    else await done.click();
    if (order < 9) await expect(desk(0)).toBeVisible();
  }
  expect(recipients.size).toBe(10);
  const results = game.getByRole("region", { name: "Shipping results" });
  const value = (label: string) => results.locator("dl div").filter({ has: page.getByText(label, { exact: true }) }).locator("dd");
  const totalRequired = SWAG_SPRINT.orderSizes.reduce<number>((total, count) => total + count, 0);
  await expect(game.getByRole("heading", { name: "All 10 orders shipped" })).toBeVisible();
  await expect(value("Correct items")).toHaveText(`${expectedCorrect} / ${totalRequired}`);
  await expect(value("Missing items")).toHaveText(String(expectedMissing));
  await expect(value("Extra items")).toHaveText(String(expectedExtra));
  await expect(value("Perfect orders")).toHaveText("9 / 10");
  const itemPoints = expectedCorrect * 100 - expectedExtra * 50;
  await expect(value("Item points")).toHaveText(String(itemPoints));
  const elapsedText = await results.locator(".swag-result-headline span").innerText();
  const [minutes, seconds] = elapsedText.replace(" total time", "").split(":").map(Number);
  const elapsed = minutes * 60 + seconds;
  const speedBonus = Number((await value("Speed bonus").innerText()).replace("+", ""));
  expect(speedBonus).toBeGreaterThan(0);
  expect(Math.abs(speedBonus - Math.round(2000 * expectedCorrect / (totalRequired + expectedExtra) / (1 + elapsed / 60)))).toBeLessThanOrEqual(3);
  await expect(game.getByLabel("Score")).toHaveText(`${itemPoints + speedBonus} pts`);
  if (process.env.SWAG_PREVIEW) await page.screenshot({ path: info.outputPath("swag-results-desktop.png") });
  await expect(results.locator(".swag-result-headline span")).toHaveText(elapsedText);

  await game.getByRole("button", { name: "Play again" }).click();
  await expect(game.getByLabel("Score")).toHaveText("0 pts");
  await expect(ticket.getByText("ORDER 1 / 10", { exact: true })).toBeVisible();
  await expect(desk(0)).toBeVisible();
  // Empty orders are allowed, but earn neither item points nor a speed bonus.
  for (let index = 0; index < 10; index++) await done.click();
  await expect(value("Correct items")).toHaveText(`0 / ${totalRequired}`);
  await expect(value("Missing items")).toHaveText(String(totalRequired));
  await expect(value("Speed bonus")).toHaveText("+0");
  await expect(game.getByLabel("Score")).toHaveText("0 pts");

  await game.getByRole("button", { name: "Play again" }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  // CSS resizes before the renderer. Wait for its drawing buffer and the
  // next station frame to apply the portrait camera zoom before picking.
  await expect(page.locator(".scene-layer canvas")).toHaveJSProperty("width", 390);
  await clickProp(-0.50, 0.08, -0.17);
  await expect(desk(1)).toBeVisible();
  if (process.env.SWAG_PREVIEW) await page.screenshot({ path: info.outputPath("swag-packing-mobile.png") });
  await clickProp(-0.487, 0.108, 0.143);
  await expect(desk(0)).toBeVisible();
  await game.getByRole("button", { name: "Exit" }).click();
  await expect(game).toHaveCount(0);
  await expect(page.locator(".scene-name.is-local")).toBeVisible();
  await expect(play).toBeVisible();
});

test("an event player can aim, finish a basketball round, and return to the office", async ({ page }) => {
  await page.goto("/");
  await openAvatarEditor(page, "BasketballPlayer");
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toBeVisible();
  const elevator = page.getByRole("button", { name: /Use the elevator/ });
  await holdUntil(page, "d", () => expect(elevator).toBeVisible());
  await elevator.click();
  await page.getByRole("button", { name: /Floor 3/ }).click();
  await expect(page.getByRole("dialog", { name: "Elevator" })).toHaveCount(0);
  await expect(page.locator(".floor-status")).toHaveText("3F Conference & Lounge");
  await walkToCoordinate(page, 3, "a", "x", 7.2, false);

  const play = page.getByRole("button", { name: /Play basketball/ });
  await holdUntil(page, "w", () => expect(play).toBeVisible());
  await play.click();
  const court = page.getByRole("region", { name: "Basketball" });
  const shoot = court.getByRole("button", { name: "Shoot" });
  const score = court.getByLabel("Baskets");
  await expect(court).toBeFocused();
  await expect(page.getByRole("button", { name: "Event games" })).toHaveCount(0);
  await expect(page.locator(".scene-name.is-local")).toBeHidden();
  await expect(score).toHaveText("0 / 5");

  await page.keyboard.press("Space");
  await expect(court.getByText("Miss", { exact: true })).toBeVisible();
  await page.mouse.move(850, 490);
  await page.mouse.down();
  await page.mouse.move(821, 490);
  await page.mouse.up();
  await shoot.click();
  await expect(court.getByText("Basket!", { exact: true })).toBeVisible();
  await expect(score).toHaveText("1 / 5");

  for (let attempt = 3; attempt <= 5; attempt++) {
    await shoot.click();
    await expect(court.getByRole("img", { name: `${attempt} of 5 shots taken` })).toBeVisible();
  }
  await expect(court.getByRole("button", { name: "Play again" })).toBeFocused();
  await expect(court.getByRole("button", { name: "Back to office" })).toBeVisible();
  await expect(court.getByRole("button", { name: "Exit" })).toHaveCount(0);
  await page.keyboard.press("Space");
  await expect(score).toHaveText("0 / 5");
  await expect(shoot).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(court).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Exit", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Event games" })).toHaveCount(0);
  await expect(page.locator(".scene-name.is-local")).toBeVisible();
  await expect(play).toBeVisible();
});

for (const mode of ["event"] as const) {
  test(`Coffee Corner Pour-Off plays at the coffee cart in the shared ${mode} office`, async ({ page }) => {
    await page.goto("/");
    await openAvatarEditor(page, "CoffeePlayer");
    await page.getByRole("button", { name: "Enter the office" }).click();
    await expect(page.locator(".scene-name.is-local")).toBeVisible();
    await walkToCoordinate(page, 1, "d", "x", 7.3, true);
    await walkToCoordinate(page, 1, "w", "y", 5.2, false);

    const play = page.getByRole("button", { name: /Play Coffee Corner Pour-Off/ });
    await expect(play).toBeVisible();
    await expect(page.getByRole("button", { name: /Pour a coffee/ })).toHaveCount(0);
    await play.click();

    const coffee = page.getByRole("region", { name: "Coffee Corner Pour-Off" });
    const serve = coffee.getByRole("button", { name: "Serve latte" });
    await expect(coffee).toBeFocused();
    await expect(coffee.getByText("Heart · 1 / 3")).toBeVisible();
    await expect(coffee.getByLabel("Score")).toHaveText("0%");
    await expect(serve).toBeDisabled();

    for (const next of ["Leaf · 2 / 3", "This Dot · 3 / 3", "Three lattes served"]) {
      await page.mouse.move(800, 450);
      await page.mouse.down();
      await page.mouse.move(830, 455, { steps: 8 });
      await page.mouse.up();
      await expect(serve).toBeEnabled();
      await serve.click();
      await expect(coffee.getByText(next, { exact: true })).toBeVisible();
    }

    await expect(coffee.getByLabel("Score")).toHaveText(/\d+ \/ 300/);
    await coffee.getByRole("button", { name: "Play again" }).click();
    await expect(coffee.getByText("Heart · 1 / 3")).toBeVisible();
    await expect(serve).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(coffee).toHaveCount(0);
    await expect(page.locator(".scene-name.is-local")).toBeVisible();
    await expect(play).toBeVisible();
  });
}

test("Cup Catch scores drops, loses hearts on misses, and restarts at the cooler", async ({ page }) => {
  await page.goto("/");
  await openAvatarEditor(page, "CupCatcher");
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toBeVisible();
  await walkToCoordinate(page, 1, "d", "x", 4.43, true);
  const play = page.getByRole("button", { name: /Play Water Cooler Cup Catch/ });
  await holdUntil(page, "w", () => expect(play).toBeVisible());
  await play.click();

  const cooler = page.getByRole("region", { name: "Water Cooler Cup Catch" });
  const score = cooler.getByLabel("Score");
  const hearts = (remaining: number) => cooler.getByRole("img", { name: `${remaining} of 3 hearts remaining` });
  await expect(hearts(3)).toBeVisible();
  await expect(score).toHaveText("1");
  await page.keyboard.press("ArrowLeft");
  await expect(score).toHaveText("2");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(score).toHaveText("3");
  await expect(hearts(3)).toBeVisible();

  await expect(hearts(2)).toBeVisible();
  await expect(hearts(1)).toBeVisible();
  await expect(cooler.getByText("Game over")).toBeVisible();
  await expect(hearts(0)).toBeVisible();
  await cooler.getByRole("button", { name: "Play again" }).click();
  await expect(score).toHaveText("0");
  await expect(hearts(3)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(cooler).toHaveCount(0);
  await expect(play).toBeVisible();
});

test("Office RC Grand Prix races around the office floor", async ({ page }) => {
  await page.goto("/");
  await openAvatarEditor(page, "RaceDriver");
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toBeVisible();
  await walkToCoordinate(page, 1, "d", "x", 4.43, true);
  await walkToCoordinate(page, 1, "w", "y", -1.02, false);

  const play = page.getByRole("button", { name: /Play Office RC Grand Prix/ });
  await holdUntil(page, "a", () => expect(play).toBeVisible());
  await play.click();
  const track = page.getByRole("region", { name: "Office RC Grand Prix" });
  await expect(track).toBeVisible();
  await expect(page.locator(".scene-name.is-local")).toBeHidden();
  await expect(page.locator(".scene-layer canvas")).toBeVisible();
  await expect(page.getByRole("button", { name: "Run program" })).toHaveCount(0);
  await expect(track.getByText(/Lap 1 \/ 3/)).toBeVisible();
  const countdown = track.locator(".activity-countdown");
  await expect(countdown).toHaveText(/^[321]$/);
  const time = track.getByLabel("Score");
  await expect(time).toHaveText("0:00.0");
  await holdUntil(page, "w", () => expect(time).toHaveText(/0:0[1-9]\.\d/, { timeout: 8_000 }));
  await expect(countdown).toHaveCount(0);
  await expect(track.getByText(/Next: North aisle/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(track).toHaveCount(0);
  await expect(page.locator(".scene-name.is-local")).toBeVisible();
});

test("Desk Golf opens from the lounge and returns to the office after a putt", async ({ page }) => {
  await page.goto("/");
  await openAvatarEditor(page, "Golfer");
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toBeVisible();
  const elevator = page.getByRole("button", { name: /Use the elevator/ });
  await holdUntil(page, "d", () => expect(elevator).toBeVisible());
  await elevator.click();
  await page.getByRole("button", { name: /Floor 3/ }).click();
  await expect(page.getByRole("dialog", { name: "Elevator" })).toHaveCount(0);
  await expect(page.locator(".floor-status")).toHaveText("3F Conference & Lounge");
  await expect(elevator).toBeVisible();
  await walkToCoordinate(page, 3, "a", "x", 5.05, false);

  const play = page.getByRole("button", { name: /Play Desk Golf/ });
  await holdUntil(page, "w", () => expect(play).toBeVisible());
  await play.click();
  const golf = page.getByRole("region", { name: "Desk Golf" });
  await expect(golf).toBeFocused();
  await expect(page.locator(".scene-name.is-local")).toBeHidden();
  for (let step = 0; step < 3; step++) await page.keyboard.press("ArrowRight");
  await expect(golf.getByRole("slider")).toHaveCount(0);
  const meter = golf.getByRole("meter", { name: "Power" });
  const putt = golf.getByRole("button", { name: "Putt" });
  await putt.hover();
  await page.mouse.down();
  await expect(meter).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await page.mouse.up();
  await expect(meter).toHaveCount(0);
  await expect(golf.getByText("0 strokes")).toBeVisible();

  await page.keyboard.down("Space");
  await page.waitForFunction(() => Number(document.querySelector('[role="meter"][aria-label="Power"]')?.getAttribute("aria-valuenow")) >= 52);
  await page.keyboard.up("Space");
  await expect(golf.getByText("Sunk!", { exact: true })).toBeVisible();
  await expect(golf.getByRole("button", { name: "Next hole" })).toBeFocused();
  await page.keyboard.press("Space");
  await expect(golf.getByLabel("Current hole")).toHaveText("2 / 5");
  await putt.click();
  await expect(golf.getByText("1 stroke")).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(golf).toHaveCount(0);
  await expect(page.locator(".scene-name.is-local")).toBeVisible();
});

test("a refreshed employee look keeps personal clothing choices until reset", async ({ page }) => {
  const profile = EMPLOYEES.find(({ id }) => id === "tracy")!;
  await page.goto("/");
  // A draft saved before shapes were available, with a custom pair of jeans.
  await page.evaluate(() => {
    localStorage.setItem("clockedIn.employee.tracy", JSON.stringify({
      appearance: { skin: "beige", hairStyle: "longStraight", hairColor: "black",
        outfit: "navy", glasses: false, bottoms: "jeans" },
    }));
  });
  await page.getByRole("textbox", { name: "Access code" }).fill(profile.firstName + profile.birthdayDay);
  await page.getByRole("button", { name: "Enter office", exact: true }).click();
  const shape = page.getByRole("combobox", { name: "Body shape" });
  await expect(shape).toHaveValue("b");
  await shape.selectOption("a");
  await expect(shape).toHaveValue("a");
  await page.getByRole("tab", { name: "Bottoms" }).click();
  const bottoms = page.getByRole("combobox", { name: "Bottoms", exact: true });
  await expect(bottoms).toHaveValue("jeans");
  await page.getByRole("button", { name: "Reset my look" }).click();
  await expect(bottoms).toHaveValue("skirt");
  await page.getByRole("tab", { name: "Look" }).click();
  await expect(shape).toHaveValue("b");
});

test("Shape C presets update untouched looks and respect a saved shape until reset", async ({ page }) => {
  await page.goto("/");
  const shape = page.getByRole("combobox", { name: "Body shape" });
  for (const id of ["elliott", "brandon", "daniel"]) {
    const profile = EMPLOYEES.find(employee => employee.id === id)!;
    // Cover a first visit, a legacy draft, and a deliberate switch from A to B.
    if (id !== "elliott") {
      await page.evaluate(({ id, appearance }) => {
        const previous = { ...appearance, bodyShape: "a" };
        const saved = id === "brandon" ? { appearance: previous }
          : { appearance: { ...previous, bodyShape: "b" }, presetAppearance: previous };
        localStorage.setItem(`clockedIn.employee.${id}`, JSON.stringify(saved));
      }, { id, appearance: profile.appearance });
    }
    await page.getByRole("textbox", { name: "Access code" }).fill(profile.firstName + profile.birthdayDay);
    await page.getByRole("button", { name: "Enter office", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Your first name" })).toHaveValue(profile.firstName);
    if (id === "daniel") {
      await expect(shape).toHaveValue("b");
      await page.getByRole("button", { name: "Reset my look" }).click();
    }
    await expect(shape).toHaveValue("c");
    await page.getByRole("button", { name: "Back" }).click();
  }
});

test("a custom avatar is visible to coworkers in the shared event", async ({ page, browser }) => {
  const name = "CustomCoworker";
  await page.goto("/");
  const lobbyUrl = page.url();
  await openAvatarEditor(page, name);
  await expect(page.locator(".avatar-preview canvas")).toBeVisible();
  await page.getByRole("button", { name: "Randomize" }).click();
  const shape = page.getByRole("combobox", { name: "Body shape" });
  await expect(shape.getByRole("option")).toHaveText(["Shape A", "Shape B", "Shape C"]);
  await shape.selectOption("b");
  await shape.selectOption("c");
  await expect(shape).toHaveValue("c");
  await page.getByRole("combobox", { name: "Hair style" }).selectOption("curlyLong");
  await page.getByRole("checkbox", { name: "Glasses" }).check();
  await page.getByRole("checkbox", { name: "Earrings" }).check();
  await page.getByRole("combobox", { name: "Facial hair" }).selectOption("mustache");
  await page.getByRole("tab", { name: "Tops" }).click();
  await page.getByRole("combobox", { name: "Top style" }).selectOption("jacket");
  await page.getByRole("tab", { name: "Bottoms" }).click();
  await page.getByRole("combobox", { name: "Bottoms", exact: true }).selectOption("skirt");
  await page.getByRole("group", { name: "Bottoms color" }).getByRole("button", { name: "Sand" }).click();
  await page.getByRole("group", { name: "Shoe color" }).getByRole("button", { name: "Cream" }).click();
  await page.getByRole("tab", { name: "Accessories" }).click();
  await page.getByRole("combobox", { name: "Accessory" }).selectOption("headphones");
  await page.getByRole("tab", { name: "Tops" }).click();
  const outfit = page.getByRole("group", { name: "Outfit color" }).getByRole("button", { name: "Coral" });
  await outfit.click();
  await expect(outfit).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Back" }).click();
  await openAvatarEditor(page, name);
  await page.getByRole("tab", { name: "Tops" }).click();
  await expect(outfit).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("combobox", { name: "Top style" })).toHaveValue("jacket");
  await page.getByRole("tab", { name: "Accessories" }).click();
  await expect(page.getByRole("combobox", { name: "Accessory" })).toHaveValue("headphones");
  await page.getByRole("button", { name: "Preview wave" }).click();
  await expect(page.locator(".avatar-preview .scene-emote")).toHaveText("👋");
  await page.reload();
  await openAvatarEditor(page, name);
  await expect(shape).toHaveValue("c");
  await expect(page.getByRole("combobox", { name: "Hair style" })).toHaveValue("curlyLong");
  await expect(page.getByRole("checkbox", { name: "Earrings" })).toBeChecked();
  await page.getByRole("tab", { name: "Tops" }).click();
  await expect(outfit).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("combobox", { name: "Top style" })).toHaveValue("jacket");

  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page).toHaveURL(lobbyUrl);
  await expect(page.getByRole("combobox", { name: "Room" })).toHaveCount(0);
  await expect(page.locator(".scene-name.is-local")).toHaveText(name);

  const coworker = await browser.newPage();
  try {
    await coworker.goto(page.url());
    await openAvatarEditor(coworker, "OfficeGuest");
    await expect(coworker.getByRole("combobox", { name: "Room" })).toHaveCount(0);
    await coworker.getByRole("button", { name: "Enter the office" }).click();
    const remote = coworker.locator(".scene-name:not(.is-local)").filter({ hasText: name });
    await expect(remote).toHaveText(name);
    await expect(remote).toBeVisible();
    const appearance = await coworker.evaluate((name) =>
      (window as OfficeWindow).__officeNet.latest?.players.find(player => player.name === name)?.appearance, name);
    expect(appearance).toMatchObject({ bodyShape: "c", outfit: "coral", outfitStyle: "jacket", bottoms: "skirt", bottomColor: "sand",
      shoes: "cream", accessory: "headphones", earrings: true, mustache: true });
    await page.bringToFront();
    await page.keyboard.press("q");
    await page.getByRole("button", { name: "Wave", exact: true }).click();
    await expect(page.locator(".scene-layer .scene-emote")).toHaveText("👋");
    await expect(coworker.locator(".scene-layer .scene-emote")).toHaveText("👋");
  } finally {
    await coworker.request.post("/api/leave");
    await coworker.close();
  }
});

test("the elevator moves one coworker between the office floors and server room", async ({ page, browser }) => {
  async function walkToPrompt(keys: string[], label: string) {
    await page.bringToFront();
    await page.waitForFunction(() => document.hasFocus() && !document.hidden);
    for (const key of keys) await page.keyboard.down(key);
    try {
      await page.waitForFunction(
        (text) => document.querySelector(".prompt-pill")?.textContent?.includes(text),
        label,
        { timeout: 15_000 },
      );
    } finally {
      for (const key of keys) await page.keyboard.up(key);
    }
  }

  await page.goto("/");
  await openAvatarEditor(page, "FloorTraveler");
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".floor-status")).toHaveText("1F Reception");
  await expect(page.locator(".scene-name.is-local")).toHaveText("FloorTraveler");

  const guest = await browser.newPage();
  try {
    await guest.goto(page.url());
    await openAvatarEditor(guest, "LobbyCoworker");
    await guest.getByRole("button", { name: "Enter the office" }).click();
    const traveler = guest.locator(".scene-name:not(.is-local)").filter({ hasText: "FloorTraveler" });
    await expect(traveler).toHaveText("FloorTraveler");
    const travelerFloor = () => guest.evaluate(async () => {
      const { net } = await import("/src/game/net.ts");
      return net.latest?.players.find((player: { name: string }) => player.name === "FloorTraveler")?.floor;
    });

    const elevator = page.getByRole("button", { name: /Use the elevator/ });
    await walkToPrompt(["d"], "Use the elevator");

    await elevator.click();
    const dialog = page.getByRole("dialog", { name: "Elevator" });
    await expect(dialog.getByRole("button", { name: /Floor 1/ })).toBeDisabled();
    await dialog.getByRole("button", { name: /Floor 2/ }).click();
    await expect(page.locator(".floor-status")).toHaveText("2F Team Rooms");
    await expect(traveler).toHaveCount(0);
    await expect(guest.locator(".floor-status")).toHaveText("1F Reception");
    await expect.poll(travelerFloor).toBe(2);

    await page.bringToFront();
    await elevator.click();
    await dialog.getByRole("button", { name: /Floor 3/ }).click();
    await expect(page.locator(".floor-status")).toHaveText("3F Conference & Lounge");
    await expect(page.locator(".scene-name.is-npc").filter({ hasText: "Sam" })).toHaveCount(0);

    await elevator.click();
    await dialog.getByRole("button", { name: /B1 · Server Room/ }).click();
    await dialog.getByLabel("B1 password").fill("incorrect");
    await dialog.getByRole("button",{name:"Unlock B1"}).click();
    await expect(dialog.getByRole("alert")).toHaveText("Incorrect B1 password.");
    await dialog.getByLabel("B1 password").fill("admin1234");
    await dialog.getByRole("button",{name:"Unlock B1"}).click();
    await expect(page.locator(".floor-status")).toHaveText("B1 Server Room");
    await expect.poll(travelerFloor).toBe(BASEMENT_FLOOR);
    await expect(traveler).toHaveCount(0);
    await page.bringToFront();
    await elevator.click();
    await expect(dialog.getByRole("button", { name: /B1 · Server Room/ })).toBeDisabled();
    await dialog.getByRole("button", { name: "Close elevator" }).click();
    await walkToPrompt(["a"], "Use the DOT-9 console");
    await page.getByRole("button", { name: /Use the DOT-9 console/ }).click();
    await expect(page.getByRole("heading", { name: "DOT-9 console" })).toBeVisible();
    await page.getByRole("button", { name: "Close panel" }).click();
    // The main approach connects the operator desk directly to the lift.
    await walkToPrompt(["d"], "Use the elevator");
    await elevator.click();
    await dialog.getByRole("button", { name: /Floor 1/ }).click();
    await expect(page.locator(".floor-status")).toHaveText("1F Reception");
    await expect(traveler).toHaveText("FloorTraveler");
  } finally {
    await guest.request.post("/api/leave");
    await guest.close();
  }
});

test("a chair seats one coworker at a time and becomes free when they stand", async ({ page, browser }) => {
  const approachChair = async (coworker: Page, label: string) => {
    await coworker.bringToFront();
    await coworker.keyboard.down("a");
    try {
      await coworker.waitForFunction(
        (text) => document.querySelector(".prompt-pill")?.textContent?.includes(text),
        label,
      );
    } finally {
      await coworker.keyboard.up("a");
    }
  };

  await page.goto("/");
  await openAvatarEditor(page, "SeatedCoworker");
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toHaveText("SeatedCoworker");
  await approachChair(page, "Sit on chair");
  await page.getByRole("button", { name: /Sit on chair/ }).click();
  const stand = page.getByRole("button", { name: /Stand up/ });
  await expect(stand).toBeVisible();

  const guest = await browser.newPage();
  try {
    await guest.goto(page.url());
    await openAvatarEditor(guest, "SecondCoworker");
    await guest.getByRole("button", { name: "Enter the office" }).click();
    await expect(guest.locator(".scene-name.is-local")).toHaveText("SecondCoworker");
    await approachChair(guest, "Chair occupied");
    await guest.getByRole("button", { name: /Chair occupied/ }).click();
    await expect(guest.getByText("Someone is already sitting there.")).toBeVisible();
    await page.bringToFront();
    await stand.click();
    await expect(stand).toHaveCount(0);

    await guest.bringToFront();
    await guest.getByRole("button", { name: /Sit on chair/ }).click();
    await expect(guest.getByRole("button", { name: /Stand up/ })).toBeVisible();
  } finally {
    await guest.request.post("/api/leave");
    await guest.close();
  }
});

test("Hosted Dance-off pulls a Dot Clash match and a solo game onto Floor 9 and returns everyone", async ({ page, browser }, info) => {
  test.setTimeout(90_000);
  const host = await browser.newPage();
  const seats = await Promise.all([0, 1].map(() => browser.newPage({ viewport: { width: 800, height: 540 } })));
  const players = [...seats, page];
  const button = (name: string) => host.getByRole("button", { name, exact: true });
  const stats = async (): Promise<EventStats> => (await host.request.get("/api/admin/state")).json();
  const state = (tab: Page) => tab.evaluate(async () => {
    const s = (await import("/src/store.ts")).useGame.getState();
    const me = s.view!.players.find(p => p.id === s.selfId)!;
    return { panel: s.worldPanel, station: !!s.stationRound, seat: me.seatId, floor: me.floor, scoreboard: s.scoreboard,
      prompt: s.prompt?.id, cards: s.cards?.clash.players.length, phase: s.cards?.clash.phase, dance: s.view!.danceOff };
  });
  try {
    await host.goto("/admin#group-games");
    await host.getByLabel("Admin password").fill("DotHQ-Event-2026!");
    await button("Sign in").click();
    await host.getByLabel("Start hosted games as practice").check();
    for (const [i, tab] of seats.entries()) {
      await enterOffice(tab, ["Jules", "Ash"][i]);
      const playerId = (await officePlayer(tab)).id;
      expect((await host.request.post("/api/admin/action", { data: { action: "move", playerId, from: 1, to: 3 } })).ok()).toBe(true);
      // Relocation clears held keys when the scene consumes the new position.
      await expect.poll(() => state(tab)).toMatchObject({ floor: 3, prompt: "elevator" });
      await (await approachTable(tab, true)).click();
      await tab.getByRole("button", { name: /JOIN OFFICE GAME/ }).press("Enter");
      await expect.poll(async () => (await state(tab)).cards).toBe(i + 1);
    }
    await enterOffice(page, "Sky");
    await walkToCoordinate(page, 1, "d", "x", 4.43, true);
    const play = page.getByRole("button", { name: /Play Water Cooler Cup Catch/ });
    await holdUntil(page, "w", () => expect(play).toBeVisible());
    await play.click();
    await expect.poll(() => state(page)).toMatchObject({ panel: "cup-catch", station: true });
    await seats[0].getByRole("button", { name: /START MATCH/ }).press("Enter");
    await expect.poll(() => state(seats[1])).toMatchObject({ panel: "card-table", phase: "choosing", cards: 2 });
    const before = await stats();
    const ids = (await Promise.all(players.map(officePlayer))).map(p => p.id).sort();
    await button("Prepare Dance-off").click();
    await expect(button("Start game")).toBeEnabled();
    const prepared = await stats();
    const roundId = prepared.hostedLobby!.id;
    expect(prepared.danceOff).toMatchObject({ id: roundId, phase: "prepared", players: 3 });
    for (const tab of players) {
      await expect.poll(() => state(tab)).toMatchObject({ panel: "dance-off", station: false, cards: 0, seat: "", floor: DISCO_FLOOR,
        dance: { roundId, hosted: true, phase: "prepared", startsAt: 0, endsAt: 0, notes: [] } });
      await expect(tab.getByText("Waiting for the host to start the game.")).toBeVisible();
    }
    const spots = await Promise.all(players.map(officePlayer));
    expect(new Set(spots.map(p => [p.x, p.y].join())).size).toBe(3);
    expect((await host.request.post("/api/admin/action", { data: { action: "end-dance", roundId } })).status()).toBe(409);
    await host.locator(".admin-group-game").filter({ has: button("Start game") }).screenshot({ path: info.outputPath("dance-admin.png") });
    await button("Start game").click();
    await expect(button("End Dance-off")).toBeEnabled();
    await expect(button("Prepare Basketball Shootout")).toBeDisabled();
    expect((await host.request.post("/api/admin/action", { data: { action: "prepare-game", game: "rc-race" } })).status()).toBe(409);
    for (const tab of players) {
      await expect(tab.getByRole("region", { name: "Dance-off countdown" })).toBeVisible();
      await expect(tab.getByRole("button", { name: /Leave round|Join dance-off/ })).toHaveCount(0);
      await tab.keyboard.press("Escape");
      await tab.evaluate(() => (window as OfficeWindow).__officeNet.danceOff({ action: "leave" }));
      const { dance } = await state(tab);
      expect(dance).toMatchObject({ roundId, hosted: true, scored: false });
      expect(dance.participants.map(p => p.id).sort()).toEqual(ids);
      expect(dance.notes).toHaveLength(24);
    }
    await page.screenshot({ path: info.outputPath("dance-countdown.png") });
    await button("End Dance-off").click();
    await expect(button("Prepare Dance-off")).toBeEnabled();
    const ended = await stats();
    expect(ended.danceOff).toBeNull();
    expect(ended.danceResults).toMatchObject({ id: roundId, scored: false, reindeerAwarded: false });
    expect(ended.danceResults!.standings.filter(p => !p.forfeited)).toHaveLength(3);
    expect(ended.eventScoring).toEqual(before.eventScoring);
    for (const tab of players) {
      await expect.poll(() => state(tab)).toMatchObject({ panel: null, station: false, seat: "", cards: 0,
        floor: tab === page ? 1 : 3, scoreboard: "dance-off", dance: { phase: "idle" } });
      await expect(tab.getByRole("dialog", { name: "Dance-off results" })).toBeVisible();
    }
    await button("Prepare Dance-off").click();
    await button("Cancel game").click();
    await expect(button("Prepare Dance-off")).toBeEnabled();
    for (const tab of players)
      await expect.poll(() => state(tab)).toMatchObject({ panel: null, floor: tab === page ? 1 : 3, scoreboard: null });
    expect((await stats()).danceResults).toEqual(ended.danceResults);
  } finally {
    const current = await stats();
    if (current.hostedLobby?.game === "dance-off")
      await host.request.post("/api/admin/action", { data: { action: "cancel-game", lobbyId: current.hostedLobby.id } });
    else if (current.danceOff)
      await host.request.post("/api/admin/action", { data: { action: "end-dance", roundId: current.danceOff.id } });
    for (const tab of seats) {
      await tab.request.post("/api/leave");
      await tab.close();
    }
    await host.request.post("/api/admin/logout");
    await host.close();
  }
});

test("Prepare interrupts a private card match and cancellation returns the player without scoring", async ({ page, request }) => {
  const admin = async (data: object) => {
    const response = await request.post("/api/admin/action", { data });
    expect(response.ok()).toBe(true);
    return (await response.json()).stats;
  };
  const game = () => page.evaluate(async () => {
    const store = performance.getEntriesByType("resource").find(r => new URL(r.name).pathname === "/src/store.ts")!;
    const s = (await import(store.name)).useGame.getState();
    return { panel: s.worldPanel, mode: s.cards?.mode, clash: s.cards?.clash.phase,
      countdown: s.stationRound?.countdown ?? null, driving: s.stationRound?.driving, scoreboard: s.scoreboard };
  });
  let lobbyId: string | undefined;
  try {
    expect((await request.post("/api/admin/login", { data: { password: "DotHQ-Event-2026!" } })).ok()).toBeTruthy();
    await enterOffice(page, "CardRacer");
    await visitConferenceFloor(page);
    await (await approachTable(page, true)).click();
    await page.getByRole("button", { name: /PLAY COMPUTER.*one computer/ }).press("Enter");
    await page.getByRole("button", { name: /START VS COMPUTER/ }).press("Enter");
    await expect.poll(game).toMatchObject({ panel: "card-table", mode: "solo", clash: "choosing" });
    const before = await (await request.get("/api/admin/state")).json();
    const prepared = await admin({ action: "prepare-game", game: "rc-race", scored: true });
    lobbyId = prepared.hostedLobby.id;
    expect(prepared.rcRace).toMatchObject({ phase: "prepared", id: lobbyId });
    await expect.poll(() => officePlayer(page)).toMatchObject({ floor: 1, seatId: "", usingComputer: false });
    await expect.poll(game).toMatchObject({ panel: "group-rc-race", mode: "office", clash: "lobby", countdown: null, driving: false });
    await page.keyboard.press("Escape");
    await page.keyboard.press("w");
    await page.evaluate(() => {
      const net = (window as OfficeWindow).__officeNet;
      net.rcRace({ action: "drive", raceId: net.latest!.rcRace!.id, throttle: 1, steer: 0, inputAt: 1 });
    });
    expect((await request.post("/api/admin/action", { data: { action: "end-race", raceId: lobbyId } })).status()).toBe(409);
    expect((await game()).panel).toBe("group-rc-race");
    const canceled = await admin({ action: "cancel-game", lobbyId });
    lobbyId = undefined;
    expect(canceled.rcRace).toBeNull();
    expect(canceled.rcResults).toEqual(before.rcResults);
    expect(canceled.eventScoring).toEqual(before.eventScoring);
    expect(canceled.eventStandings).toEqual(before.eventStandings);
    await expect.poll(game).toMatchObject({ panel: null, mode: "office", clash: "lobby", scoreboard: null });
    await expect.poll(() => officePlayer(page)).toMatchObject({ floor: 3, seatId: "" });
  } finally {
    if (lobbyId) await admin({ action: "cancel-game", lobbyId });
    await request.post("/api/admin/logout");
  }
});
