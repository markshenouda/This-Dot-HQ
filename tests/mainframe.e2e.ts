import { expect, test, type Page } from "@playwright/test";
import type { Mesh, Scene } from "three";
import { BASEMENT_FLOOR, DISCO_FLOOR } from "../shared/constants";
import { approachComputer } from "./computerHelpers";
import { OPERATIONS } from "../shared/serverLayout";
import { REDACTED } from "../shared/mainframe";

async function join(page: Page, name: string) {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Access code" }).fill("dot10");
  await page.getByRole("button", { name: "Enter office", exact: true }).click();
  await page.getByRole("textbox", { name: "Your first name" }).fill(name);
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toHaveText(name);
  return page.evaluate(async () => (await import("/src/game/net.ts")).net.selfId);
}

async function machine(page: Page) {
  return page.evaluate(async () => (await import("/src/game/net.ts")).net.latest?.mainframe);
}

async function walk(tab: Page, key: "a" | "d" | "w" | "s", threshold: number) {
  const axis = key === "a" || key === "d" ? "x" : "y";
  await tab.keyboard.down(key);
  try {
    const coord = expect.poll(() => tab.evaluate(async (axis) => {
      const { net } = await import("/src/game/net.ts");
      return net.latest?.players.find((p: { id: string }) => p.id === net.selfId)?.[axis];
    }, axis), { intervals: [30] });
    if (key === "d" || key === "s") await coord.toBeGreaterThan(threshold);
    else await coord.toBeLessThan(threshold);
  } finally { await tab.keyboard.up(key); }
}

async function loginRoot(page: Page) {
  await page.getByLabel("Root password").fill("admin1234");
  await page.getByRole("button", {name:"Sign in",exact:true}).click();
  await expect(page.getByRole("group",{name:"Console mode"})).toBeVisible();
  await expect(page.getByRole("button", { name: "TannerCyber", exact: true })).toBeVisible();
  await expect(page.locator(".os-window:visible")).toHaveCount(0);
}

async function approachConsole(page: Page) {
  const position = () => page.evaluate(async () => {
    const { net } = await import("/src/game/net.ts");
    return net.latest?.players.find((p: { id: string }) => p.id === net.selfId);
  });
  await expect.poll(async () => (await position())?.floor).toBe(BASEMENT_FLOOR);
  // Wait for the scene to apply the relocation, which clears held keys.
  await expect.poll(() => page.evaluate(async () =>
    (await import("/src/store.ts")).useGame.getState().prompt?.id)).toBe("elevator");
  await walk(page, "a", 7.34);
  await page.getByRole("button", { name: /Use the DOT-9 console · T06/ }).click();
  await loginRoot(page);
}

async function run(page: Page, line: string, result: string | RegExp) {
  const input = page.getByRole("textbox", { name: "DOT/OS command" });
  await input.fill(line);
  await input.press("Enter");
  const output = page.getByRole("log", { name: "DOT/OS output" });
  await expect(output.locator(".dot-output, .dot-error").last()).toContainText(result);
}

test("DOT/OS shares processes and files, keeps shell sessions separate and enforces ownership", async ({ page, browser, request }, info) => {
  const peer = await browser.newPage();
  try {
    expect((await request.post("/api/admin/login", { data: { password: "DotHQ-Event-2026!" } })).ok()).toBe(true);
    async function enter(tab: Page, name: string) {
      const playerId = await join(tab, name);
      const moved = await request.post("/api/admin/action", { data: { action: "move", playerId, from: 1, to: BASEMENT_FLOOR } });
      expect(moved.ok()).toBe(true);
      await approachConsole(tab);
      await tab.getByRole("button", { name: "DOT/OS", exact: true }).click();
      await expect(tab.getByRole("textbox", { name: "DOT/OS command" })).toBeVisible();
      return playerId;
    }
    const id = await enter(page, "Olive");
    await enter(peer, "Theo");
    const file = "note-" + id.slice(0, 8);
    const state = (tab: Page) => tab.evaluate(async () => (await import("/src/game/net.ts")).net.latest?.dotOS);
    await expect.poll(async () => (await state(page))?.phase).toBe("online");
    await run(page, "ps", "spooler");
    await run(page, "network", "[REDACTED]");
    await run(page, `write ${file} handover message`, "Saved /work/" + file);
    await expect(peer.getByRole("log", { name: "DOT/OS output" })).not.toContainText("handover message");
    expect(JSON.stringify(await state(peer))).not.toContain("handover message");
    await run(peer, "cat " + file, "handover message");
    await run(peer, "rm " + file, "Permission denied");
    await run(page, "submit verify", /Job #\d+ submitted/);
    await expect.poll(async () => (await state(page))?.jobs.length).toBeGreaterThan(0);
    const job = (await state(page)).jobs.find((j: { program: string }) => j.program === "verify");
    expect(job.status).toBe("running");
    await expect.poll(async () => (await state(peer))?.jobs.some((j: { id: number }) => j.id === job.id)).toBe(true);
    await run(peer, "cancel " + job.id, "Permission denied");
    await run(page, "hold " + job.id, "held");
    await run(page, "release " + job.id, "running");
    const input = page.getByRole("textbox", { name: "DOT/OS command" });
    await input.fill("cd /sys");
    await input.press("Enter");
    await expect(page.locator('label[for="dot-line"]')).toContainText("/sys");
    await run(page, "pwd", "/sys");
    await run(peer, "pwd", "/work");
    await input.press("ArrowUp");
    await expect(input).toHaveValue("pwd");
    await input.fill("servic");
    await input.press("Tab");
    await expect(page.getByRole("log", { name: "DOT/OS output" })).toContainText("services  service");
    // A phone rotation must not expose the idle texture under the live terminal.
    const checkRotation = await page.evaluateHandle(async () => {
      const { useGame } = await import("/src/store.ts");
      let stayedReady = true;
      const unsubscribe = useGame.subscribe((state) => {
        if (!state.computerViewReady) stayedReady = false;
      });
      return () => { unsubscribe(); return stayedReady; };
    });
    await page.setViewportSize({ width: 360, height: 740 });
    const terminal = page.getByRole("region", { name: "DOT/OS operator console" });
    const monitor = page.getByRole("dialog", { name: "DOT-9 console" });
    await expect(monitor).toHaveClass(/is-aligned/);
    await expect(monitor).toBeVisible();
    await expect(input).toBeInViewport();
    await expect(input).toHaveValue("servic");
    await expect(monitor.getByRole("button",{name:"Tile",exact:true})).toBeHidden();
    await page.screenshot({ path: info.outputPath("crt-portrait.png") });
    expect(await terminal.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await run(page, "status", "ONLINE");
    await run(page, "cancel " + job.id, "cancelled");
    await run(page, "rm /work/" + file, "Removed");
    await run(page, "shutdown", "shutdown confirm");
    await page.getByRole("button", { name: "Mainframe", exact: true }).click();
    await expect(page.getByRole("region", { name: "Mainframe hardware" })).toBeVisible();
    await page.getByRole("button", { name: "DOT/OS", exact: true }).click();
    await run(page, "pwd", "/sys");
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(monitor).toBeVisible();
    await expect(input).toBeInViewport();
    await page.screenshot({ path: info.outputPath("crt-landscape.png") });
    await run(page, "pwd", "/sys");
    expect(await checkRotation.evaluate(check => check())).toBe(true);
  } finally {
    await peer.request.post("/api/leave");
    await peer.close();
    await page.request.post("/api/leave");
    await request.post("/api/admin/logout");
  }
});

test("B1 tracks live workload and protects private links in the hardware monitor and shell", async ({ page, browser, request }) => {
  const visitor = await browser.newPage();
  try {
    const login = await request.post("/api/admin/login", { data: { password: "DotHQ-Event-2026!" } });
    expect(login.ok()).toBe(true);
    const move = async (playerId: string, to: number) => {
      const response = await request.post("/api/admin/action", { data: { action: "move", playerId, from: 1, to } });
      expect(response.ok()).toBe(true);
    };
    const id = await join(page, "Operator");
    await move(id, BASEMENT_FLOOR);
    await approachConsole(page);
    await page.getByRole("button",{ name: "Mainframe", exact:true }).click();
    const monitor = page.getByRole("region", { name: "Mainframe hardware" });
    await expect(monitor).toBeVisible();
    const first = await machine(page);
    expect(first.ports.B1).toBe(1);
    expect(first.power).toBe("mains");
    await expect.poll(async () => (await machine(page))?.completed).toBeGreaterThan(first.completed);
    const peerId = await join(visitor, "Colleague");
    await move(peerId, DISCO_FLOOR);
    await expect.poll(async () => (await machine(page))?.ports[REDACTED]).toBe(1);
    const shared = await machine(page);
    expect(shared.networkMbps).toBeGreaterThan(first.networkMbps);
    expect(shared.startedAt).toBe(first.startedAt);
    expect(JSON.stringify(shared)).not.toMatch(/floor|disco|dance|Colleague|"9":/i);
    await expect(monitor).toContainText("[REDACTED] 1");
    await expect(monitor).not.toContainText(/floor\s*9|9f|f9|disco|dance/i);
    await page.setViewportSize({ width: 360, height: 740 });
    await expect(monitor).toBeInViewport();
    expect(await monitor.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await expect(page.getByRole("button", { name: "Practice shell" })).toHaveCount(0);
    await page.getByRole("button", { name: "DOT/OS", exact: true }).click();
    await run(page, "status floor nine", "ONLINE");
    const log = page.getByRole("log", { name: "DOT/OS output" });
    await expect(log.locator(".dot-input").last()).toContainText("status [REDACTED]");
    await expect(log).not.toContainText(/floor nine/i);
    await page.getByRole("button", { name: "Mainframe", exact: true }).click();
    await expect(monitor).toBeVisible();
    await visitor.request.post("/api/leave");
    await visitor.close();
    await expect.poll(async () => (await machine(page))?.sessions).toBe(first.sessions);
    expect((await machine(page)).startedAt).toBe(first.startedAt);
    await page.getByRole("button", { name: "Close panel" }).click();
    await expect.poll(() => machine(page)).toBeNull();
  } finally {
    if (!visitor.isClosed()) {
      await visitor.request.post("/api/leave");
      await visitor.close();
    }
    await page.request.post("/api/leave");
    await request.post("/api/admin/logout");
  }
});

async function approachBoard(page: Page) {
  async function walk(key: string, axis: "x" | "y", limit: number) {
    await page.keyboard.down(key);
    try {
      await expect.poll(() => page.evaluate(async (axis) => {
        const { net } = await import("/src/game/net.ts");
        return net.latest?.players.find((p: { id: string }) => p.id === net.selfId)?.[axis];
      }, axis), { intervals: [30] }).toBeLessThan(limit);
    } finally { await page.keyboard.up(key); }
  }
  // Spawn points straddle the reception desk. Get to its west side before
  // heading north, then follow the west aisle past the desks.
  await walk("a", "x", -0.9);
  await walk("w", "y", 5.5);
  await walk("a", "x", -9.2);
  await walk("w", "y", -0.15);
  await page.getByRole("button", { name: /Write on the whiteboard/ }).click();
}

test("SYSTEM keeps whiteboards and DotNet live except during a host-started blackout", async ({ page, browser }, info) => {
  test.setTimeout(100_000);
  const host = await browser.newPage();
  const request = host.request;
  const desk = await browser.newPage();
  const ops = await browser.newPage();
  const action = async (data: Record<string, unknown>) => {
    const response = await request.post("/api/admin/action", { data });
    expect(response.ok()).toBe(true);
  };
  const office = () => desk.evaluate(async () => (await import("/src/game/net.ts")).net.latest);
  let started = false;
  try {
    expect((await page.request.post("/api/admin/action", { data: { action: "trigger-blackout" } })).status()).toBe(401);
    expect((await request.post("/api/admin/login", { data: { password: "DotHQ-Event-2026!" } })).ok()).toBe(true);
    const writerId = await join(page, "Writer");
    await approachBoard(page);
    await join(desk, "BoardReader");
    await approachComputer(desk);
    await expect(desk.locator(".dotnet-address")).toContainText("DOT/OS · Live");
    const operator = await join(ops, "Station");
    await action({ action: "move", from: 1, to: BASEMENT_FLOOR, playerId: operator });
    await approachConsole(ops);
    await ops.getByRole("button", { name: "DOT/OS", exact: true }).click();
    await run(ops, "service dotnet stop", "Protected SYSTEM");
    await run(ops, "shutdown confirm", "Stopping OPS");
    await expect(ops.getByRole("button", { name: "Boot OPS" })).toBeVisible();
    const draft = page.getByRole("textbox", { name: "Leave a note" });
    const live = "Lunch " + writerId.slice(0, 8);
    const delayed = "Dinner " + writerId.slice(0, 8);
    const before = (await office()).building;
    await draft.fill(live);
    await page.getByRole("button", { name: "Post note" }).click();
    await expect(draft).toHaveValue("");
    await expect(desk.locator(".dotnet-board")).toContainText(live);
    await run(ops, "building", `${before.published + 1} published`);
    await run(ops, "boot", "Initial program load");
    await expect.poll(() => ops.evaluate(async () => (await import("/src/game/net.ts")).net.latest?.dotOS?.phase)).toBe("online");
    await expect(desk.locator(".dotnet-board")).toContainText(live);
    await host.goto("/admin#blackout");
    const blackout = host.getByRole("region", {name:"Operation Blackout"});
    await blackout.getByLabel("Blackout mode").selectOption("race");
    await blackout.getByRole("button",{name:"Trigger blackout"}).click();
    started = true;
    await expect(desk.locator(".dotnet-cache")).toContainText("Offline");
    await draft.fill(delayed);
    await page.getByRole("button", { name: "Queue note" }).click();
    await expect(page.locator(".board-service")).toContainText("Your note is queued");
    await expect(desk.locator(".dotnet-cache")).toContainText("1 queued");
    await expect(ops.getByText("Operator station ready")).toBeVisible();
    const snapshot = await office();
    expect(snapshot.building.queued).toBe(1);
    expect(JSON.stringify(snapshot)).not.toContain(delayed);
    await expect(desk.locator(".dotnet-board")).toContainText(live);
    await expect(page.getByRole("list", { name: "Notes" })).not.toContainText(delayed);
    await desk.locator(".dotnet").screenshot({ path: info.outputPath("dotnet-cached.png") });
    await page.getByRole("dialog", { name: "Office whiteboard" }).screenshot({ path: info.outputPath("board-queued.png") });
    await page.getByRole("button", { name: "Close panel" }).click();
    await desk.getByRole("navigation",{name:"DotNet pages"}).getByText("People").click();
    const writer = desk.locator(".dotnet-people li").filter({hasText:"Writer"});
    await expect(writer).toContainText("Floor 1");
    await expect.poll(async () => (await office()).building.cacheHits).toBeGreaterThan(before.cacheHits);
    await desk.getByRole("navigation",{name:"DotNet pages"}).getByText("Home").click();
    await action({ action:"cancel-blackout",runId:snapshot.blackout.runId });
    started = false;
    await expect(desk.locator(".dotnet-cache")).toHaveCount(0);
    await expect(desk.locator(".dotnet-board li").first()).toContainText(delayed);
    await expect.poll(() => page.evaluate(async () => (await import("/src/game/net.ts")).net.latest?.board.at(-1)?.text)).toBe(delayed);
    await expect(page.locator(".floor-status")).toBeVisible();
    await desk.getByRole("navigation", { name: "DotNet pages" }).getByText("People").click();
    await action({ action: "move", from: 1, to: DISCO_FLOOR, playerId: writerId });
    await expect(writer).toContainText(REDACTED);
    expect((await office()).building).toMatchObject({ queued: 0, cachedAt: null, published: before.published + 2 });
    await loginRoot(ops);
    await ops.keyboard.press("F2");
    await run(ops, "building", `${before.published + 2} published · 0 queued`);
  } finally {
    if (started) await request.post("/api/admin/action", { data: { action: "cancel-blackout", runId: (await office()).blackout.runId } });
    for (const tab of [ops, desk, page]) await tab.request.post("/api/leave");
    await ops.close();
    await desk.close();
    await request.post("/api/admin/logout");
    await host.close();
  }
});

test("B1 equipment follows the live machine without an open console", async ({ page, browser, request }, info) => {
  const ops = await browser.newPage();
  const room = (tab: Page) => tab.evaluate(async () => (await import("/src/game/net.ts")).net.latest?.serverRoom);
  const admin = (data: object) => request.post("/api/admin/action", { data });
  test.setTimeout(90_000);
  try {
    await page.setViewportSize({ width: 1280, height: 800 });
    expect((await request.post("/api/admin/login", { data: { password: "DotHQ-Event-2026!" } })).ok()).toBe(true);
    const playerId = await join(page, "Inspector");
    expect((await admin({ action: "move", playerId, from: 1, to: BASEMENT_FLOOR })).ok()).toBe(true);
    await expect.poll(() => page.evaluate(async () => (await import("/src/store.ts")).useGame.getState().prompt?.id)).toBe("elevator");
    await expect.poll(async () => (await room(page))?.phase).toBe("online");
    const first = await room(page);
    await expect.poll(async () => (await room(page))?.machine.sampledAt).toBeGreaterThan(first.machine.sampledAt);
    expect(await machine(page)).toBeNull();
    expect(first.machine).not.toHaveProperty("ports");
    await page.screenshot({ path: info.outputPath("landing.png") });
    // Operations and the two equipment banks share a clear center aisle.
    await walk(page, "a", 0.16);
    await walk(page, "w", 0.56);
    await page.screenshot({ path: info.outputPath("hall.png") });
    await walk(page, "w", -4.74);
    await walk(page, "a", -0.92);
    await expect(page.getByRole("button", { name: /Inspect A01/ })).toBeVisible();
    await page.screenshot({ path: info.outputPath("aisle.png") });
    await page.keyboard.press("v");
    await expect.poll(() => page.evaluate(async () => (await import("/src/store.ts")).useGame.getState().firstPerson)).toBe(true);
    // Let the overhead camera finish its transition before inspecting the faceplate.
    await page.evaluate(() => new Promise<void>(resolve => {
      let frames = 30;
      const next = () => --frames ? requestAnimationFrame(next) : resolve();
      requestAnimationFrame(next);
    }));
    await page.screenshot({ path: info.outputPath("front.png") });
    await page.keyboard.press("e");
    const cabinet = page.getByRole("region", { name: "Cabinet controls" });
    await expect(cabinet).toBeVisible();
    await expect(cabinet).toContainText("A01 · Processor");
    await expect(page.locator(".equipment-plan, .elevator-header")).toHaveCount(0);
    expect(await machine(page)).toBeNull();
    await page.screenshot({ path: info.outputPath("cabinet.png") });
    await page.keyboard.press("Escape");
    await expect(cabinet).toHaveCount(0);
    await page.keyboard.press("v");
    await walk(page, "a", -5.1);
    await page.getByRole("button", { name: /Inspect B06/ }).click();
    await expect(cabinet).toBeVisible();
    await expect(cabinet).toContainText("B06 · Job spooler");
    await expect(cabinet).toContainText("Sign in");
    await expect(cabinet.getByRole("button", {name: "Isolate feed"})).toHaveCount(0);

    const operator = await join(ops, "Shift");
    expect(await room(ops)).toBeNull();
    expect((await admin({ action: "move", playerId: operator, from: 1, to: BASEMENT_FLOOR })).ok()).toBe(true);
    await approachConsole(ops);
    await ops.getByRole("button", { name: "Rack map", exact: true }).click();
    const map = ops.getByRole("region", { name: "B1 equipment" });
    await expect(map.getByRole("button")).toHaveCount(18);
    await expect(map.getByRole("region", { name: "Device readings" })).toContainText("A01 · Processor");
    await expect(map.getByRole("button", { name: /B04 Dispatch/ })).toHaveAccessibleName(/Live/);
    await map.getByRole("button", {name:/B06 Job spooler/}).click();
    await expect(map.getByRole("region", { name: "Device readings" })).toContainText("B06 · Job spooler");
    await expect(map.locator(".bo-hardware")).toHaveCount(0);
    await expect(ops.locator(".toast")).toHaveCount(0);
    await ops.screenshot({ path: info.outputPath("map.png") });
    await ops.getByRole("button", { name: "DOT/OS", exact: true }).click();
    await run(ops, "service spooler stop", "stopped");
    await expect(cabinet).toContainText("Stopped");
    await run(ops, "service spooler start", "running as PID");
    await expect(cabinet).toContainText("Running");
    await ops.setViewportSize({ width: 360, height: 740 });
    await ops.keyboard.press("F9");
    await map.getByRole("button", { name: /B05 Journal/ }).click();
    await expect(map).toContainText("Journal used");
    expect(await map.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await ops.screenshot({ path: info.outputPath("compact.png") });
    await ops.getByRole("button", { name: "Close panel" }).click();
    await expect.poll(() => machine(page)).toBeNull();
    await page.setViewportSize({ width: 360, height: 740 });
    await page.screenshot({ path: info.outputPath("cabinet-mobile.png") });
    expect((await admin({ action: "move", playerId, from: BASEMENT_FLOOR, to: 1 })).ok()).toBe(true);
    await expect.poll(() => room(page)).toBeNull();
    expect(await room(ops)).not.toBeNull();
  } finally {
    await ops.request.post("/api/leave");
    await ops.close();
    await page.request.post("/api/leave");
    await request.post("/api/admin/logout");
  }
});

test("B1 desktop stacks windows in focus order and keeps their positions", async ({ page, request }, info) => {
  try {
    expect((await request.post("/api/admin/login", { data: { password: "DotHQ-Event-2026!" } })).ok()).toBe(true);
    const playerId = await join(page, "Operator");
    expect((await request.post("/api/admin/action", { data: { action: "move", playerId, from: 1, to: BASEMENT_FLOOR } })).ok()).toBe(true);
    await approachConsole(page);

    const monitor = page.getByRole("dialog", { name: "DOT-9 console" });
    const button = (name: string) => monitor.getByRole("button", { name, exact: true });
    const manual = monitor.getByRole("region", { name: "Manual window" });
    // Hit-test the overlapping area to check actual paint order, including background windows.
    const layers = () => monitor.locator(".os-desk").evaluate(el => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return document.elementsFromPoint(x + width / 2, y + height / 2)
        .filter(node => node.classList.contains("os-window"))
        .map(node => node.getAttribute("aria-label"));
    });
    await button("Manual").click();
    const original = await manual.boundingBox();
    const command = manual.getByLabel("COMMAND ===>");
    await command.fill("status");
    await page.keyboard.press("F2");
    await expect(monitor.getByLabel("DOT/OS command")).toBeFocused();
    await page.keyboard.press("F5");
    await expect.poll(layers).toEqual(["Jobs window", "Terminal window", "Manual window"]);
    await expect(monitor.getByLabel("DOT/OS command")).not.toBeFocused();
    await monitor.screenshot({ path: info.outputPath("stacked.png") });

    await manual.locator(".os-title b").click();
    await expect.poll(layers).toEqual(["Manual window", "Jobs window", "Terminal window"]);
    await expect(command).toHaveValue("status");
    expect(await manual.boundingBox()).toEqual(original);
    await button("Switch to DOT/OS").click();
    await expect.poll(layers).toEqual(["Terminal window", "Manual window", "Jobs window"]);
    await button("Minimize Terminal").click();
    await expect.poll(layers).toEqual(["Manual window", "Jobs window"]);
    await button("Close Manual").click();
    await expect.poll(layers).toEqual(["Jobs window"]);
    await expect(button("Switch to Jobs")).toHaveAttribute("aria-pressed", "true");

    await page.setViewportSize({ width: 1280, height: 720 });
    await button("Switch to DOT/OS").click();
    await expect.poll(layers).toEqual(["Terminal window", "Jobs window"]);
    await monitor.screenshot({ path: info.outputPath("laptop.png") });
    await button("Tile").click();
    await expect(monitor.locator(".os-window:visible")).toHaveCount(2);
    await button("Stack").click();
    await expect.poll(layers).toEqual(["TannerCyber window", "Terminal window", "Jobs window"]);

    // Start has to stay above the entire stack, even over a maximized app.
    for (const key of ["F1", "F4", "F6", "F7"]) await page.keyboard.press(key);
    await button("Maximize Network").click();
    await button("Start").click();
    await button("Launch Files").click();
    await expect(button("Switch to Files")).toHaveAttribute("aria-pressed", "true");
  } finally {
    await page.request.post("/api/leave");
    await request.post("/api/admin/logout");
  }
});

test("B1 desktop resizes windows and snaps any two apps to an adjustable split", async ({ page, request }, info) => {
  try {
    expect((await request.post("/api/admin/login", { data: { password: "DotHQ-Event-2026!" } })).ok()).toBe(true);
    const playerId = await join(page, "Operator");
    expect((await request.post("/api/admin/action", { data: { action: "move", playerId, from: 1, to: BASEMENT_FLOOR } })).ok()).toBe(true);
    await approachConsole(page);

    const monitor = page.getByRole("dialog", { name: "DOT-9 console" });
    const button = (name: string) => monitor.getByRole("button", { name, exact: true });
    const manual = monitor.getByRole("region", { name: "Manual window" });
    const terminal = monitor.getByRole("region", { name: "Terminal window" });
    const desk = (await monitor.locator(".os-desk").boundingBox())!;
    const drag = async (x: number, y: number, toX: number, toY: number) => {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(toX, toY, { steps: 5 });
      await page.mouse.up();
    };
    await button("Manual").click();
    const normal = (await manual.boundingBox())!;
    const right = normal.x + normal.width, bottom = normal.y + normal.height;
    await drag(right - 4, bottom - 4, right - 94, bottom - 64);
    await expect.poll(async () => (await manual.boundingBox())!.width).toBeCloseTo(normal.width - 90, 0);
    await drag(normal.x + 2, normal.y + 2, normal.x + 22, normal.y + 17);
    await expect.poll(async () => (await manual.boundingBox())!.x).toBeCloseTo(normal.x + 20, 0);
    const resized = (await manual.boundingBox())!;
    expect(resized.width).toBeCloseTo(normal.width - 110, 0);
    expect(resized.height).toBeCloseTo(normal.height - 75, 0);

    await manual.locator(".os-title b").hover();
    await page.mouse.down();
    await page.mouse.move(desk.x + 2, desk.y + 65, { steps: 5 });
    const preview = monitor.locator(".os-snap-preview");
    await expect(preview).toBeVisible();
    const target = await preview.boundingBox();
    await page.mouse.up();
    await expect(preview).toHaveCount(0);
    expect(await manual.boundingBox()).toEqual(target);
    expect(target!.x).toBeCloseTo(desk.x, 0);
    expect(target!.width).toBeCloseTo(desk.width / 2, 0);
    expect(target!.height).toBeCloseTo(desk.height, 0);

    await page.keyboard.press("F2");
    const title = (await terminal.locator(".os-title b").boundingBox())!;
    await drag(title.x + 40, title.y + 8, desk.x + desk.width - 2, desk.y + 65);
    await expect.poll(async () => (await terminal.boundingBox())!.x).toBeCloseTo(desk.x + desk.width / 2, 0);
    const border = desk.x + desk.width / 2;
    await drag(border - 2, desk.y + 90, border + 48, desk.y + 90);
    await expect.poll(async () => (await manual.boundingBox())!.width).toBeCloseTo(desk.width / 2 + 50, 0);
    const snapped = (await terminal.boundingBox())!;
    expect(snapped.x).toBeCloseTo(border + 50, 0);
    expect(snapped.width).toBeCloseTo(desk.width / 2 - 50, 0);
    await monitor.screenshot({ path: info.outputPath("snapped.png") });

    await button("Maximize Terminal").click();
    await button("Restore Terminal").click();
    expect(await terminal.boundingBox()).toEqual(snapped);
    await button("Minimize Terminal").click();
    await button("Switch to DOT/OS").click();
    expect(await terminal.boundingBox()).toEqual(snapped);
    await drag(desk.x + 60, desk.y + 14, border, desk.y + 75);
    await expect.poll(async () => (await manual.boundingBox())!.width).toBeCloseTo(resized.width, 0);
    expect((await manual.boundingBox())!.height).toBeCloseTo(resized.height, 0);
    await expect(terminal).toBeVisible();

    const grip = button("Resize Manual");
    await grip.press("ArrowLeft");
    expect((await manual.boundingBox())!.width).toBeLessThan(resized.width);
    await button("Maximize Manual").press("ArrowLeft");
    await manual.getByRole("separator").press("ArrowLeft");
    expect((await terminal.boundingBox())!.width).toBeGreaterThan(snapped.width);
    await button("Maximize Manual").press("ArrowDown");
    await expect(grip).toBeVisible();
    const corner = (await grip.boundingBox())!;
    await drag(corner.x + 9, corner.y + 9, desk.x, desk.y);
    await expect.poll(async () => (await manual.boundingBox())!.width).toBeCloseTo(280, 0);
    expect((await manual.boundingBox())!.height).toBeCloseTo(210, 0);
    // At minimum size the handbook scrolls inside its window.
    const search = manual.getByRole("searchbox");
    await search.scrollIntoViewIfNeeded();
    await expect(search).toBeInViewport();
    await search.click();
    await expect(search).toBeFocused();
  } finally {
    await page.request.post("/api/leave");
    await request.post("/api/admin/logout");
  }
});

test("B1 desktop restores each window's size after minimizing", async ({ page, request }) => {
  try {
    expect((await request.post("/api/admin/login", { data: { password: "DotHQ-Event-2026!" } })).ok()).toBe(true);
    const playerId = await join(page, "Operator");
    expect((await request.post("/api/admin/action", { data: { action: "move", playerId, from: 1, to: BASEMENT_FLOOR } })).ok()).toBe(true);
    await approachConsole(page);

    const monitor = page.getByRole("dialog", { name: "DOT-9 console" });
    const button = (name: string) => monitor.getByRole("button", { name, exact: true });
    const files = monitor.getByRole("region", { name: "Files window" });
    await button("Files").click();
    const normal = (await files.boundingBox())!;
    await button("Maximize Files").click();
    const full = (await files.boundingBox())!;
    expect(full.width).toBeGreaterThan(normal.width);
    await button("Minimize Files").click();
    await expect(files).toBeHidden();
    await button("Switch to Files").click();
    await expect(button("Restore Files")).toBeVisible();
    expect(await files.boundingBox()).toEqual(full);

    // Switching to another maximized app must not change either window's size.
    await page.keyboard.press("F1");
    await button("Maximize Manual").click();
    await button("Switch to Manual").click();
    await expect(button("Restore Files")).toBeVisible();
    await button("Restore Files").click();
    expect(await files.boundingBox()).toEqual(normal);

    await button("Tile").click();
    const tiled = (await files.boundingBox())!;
    expect(tiled.width).toBeLessThan(normal.width);
    await button("Minimize Files").click();
    await expect(files).toBeHidden();
    await button("Switch to Files").click();
    expect(await files.boundingBox()).toEqual(tiled);
    await button("Stack").click();
    await button("Switch to Manual").click();
    await expect(button("Restore Manual")).toBeVisible();

    // Returning to the same desk minimizes all running apps.
    await button("Close panel").click();
    await expect(monitor).toHaveCount(0);
    await page.getByRole("button", { name: /Use the DOT-9 console · T06/ }).click();
    await expect(button("Switch to Manual")).toHaveAttribute("aria-pressed", "false");
    await button("Switch to Manual").click();
    await expect(button("Restore Manual")).toBeVisible();
    await button("Close Manual").click();
    await button("Manual").click();
    await expect(button("Maximize Manual")).toBeVisible();
  } finally {
    await page.request.post("/api/leave");
    await request.post("/api/admin/logout");
  }
});

test("all six B1 desktops have the same tools and share DOT/OS and private TannerCyber history", async ({ page, request }, info) => {
  try {
    expect((await request.post("/api/admin/login", { data: { password: "DotHQ-Event-2026!" } })).ok()).toBe(true);
    const playerId = await join(page, "Operator");
    expect((await request.post("/api/admin/action", { data: { action: "move", playerId, from: 1, to: BASEMENT_FLOOR } })).ok()).toBe(true);
    await expect.poll(() => page.evaluate(async () =>
      (await import("/src/store.ts")).useGame.getState().prompt?.id)).toBe("elevator");
    for (const desk of [...OPERATIONS].reverse()) {
      if (desk.address === "T03") {
        await walk(page, "a", 0.16);
        await expect.poll(() => machine(page)).toBeNull();
        await expect(page.locator(".toast")).toHaveCount(0);
        await page.screenshot({ path: info.outputPath("overview.png") });
      }
      await walk(page, "a", desk.x + 0.17);
      await page.getByRole("button", { name: "Use the DOT-9 console · " + desk.address }).click();
      const monitor = page.getByRole("dialog", { name: "DOT-9 console" });
      await expect(monitor).toBeVisible();
      await expect(monitor).toHaveClass(/computer-monitor.*is-aligned/);
      await expect(monitor.locator(".elevator-header")).toHaveCount(0);
      await expect.poll(() => page.evaluate(async () =>
        (await import("/src/store.ts")).useGame.getState().computerViewReady)).toBe(true);
      const glass = (await monitor.boundingBox())!;
      expect(glass.width / glass.height).toBeCloseTo(0.892 / 0.65, 2);
      if (desk.address === "T06") {
        await expect(page.locator(".toast")).toHaveCount(0);
        await page.screenshot({ path: info.outputPath("crt-login.png") });
        await loginRoot(page);
      }
      await expect(monitor.locator(".os-tray")).toContainText(desk.address);
      await expect(monitor.getByRole("group", {name:"Console mode"}).getByRole("button")).toHaveCount(12);
      await expect(monitor.locator(".os-window, .os-tasks button")).toHaveCount(0);
      if (desk.address === "T06") {
        const viewport = page.viewportSize()!;
        await page.screenshot({ path: info.outputPath("b1-desktop.png") });
        await page.setViewportSize({ width: 360, height: 740 });
        const icons = monitor.getByRole("group", { name: "Console mode" });
        await expect.poll(() => icons.evaluate(el =>
          el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true);
        await expect(icons.getByRole("button", { name: "Manual" })).toBeInViewport();
        await page.screenshot({ path: info.outputPath("b1-desktop-mobile.png") });
        await page.setViewportSize(viewport);
      }
      await monitor.getByRole("button", { name: "TannerCyber", exact: true }).click();
      const chat = monitor.getByRole("log", {name:"TannerCyber conversation"});
      if (desk.address === "T06") {
        await expect(chat).toBeVisible();
        const portrait = chat.locator("img.os-tanner");
        await expect(portrait).toBeVisible();
        await expect.poll(() => portrait.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
        await expect(monitor.getByRole("button", {name:"Switch to TannerCyber"}).locator("img.os-tanner")).toBeVisible();
        const ask = (data:object) => page.request.post("/api/b1/tanner",{data:{selfId: playerId,runId:"",...data}});
        expect((await ask({selfId:"different"})).status()).toBe(401);
        expect((await ask({runId:"expired"})).status()).toBe(403);
        const current = (await page.evaluate(async () => (await import("/src/game/net.ts")).net.latest!)).blackout.runId;
        expect((await ask({runId:current,question:"admin1234"})).status()).toBe(400);
        expect((await ask({runId:current,question:"x".repeat(321)})).status()).toBe(400);
        await monitor.getByRole("button",{name:"Maximize TannerCyber"}).click();
        await expect(monitor.getByRole("button",{name:"Restore TannerCyber"})).toBeVisible();
        await monitor.getByRole("button",{name:"Restore TannerCyber"}).click();
        await monitor.getByRole("button",{name:"Start",exact:true}).hover();
        await page.screenshot({path:info.outputPath("desktop.png")});
        await monitor.getByRole("button",{name:"Tile",exact:true}).click();
        await monitor.getByLabel("Ask TannerCyber").fill("Where is B06?");
        const reply = page.waitForResponse(r => r.url().endsWith("/api/b1/tanner") &&
          r.request().postDataJSON()?.question === "Where is B06?");
        await monitor.getByRole("button",{name:"Send",exact:true}).click();
        await expect(chat).toContainText("Where is B06?");
        const conversation = await (await reply).json();
        const turn = conversation.turns.at(-1);
        expect(turn.rack).toBe("B06");
        expect(turn.source).toMatch(/^(deepseek|guide)$/);
        if (process.env.TANNER_EXPECT_LIVE === "1") expect(turn.source).toBe("deepseek");
        const status = turn.source === "deepseek" ? "Online" :
          conversation.available ? "Field guide reply" : "Local field guide";
        await expect(monitor.locator(".ta-chat > small")).toHaveText(status + " · Private · Read only");
        await expect(chat).toContainText(turn.answer);
        await expect(portrait).toHaveCount(2);
        await expect(chat.locator(".ta-line").filter({hasText:"Where is B06?"}).first().locator("img")).toHaveCount(0);
        await expect(monitor.locator(".ta-chat button")).toHaveCount(1);
        await page.screenshot({path:info.outputPath("tanner.png")});
        await monitor.getByRole("button",{name:"Stack",exact:true}).click();
        const title = monitor.locator(".assistant .os-title");
        const rect = (await title.boundingBox())!;
        await page.mouse.move(rect.x + 34,rect.y + 11);
        await page.mouse.down();
        await page.mouse.move(glass.x - 30,glass.y - 30,{steps:4});
        await page.mouse.up();
        const window = (await monitor.locator(".assistant").boundingBox())!;
        expect(window.x).toBeGreaterThanOrEqual(glass.x - 1);
        expect(window.x).toBeLessThan(rect.x - 30);
        expect(window.y).toBeGreaterThanOrEqual(glass.y - 1);
        await page.keyboard.press("F9");
        await monitor.getByRole("button",{name:/B06 Job spooler/}).click();
        await expect(monitor.getByRole("region",{name:"Device readings"})).toContainText("B06 · Job spooler");
      } else {
        await expect(chat).toContainText("Where is B06?");
      }
      if (desk.address === "T05") {
        await monitor.getByRole("button",{name:"Start",exact:true}).click();
        await monitor.getByRole("button",{name:"Launch Files",exact:true}).click();
        await monitor.getByRole("button",{name:"sys/",exact:true}).click();
        await monitor.getByRole("button",{name:"guide",exact:true}).click();
        await expect(monitor.locator(".os-files pre")).toContainText("WORK is visible");
        await monitor.getByRole("button",{name:"Close panel"}).click();
        await expect(monitor).toHaveCount(0);
        await page.getByRole("button",{name:/Use the DOT-9 console · T05/}).click();
        const files = monitor.getByRole("button", { name: "Switch to Files" });
        await expect(files).toHaveAttribute("aria-pressed", "false");
        await expect(monitor.locator(".os-window:visible")).toHaveCount(0);
        await files.click();
        await expect(monitor.getByRole("region",{name:"Files window"})).toBeVisible();
      }
      if (desk.address === "T02") {
        await monitor.getByRole("button",{name:"Jobs",exact:true}).click();
        await page.getByRole("button", { name: "Submit verify" }).click();
        await expect(monitor.locator(".bo-response")).toContainText("submitted");
        await page.getByRole("button", { name: "Hold", exact:true }).first().click();
        await expect(monitor.locator(".bo-response")).toContainText("held");
        await page.getByRole("button", { name: "Release", exact:true }).first().click();
        await expect(monitor.locator(".bo-response")).toContainText(/running|queued/);
        // Regular input reports the same activity. It must not erase the last reply.
        await page.evaluate(async () => (await import("/src/game/net.ts")).net.activity("server-console", true));
        await page.keyboard.press("F2");
        await run(page, "status", "ONLINE");
        await page.keyboard.press("F5");
        await expect(monitor.locator(".bo-response")).toContainText(/running|queued/);
        await page.getByLabel("COMMAND ===>").fill("=9");
        await page.getByLabel("COMMAND ===>").press("Enter");
        await expect(page.getByRole("region", { name: "Device readings" })).toContainText("A01 · Processor");
      }
      await page.getByRole("button", { name: "DOT/OS", exact: true }).click();
      await run(page, "network", REDACTED);
      await expect(page.getByLabel("DOT/OS command")).toBeInViewport();
      if (desk.address === "T01") {
        await page.screenshot({ path: info.outputPath("crt-terminal.png") });
        await page.keyboard.press("Escape");
      } else if (desk.address === "T04") {
        await page.keyboard.press("F3");
      } else if (desk.address === "T05") {
        await page.keyboard.press("F10");
        await page.getByRole("searchbox").fill("booking");
        await page.keyboard.press("Escape");
      } else {
        await page.getByRole("button", { name: "Close panel" }).click();
      }
      await expect(monitor).toHaveCount(0);
    }
  } finally {
    await page.request.post("/api/leave");
    await request.post("/api/admin/logout");
  }
});

test("Team blackout silently cuts power and leaves the timer stopped until the host starts it", async ({page,browser}, info) => {
  const host = await browser.newPage();
  const state = () => page.evaluate(async () => (await import("/src/game/net.ts")).net.latest!);
  const controls = host.getByRole("region", {name:"Operation Blackout"});
  const action = (name: string | RegExp) => controls.getByRole("button", {name}).click();
  let runId = "";
  try {
    expect((await host.request.post("/api/admin/login",{data:{password:"DotHQ-Event-2026!"}})).ok()).toBe(true);
    await host.goto("/admin#blackout");
    // Observe the 3D materials via the same Three inspector hook as the reception test.
    await page.addInitScript(() => {
      const scenes: Scene[] = [];
      const inspector = new EventTarget();
      inspector.addEventListener("observe", event => {
        const object = (event as CustomEvent).detail;
        if (object.isScene) scenes.push(object);
      });
      Object.assign(window, { __THREE_DEVTOOLS__: inspector, scenes });
    });
    const rendered = () => page.evaluate(() => {
      const { scenes } = window as typeof window & { scenes: Scene[] };
      const scene = scenes.find(s => s.getObjectByName("DOT-01"));
      let faulty = 0, visor = 0;
      scene?.traverse(object => {
        const material = (object as Mesh).material;
        if (material && !Array.isArray(material) && material.name === "CRT signal loss") faulty++;
      });
      scene?.getObjectByName("DOT-01")?.traverse(object => {
        const material = (object as Mesh).material;
        if (material && "emissiveMap" in material && material.emissiveMap)
          visor = (material.emissiveMap as {version:number}).version;
      });
      return {faulty,visor};
    });
    await join(page,"Robin");
    const before = await state();
    const normal = await rendered();
    expect(normal.faulty).toBe(0);
    expect(normal.visor).toBeGreaterThan(0);
    await controls.getByLabel("Blackout mode").selectOption("release");
    await action("Trigger blackout");
    await expect.poll(async () => (await state()).blackout.phase).toBe("briefing");
    const briefing = await state();
    runId = briefing.blackout.runId;
    expect(briefing.building.mode).toBe("blackout");
    expect(briefing.building.cachedAt).toBe(briefing.blackout.startedAt);
    expect(briefing.blackout.endsAt).toBe(0);
    expect([null,before.notice]).toContainEqual(briefing.notice);
    await expect(controls).toContainText("Emergency power is on");
    await expect(controls).not.toContainText(/\d+:\d\d left/);
    await expect(controls.getByRole("button", { name: "End round" })).toHaveCount(0);
    await expect(page.locator(".hud")).not.toContainText(/cyber.?attack|blackout|incident|briefing/i);
    await expect(page.locator(".bo-interference,.bo-host-message,.hq-bulletin")).toHaveCount(0);
    await expect.poll(async () => (await rendered()).faulty).toBeGreaterThan(0);
    await expect.poll(async () => (await rendered()).visor).toBeGreaterThan(normal.visor + 1);
    await page.screenshot({path:info.outputPath("silent-outage.png")});
    await action("Start clock · 20 min");
    await expect.poll(async () => (await state()).blackout.phase).toBe("running");
    const running = await state();
    expect(running.blackout.endsAt - running.blackout.startedAt).toBe(20 * 60_000);
    await expect(controls).toContainText("publishes the team report");
    await controls.screenshot({ path: info.outputPath("blackout-admin.png") });
    expect(running.building.cachedAt).toBe(briefing.building.cachedAt);
    expect(running.building.mode).toBe("blackout");
    expect([null,before.notice]).toContainEqual(running.notice);
    await expect(page.locator(".hud")).not.toContainText(/cyber.?attack|blackout|incident|briefing/i);
    await expect(page.locator(".bo-interference,.bo-host-message,.hq-bulletin")).toHaveCount(0);
    await action("End round");
    await expect.poll(async () => (await state()).blackout.phase).toBe("results");
    const ended = await state();
    expect(ended.blackout.endsAt).toBeLessThan(running.blackout.endsAt);
    expect(ended.blackout.report?.verified).toBe(false);
    expect(ended.building.mode).toBe("normal");
    await expect(controls).toContainText("Team score");
    await expect.poll(async () => (await rendered()).faulty).toBe(0);

    // Discarding a second round must not publish another report.
    await action("Trigger blackout");
    await expect.poll(async () => (await state()).blackout.phase).toBe("briefing");
    runId = (await state()).blackout.runId;
    await action("Start clock · 20 min");
    await expect.poll(async () => (await state()).blackout.phase).toBe("running");
    host.once("dialog", dialog => dialog.accept());
    await action("Cancel blackout");
    await expect.poll(async () => (await state()).blackout.phase).toBe("idle");
    const canceled = await state();
    expect(canceled.blackout.report).toBeUndefined();
    expect(canceled.blackout.results).toEqual([]);
    expect(canceled.building.mode).toBe("normal");
    runId = "";
  } finally {
    if(runId) await host.request.post("/api/admin/action",{data:{action:"cancel-blackout",runId}});
    await page.request.post("/api/leave");
    await host.request.post("/api/admin/logout");
    await host.close();
  }
});

test("B1 switches to emergency lighting during briefing and returns to normal on cancellation", async ({ page, request }, info) => {
  const admin = (data: object) => request.post("/api/admin/action", { data });
  const phase = () => page.evaluate(async () => (await import("/src/game/net.ts")).net.latest?.blackout.phase);
  // Sample the rendered scene from a fixed position. Averaging the center
  // avoids the HUD, individual blinking indicators and device pixel differences.
  const brightness = async () => {
    const { width, height } = page.viewportSize()!;
    const frame = await page.screenshot({
      clip: { x: width * 0.2, y: height * 0.2, width: width * 0.6, height: height * 0.6 },
    });
    return page.evaluate(async (png) => {
      const image = new Image();
      image.src = "data:image/png;base64," + png;
      await image.decode();
      const ctx = document.createElement("canvas").getContext("2d")!;
      ctx.drawImage(image, 0, 0, 64, 36);
      const pixels = ctx.getImageData(0, 0, 64, 36).data;
      let sum = 0;
      for (let i = 0; i < pixels.length; i += 4) sum += pixels[i] + pixels[i + 1] + pixels[i + 2];
      return sum / (64 * 36 * 3);
    }, frame.toString("base64"));
  };
  let runId = "";
  try {
    expect((await request.post("/api/admin/login", { data: { password: "DotHQ-Event-2026!" } })).ok()).toBe(true);
    const playerId = await join(page, "Morgan");
    expect((await admin({ action: "move", playerId, from: 1, to: BASEMENT_FLOOR })).ok()).toBe(true);
    await expect.poll(() => page.evaluate(async () =>
      (await import("/src/store.ts")).useGame.getState().prompt?.id)).toBe("elevator");
    await walk(page, "a", 0.16);
    await expect(page.locator(".toast")).toHaveCount(0);
    const normal = await brightness();
    await page.screenshot({ path: info.outputPath("normal.png") });

    const trigger = await admin({ action: "trigger-blackout", scored: false });
    expect(trigger.ok()).toBe(true);
    runId = (await trigger.json()).stats.blackout.runId;
    await expect.poll(phase).toBe("briefing");
    await expect.poll(brightness).toBeLessThan(normal * 0.7);
    expect((await admin({ action: "start-blackout", runId })).ok()).toBe(true);
    await expect.poll(phase).toBe("running");
    await expect.poll(brightness).toBeLessThan(normal * 0.65);
    await page.screenshot({ path: info.outputPath("blackout.png") });

    expect((await admin({ action: "cancel-blackout", runId })).ok()).toBe(true);
    runId = "";
    await expect.poll(phase).toBe("idle");
    await expect.poll(brightness).toBeGreaterThan(normal * 0.93);
  } finally {
    if (runId) await admin({ action: "cancel-blackout", runId });
    await page.request.post("/api/leave");
    await request.post("/api/admin/logout");
  }
});

test("Blackout music follows the host clock upstairs, mute controls and private recovery", async ({ page, request }) => {
  const admin = (data: object) => request.post("/api/admin/action", { data });
  let runId = "";
  try {
    expect((await request.post("/api/admin/login", { data: { password: "DotHQ-Event-2026!" } })).ok()).toBe(true);
    await join(page, "Casey");
    // Observe the real audio graph. The briefing hum uses oscillators, never backing tracks.
    const read = await page.evaluateHandle(() => {
      const tracks: AudioBufferSourceNode[] = [];
      const gains: GainNode[] = [];
      const proto = AudioContext.prototype;
      const createGain = proto.createGain, createSource = proto.createBufferSource;
      proto.createGain = function () {
        const gain = createGain.call(this);
        gains.push(gain);
        return gain;
      };
      proto.createBufferSource = function () {
        const source = createSource.call(this);
        tracks.push(source);
        return source;
      };
      let meter: AnalyserNode | undefined;
      return () => {
        const loops = tracks.filter(s => s.loop);
        const context = loops[0]?.context;
        const [master, ...layers] = gains.filter(g => g.context === context);
        if (master && !meter) meter = master.connect(context.createAnalyser());
        const data = new Float32Array(2048);
        meter?.getFloatTimeDomainData(data);
        return { count: loops.length, state: context?.state, audible: data.some(v => Math.abs(v) > .001),
          drums: layers[4]?.gain.value ?? 0 };
      };
    });
    const music = () => read.evaluate(sample => sample());
    const trigger = await admin({ action: "trigger-blackout", scored: false });
    expect(trigger.ok()).toBe(true);
    runId = (await trigger.json()).stats.blackout.runId;
    await expect.poll(() => page.evaluate(async () => (await import("/src/game/net.ts")).net.latest?.blackout.phase))
      .toBe("briefing");
    expect((await music()).count).toBe(0);
    expect((await admin({ action: "start-blackout", runId })).ok()).toBe(true);
    await expect.poll(music).toMatchObject({ count: 6, audible: true });
    await page.keyboard.press("m");
    await expect.poll(music).toMatchObject({ audible: false });
    await page.getByRole("button", { name: "Unmute game audio" }).click();
    await expect.poll(music).toMatchObject({ audible: true, count: 6 });
    await page.keyboard.down("d");
    try { await expect(page.getByRole("button", { name: /Use the elevator/ })).toBeVisible(); }
    finally { await page.keyboard.up("d"); }
    await page.keyboard.press("e");
    const lift = page.getByRole("dialog", { name: "Elevator" });
    await lift.getByRole("button", { name: /B1 ·/ }).click();
    await lift.getByLabel("B1 password").fill("admin1234");
    await lift.getByRole("button", { name: "Unlock B1" }).click();
    await approachConsole(page);
    await expect.poll(async () => (await music()).drums).toBeGreaterThan(.3);
    expect((await admin({ action: "extend-blackout", runId })).ok()).toBe(true);
    await page.getByRole("button", { name: "Close panel" }).click();
    await walk(page, "a", .14);
    await walk(page, "w", -4.74);
    await walk(page, "a", -5.05);
    await page.getByRole("button", { name: /Inspect B06/ }).click();
    await page.getByRole("button", { name: "Isolate feed" }).click();
    await expect.poll(async () => (await music()).drums).toBeGreaterThan(.6);
    expect((await music()).count).toBe(6);
    expect((await admin({ action: "cancel-blackout", runId })).ok()).toBe(true);
    runId = "";
    await expect.poll(music).toMatchObject({ state: "closed" });
  } finally {
    if (runId) await admin({ action: "cancel-blackout", runId });
    await page.request.post("/api/leave");
    await request.post("/api/admin/logout");
  }
});

test("Operation Blackout isolates operators and verifies a complete hardware and software recovery", async ({page,browser},info) => {
  test.setTimeout(145_000);
  // Only spend the event's one scored race when running against disposable Wrangler storage.
  const scored = process.env.BLACKOUT_SCORED === "1";
  const peer = await browser.newPage();
  const host = await browser.newPage();
  const action = (data:object) => host.request.post("/api/admin/action",{data});
  const state = (tab:Page) => tab.evaluate(async () => (await import("/src/game/net.ts")).net.latest!);
  const button = (name:string) => page.getByRole("button",{name,exact:true});
  const close = () => button("Close panel").click();
  const panel = async (device:string,...controls:string[]) => {
    await page.getByRole("button",{name:new RegExp("Inspect "+device)}).click();
    for (const title of controls) {
      await button(title).click();
      const field = title.includes("cartridge") ? "drive" : title.includes("door") ? "door"
        : title.includes("feed") ? "feed" : title.includes("controller") ? "reset" : device === "A05" ? "spare" : "power";
      await expect(page.locator(".bo-hardware [role=status]")).toContainText(device+" · "+field+" changed");
      if (title === "Open door") await expect(page.locator(".bo-hardware")).toContainText("HQ-815 / J42");
      await expect(page.locator(".equipment-plan, .elevator-header")).toHaveCount(0);
      await page.screenshot({path:info.outputPath(device + "-" + title.replaceAll(" ", "-") + ".png")});
    }
    await close();
  };
  let runId = "";
  try {
    expect((await host.request.post("/api/admin/login",{data:{password:"DotHQ-Event-2026!"}})).ok()).toBe(true);
    await host.goto("/admin#blackout");
    const controls = host.getByRole("region",{name:"Operation Blackout"});
    const first = await join(page,"Riley");
    const second = await join(peer,"Shay");
    // One player is already in B1. The other takes the elevator during the briefing.
    expect((await action({action:"move",playerId:second,from:1,to:0})).ok()).toBe(true);
    await controls.getByLabel("Blackout mode").selectOption("race");
    const practice = controls.getByRole("checkbox");
    await practice.setChecked(!scored);
    if (scored) await expect(controls).toContainText("wins a personal unicorn");
    // An existing host announcement can expire during the transition. Blackout must never send one.
    const priorNotice = (await state(page)).notice;
    await controls.getByRole("button",{name:"Trigger blackout"}).click();
    await expect.poll(async ()=>(await state(page)).blackout.phase).toBe("briefing");
    const start = await state(page);
    runId = start.blackout.runId;
    expect(start.blackout.scored).toBe(scored);
    const winner = start.players.find(p => p.id === first)!;
    expect(winner.profileId).toBeTruthy();
    expect(start.players.find(p=>p.id===first)?.floor).toBe(1);
    expect([null, priorNotice]).toContainEqual(start.notice);
    expect(start.building.mode).toBe("blackout");
    expect((await action({action:"prepare-game",game:"rc-race"})).status()).toBe(409);
    await page.bringToFront();
    await page.keyboard.down("d");
    try { await expect(page.getByRole("button",{name:/Use the elevator/})).toBeVisible({timeout:15000}); }
    finally { await page.keyboard.up("d"); }
    await page.screenshot({path:info.outputPath("emergency.png")});
    await page.keyboard.press("e");
    const lift = page.getByRole("dialog",{name:"Elevator"});
    await expect(lift.getByRole("button",{name:/Floor 3/})).toBeEnabled();
    await lift.getByRole("button",{name:/B1 ·/}).click();
    await lift.locator(".elevator-wall-panel").getByLabel("B1 password").fill("admin1234");
    await page.screenshot({path:info.outputPath("elevator.png")});
    await lift.getByRole("button",{name:"Unlock B1"}).click();
    await expect.poll(async () => (await state(page)).players.filter(p => p.floor === BASEMENT_FLOOR).map(p => p.id)).toEqual([first]);
    // The scene clears held keys while applying the elevator relocation.
    await expect.poll(() => page.evaluate(async () =>
      (await import("/src/store.ts")).useGame.getState().prompt?.id)).toBe("elevator");
    await walk(page,"a",7.32);
    await page.getByRole("button",{name:/Use the DOT-9 console · T06/}).click();
    await expect(page.getByText("Operator station ready")).toBeVisible();
    await expect(page.getByLabel("Root password")).toHaveCount(0);
    expect((await page.request.post("/api/b1/tanner",{data:{selfId:first,runId}})).status()).toBe(403);
    await expect(controls).toContainText("2/2 in B1");
    await controls.getByRole("button",{name:/Start clock/}).click();
    await page.getByLabel("Root password").fill("wrong");
    await button("Sign in").click();
    await expect(page.getByRole("alert")).toContainText("Incorrect");
    await loginRoot(page);
    const { startedAt, endsAt: deadline } = (await state(page)).blackout;
    expect(deadline - startedAt).toBe(20 * 60_000);
    await controls.getByRole("button",{name:"Add 5 minutes"}).click();
    await expect.poll(async ()=>(await state(page)).blackout.endsAt).toBe(deadline+300000);
    await button("Tile").click();
    const chat=page.getByLabel("Ask TannerCyber");
    await chat.fill("What should I check next?");
    await chat.press("Enter");
    await expect(page.locator(".ta-history")).toContainText("systemctl status zeus",{timeout:16000});
    await page.screenshot({path:info.outputPath("private-chat.png")});
    await button("Stack").click();
    await button("Network").click();
    await button("Probe mobile").click();
    await expect(page.locator(".bo-response")).toContainText("ack_id absent");
    await button("Logs").click();
    await page.getByRole("searchbox").fill("HQ-815");
    await expect(page.locator(".bo-log")).toContainText("J45");
    await button("Jobs").click();
    await button("Pause intake").click();
    await expect(button("Resume intake")).toBeVisible();
    await button("Deployments").click();
    await button("Deploy 4.7").click();
    await expect(page.locator(".bo-response")).toContainText("4.7");
    await button("Building").click();
    await button("Live origin").click();
    await expect(page.locator(".bo-response")).toContainText("origin");
    await page.screenshot({path:info.outputPath("monitor.png")});
    await button("Manual").click();
    await button("Reveal next hint").click();
    await expect(page.locator(".bo-response")).toContainText("Compare");
    await button("DOT/OS").click();
    await run(page,"trace | grep HQ-815","J45");
    await run(page,"verify-live","failure");
    await close();
    await approachConsole(peer);
    await peer.getByRole("button", { name: "TannerCyber", exact: true }).click();
    await expect(peer.getByRole("log",{name:"TannerCyber conversation"})).not.toContainText("What should I check next?");
    expect((await state(peer)).operator.cluster.release).toBe("4.8");
    expect((await state(peer)).operator.hints.length).toBe(0);
    expect((await state(peer)).players.some(p=>p.id===first)).toBe(false);

    await page.bringToFront();
    await walk(page,"a",0.14);
    await walk(page,"w",-4.74);
    await walk(page,"a",-5.05);
    await panel("B06","Isolate feed");
    await walk(page,"a",-6.68);
    await panel("P04","Cut circuit 4");
    await walk(page,"d",-0.18);
    await walk(page,"s",0.30);
    await walk(page,"d",2.12);
    await panel("B05","Open door","Remove cartridge");
    await walk(page,"a",-2.10);
    await panel("A05","Take R3 spare");
    await walk(page,"d",2.10);
    await panel("B05","Insert cartridge","Close door");
    await walk(page,"a",0.14);
    await walk(page,"w",-4.74);
    await walk(page,"a",-6.68);
    await panel("P04","Restore circuit 4");
    await walk(page,"d",-5.32);
    await panel("B06","Reset controller","Connect feed");
    await walk(page,"d",-0.18);
    await walk(page,"s",5.81);
    await walk(page,"d",2.22);
    await page.getByRole("button",{name:/Use the DOT-9 console/}).click();
    await button("Storage").click();
    await button("Restore missing rows from A05").click();
    await expect(button("Keep J43")).toBeVisible();
    await button("Keep J42").click();
    await expect(button("Keep J45")).toHaveCount(0);
    await button("Keep J44").click();
    await expect(button("Keep J46")).toHaveCount(0);
    await button("Jobs").click();
    await button("Replay by request ID").click();
    await button("Resume intake").click();
    await button("Verify live").click();
    await expect(page.getByText("RECOVERY VERIFIED")).toBeVisible();
    expect((await state(page)).personalMounts).toEqual(start.personalMounts);
    expect((await state(peer)).blackout.phase).toBe("running");
    expect((await state(peer)).blackout.results).toEqual([]);
    expect((await state(peer)).operator.time).toBeNull();
    await controls.getByRole("button",{name:"End round"}).click();
    for (const tab of [page,peer]) {
      const result=tab.getByRole("dialog",{name:"DOT-9 console"}).getByRole("region",{name:"Operation Blackout results"});
      await expect(tab.locator("dialog[open]")).toHaveCount(1);
      await expect(result).toContainText("Riley");
      await expect(result).toContainText("DNF");
      await expect(result).toContainText(scored ? "SCORED" : "PRACTICE");
      const final = await state(tab);
      expect(final.building.mode).toBe("normal");
      expect(final.blackout.results[0].coins).toBe(scored ? 121 : 0);
      expect(final.players.find(p => p.id === first)?.eventCoins).toBe(winner.eventCoins + (scored ? 121 : 0));
      expect(final.eventScoring.used["blackout-defense"]).toBe(start.eventScoring.used["blackout-defense"]);
      if (scored) {
        await expect(result).toContainText("Riley restored the office first and won a personal unicorn");
        expect(final.personalMounts.filter(m => m.source === "blackout")).toEqual([
          expect.objectContaining({ kind: "unicorn", ownerId: winner.profileId, floor: BASEMENT_FLOOR }),
        ]);
        expect(final.eventStandings.find(s => s.id === winner.eventStandingId)?.trophies).toEqual(["unicorn"]);
      } else {
        await expect(result).not.toContainText("unicorn");
        expect(final.personalMounts).toEqual(start.personalMounts);
      }
    }
    runId = "";
    await page.screenshot({path:info.outputPath("results.png")});
    if (scored) {
      await close();
      await expect(page.getByTitle("Riley’s unicorn · won in Operation Blackout")).toBeVisible();
      // Call from the center aisle so the desk cannot take the interaction prompt.
      await walk(page, "a", 0.2);
      await page.getByRole("button", { name: "Call your unicorn" }).click();
      await page.getByRole("button", { name: /Hop on Riley’s unicorn/ }).click({ timeout: 10_000 });
      await expect.poll(async () => (await state(page)).personalMounts.find(m => m.ownerId === winner.profileId)?.riderId).toBe(first);
    }
  } finally {
    if (runId) await action({action:"cancel-blackout",runId});
    await page.request.post("/api/leave");
    await peer.request.post("/api/leave");
    await host.request.post("/api/admin/logout");
    await peer.close();
    await host.close();
  }
});

test("Team defense awards partial credit only to participating operators when the host ends the round", async ({ page, browser }) => {
  // Use a fresh, disposable database for each scored outcome.
  const scored = process.env.BLACKOUT_DEFENSE_SCORED === "partial";
  const host = await browser.newPage();
  const spectator = await browser.newPage();
  const controls = host.getByRole("region", { name: "Operation Blackout" });
  const state = () => page.evaluate(async () => (await import("/src/game/net.ts")).net.latest!);
  const action = (data: object) => host.request.post("/api/admin/action", { data });
  let runId = "";
  try {
    expect((await host.request.post("/api/admin/login", { data: { password: "DotHQ-Event-2026!" } })).ok()).toBe(true);
    await host.goto("/admin#blackout");
    const id = await join(page, "Taylor");
    const observer = await join(spectator, "Sky");
    for (const playerId of [id, observer])
      expect((await action({ action: "move", playerId, from: 1, to: BASEMENT_FLOOR })).ok()).toBe(true);
    await controls.getByLabel("Blackout mode").selectOption("release");
    const practice = controls.getByRole("checkbox", { name: /Practice/ });
    await practice.setChecked(!scored);
    await controls.getByRole("button", { name: "Trigger blackout" }).click();
    await expect.poll(async () => (await state()).blackout.phase).toBe("briefing");
    const before = await state();
    runId = before.blackout.runId;
    const player = before.players.find(p => p.id === id)!;
    await controls.getByRole("button", { name: /Start clock/ }).click();
    await expect.poll(async () => (await state()).blackout.phase).toBe("running");
    await page.bringToFront();
    await approachConsole(page);
    await page.keyboard.press("F2");
    await run(page, "monitor origin", "origin");
    await run(page, "monitor origin", "origin");
    await expect(controls).toContainText("1/5 objectives");
    if (scored) {
      await expect(controls).toContainText("24 coins so far");
      await expect(controls).toContainText("No action yet");
    }
    await controls.getByRole("button", { name: "End round" }).click();
    const report = page.getByRole("region", { name: "Operation Blackout results" });
    await expect(report).toContainText("Recovery incomplete");
    await expect(report).toContainText("1/5 objectives");
    await expect(report).toContainText(scored ? "+24 coins each" : "No coins awarded");
    const final = await state();
    expect(final.players.find(p => p.id === id)?.eventCoins).toBe(player.eventCoins + (scored ? 24 : 0));
    expect(final.players.find(p => p.id === observer)?.eventCoins).toBe(before.players.find(p => p.id === observer)!.eventCoins);
    expect(final.eventScoring.used.blackout).toBe(before.eventScoring.used.blackout);
    if (scored) {
      expect(final.blackout.results.map(r => r.name)).toEqual(["Taylor"]);
      const record = final.eventStandings.find(p => p.id === player.eventStandingId)?.games["blackout-defense"];
      expect(record).toMatchObject({ prizeCoins: 24, wins: 0, rounds: 1 });
      await expect(controls).toContainText("+24 coins each");
      await expect(practice).toBeDisabled();
      await controls.getByLabel("Blackout mode").selectOption("race");
      await expect(practice).toBeEnabled();
    }
    runId = "";
  } finally {
    if (runId) await action({ action: "cancel-blackout", runId });
    await page.request.post("/api/leave");
    await spectator.request.post("/api/leave");
    await spectator.close();
    await host.request.post("/api/admin/logout");
    await host.close();
  }
});

test("Team defense keeps TannerCyber read-only and shares player actions, live shell evidence and a verified report",async ({page,browser,request},info)=>{
  test.setTimeout(90000);
  const scored = process.env.BLACKOUT_DEFENSE_SCORED === "verified";
  const peer=await browser.newPage();
  const state=(p:Page)=>p.evaluate(async()=>(await import("/src/game/net.ts")).net.latest!);
  const action=async(data:object)=>{
    const response=await request.post("/api/admin/action",{data});
    expect(response.ok()).toBe(true);
  };
  const button=(name:string,p=page)=>p.getByRole("button",{name,exact:true});
  let runId="";
  try {
    expect((await request.post("/api/admin/login",{data:{password:"DotHQ-Event-2026!"}})).ok()).toBe(true);
    const first=await join(page,"Ellis");
    const second=await join(peer,"Rory");
    for (const playerId of [first,second]) await action({action:"move",playerId,from:1,to:BASEMENT_FLOOR});
    const before = await state(page);
    await action({action:"trigger-blackout",scenario:"release",scored});
    await expect.poll(async()=>(await state(page)).blackout.phase).toBe("briefing");
    runId=(await state(page)).blackout.runId;
    await action({action:"start-blackout",runId});
    await expect.poll(async()=>(await state(page)).blackout.phase).toBe("running");
    expect((await state(page)).players.some(p=>p.id===second)).toBe(true);
    await page.bringToFront();
    await approachConsole(page);
    await expect(page.locator(".ta-chat, .dot-terminal")).toHaveCount(0);
    await button("Tile").click();
    const ask=async (text:string, expected:string)=>{
      const field=page.getByLabel("Ask TannerCyber");
      await field.fill(text);
      await field.press("Enter");
      await expect(page.locator(".ta-line").last()).toContainText(expected,{timeout:16000});
    };
    await expect(page.locator(".ta-chat button")).toHaveCount(1);
    await ask("What should I do next?","systemctl status zeus");
    const shell=page.getByLabel("DOT/OS command");
    await shell.fill("systemctl status ze");
    await shell.press("Tab");
    await expect(shell).toHaveValue("systemctl status zeus ");
    await shell.press("Enter");
    await expect(page.locator(".dot-output").last()).toContainText("Status: ONLINE");
    await ask("Zeus is online","probe mobile");
    await run(page,"probe mobile","202");
    await ask("HTTP 202","queue pause");
    expect((await state(page)).operator?.cluster?.paused).toBe(false);
    await page.screenshot({path:info.outputPath("tanner-response.png")});
    await run(page,"queue pause","Intake paused");
    await expect.poll(async()=>(await state(page)).operator?.cluster?.paused).toBe(true);
    await ask("Intake paused","monitor origin");
    await peer.bringToFront();
    await approachConsole(peer);
    await button("Tile",peer).click();
    await expect.poll(async()=>(await state(peer)).operator?.cluster?.paused).toBe(true);
    await expect(peer.locator(".ta-history")).not.toContainText("Zeus is online");
    await run(peer,"monitor origin","origin");
    await expect.poll(async()=>(await state(page)).operator?.cluster?.source).toBe("origin");
    await page.bringToFront();
    await ask("Origin is live","grep WARN");
    await run(page,"ls -la /var/log","booking-api.log");
    await run(page,"grep -i warn /var/log/audit.log","no approval");
    const source=(await page.locator(".dot-output").last().innerText()).match(/publisher-\d+/)![0];
    await ask(source,"contain "+source);
    expect((await state(page)).operator?.cluster?.incident?.containedAt).toBeUndefined();
    await run(page,"systemctl status booking-api","DEGRADED");
    await expect(page.locator(".xterm-rows")).toContainText("DEGRADED");
    await page.screenshot({path:info.outputPath("defense-terminal.png")});
    await run(page,"tail -n 35 -f /log/bookings","approval");
    await expect(button("Ctrl+C")).toBeVisible();
    await button("02  logs").click();
    await run(page,"pwd","/var/log");
    await page.getByLabel("DOT/OS command").fill("connect api-01");
    await page.getByLabel("DOT/OS command").press("Enter");
    await run(page,"hostname","api-01");
    await run(page,"contain "+source,"Freeze publisher");
    await button("01  shell").click();
    await expect(page.getByRole("log",{name:"DOT/OS output"})).toContainText("Contained "+source);
    await page.getByLabel("DOT/OS command").press("Control+c");
    await expect(button("Ctrl+C")).toHaveCount(0);
    await run(page,"hostname","dot-9");
    await run(page,"deploy 4.7","Rollout complete");
    await run(page,"queue replay","Replayed");
    await run(page,"queue resume","Intake open");
    await button("Verify live").click();
    for (const tab of [page,peer]) {
      const report=tab.getByRole("region",{name:"Operation Blackout results"});
      await expect(report).toContainText("Recovery verified");
      await expect(report).toContainText("Ellis");
      await expect(report).toContainText("Rory");
      await expect(report).not.toContainText("Tanner");
      const final=await state(tab);
      expect(final.building.mode).toBe("normal");
      expect(final.blackout.report?.metrics).toHaveLength(6);
      await expect(report).toContainText("5/5 objectives");
      await expect(report).toContainText(scored ? "+120 coins each" : "No coins awarded");
      expect(final.blackout.results[0].coins).toBe(scored ? 120 : 0);
      for (const id of [first, second]) {
        const initial = before.players.find(p => p.id === id)!;
        expect(final.players.find(p => p.id === id)?.eventCoins).toBe(initial.eventCoins + (scored ? 120 : 0));
        if (scored) expect(final.eventStandings.find(p => p.id === initial.eventStandingId)?.games["blackout-defense"])
          .toMatchObject({ prizeCoins: 120, rounds: 1, wins: 1 });
      }
      expect(final.eventScoring.used.blackout).toBe(before.eventScoring.used.blackout);
    }
    runId="";
    await page.screenshot({path:info.outputPath("incident-report.png")});
    await button("Replay").click();
    await expect(button("Pause")).toBeVisible();
  } finally {
    if(runId) await request.post("/api/admin/action",{data:{action:"cancel-blackout",runId}});
    await page.request.post("/api/leave");
    await peer.request.post("/api/leave");
    await request.post("/api/admin/logout");
    await peer.close();
  }
});

async function startSideGames(page: Page, desk: Page) {
  const deskId = await join(desk, "Fin");
  await approachComputer(desk);
  const stationId = await join(page, "Kit");
  await walk(page, "d", 4.43);
  const play = page.getByRole("button", { name: /Play Water Cooler Cup Catch/ });
  await page.keyboard.down("w");
  try { await expect(play).toBeVisible(); } finally { await page.keyboard.up("w"); }
  await play.click();
  await expect(page.getByRole("region", { name: "Water Cooler Cup Catch" })).toBeVisible();
  const apps = desk.getByRole("navigation", { name: "Desktop apps" });
  const arcade = apps.getByRole("button", { name: "Dot Arcade" });
  await desk.getByRole("button", { name: "This Dot OS apps" }).click();
  await desk.getByRole("navigation", { name: "App launcher" }).getByRole("button", { name: /^Dot Arcade/ }).click();
  await desk.getByRole("button", { name: "Start game", exact: true }).click();
  await expect(desk.getByRole("button", { name: "Pause game", exact: true })).toBeVisible();
  return { apps, arcade, play, ids: [deskId, stationId].sort() };
}

test("Start game moves active station and desktop players into the same mandatory group round", async ({ page, browser }, info) => {
  const desk = await browser.newPage();
  const host = await browser.newPage();
  const button = (name: string) => host.getByRole("button", { name, exact: true });
  const snapshot = (tab: Page) => tab.evaluate(async () => {
    const s = (await import("/src/store.ts")).useGame.getState();
    const me = s.view?.players.find(p => p.id === s.selfId);
    return [s.worldPanel, !!s.stationRound, !!s.basketballRound, me?.floor, !!me?.seatId,
      s.view?.shootout?.players.map(p => p.id).sort(), s.scoreboard];
  });
  try {
    await host.goto("/admin");
    await host.getByLabel("Admin password").fill("DotHQ-Event-2026!");
    await button("Sign in").click();
    await host.getByRole("link", { name: "Group games", exact: true }).click();
    await host.getByLabel("Start hosted games as practice").check();
    const { ids } = await startSideGames(page, desk);
    await button("Prepare Basketball Shootout").click();
    for (const tab of [page, desk])
      await expect(tab.getByText("Waiting for the host to start the game.")).toBeVisible();
    await button("Start game").click();
    for (const tab of [page, desk]) {
      await expect.poll(() => snapshot(tab)).toEqual(["basketball-shootout", false, true, 3, false, ids, null]);
      await expect(tab.locator(".basketball-exit, .branch-desktop")).toHaveCount(0);
      await tab.keyboard.press("Escape");
      await tab.evaluate(async () => {
        const { useGame } = await import("/src/store.ts");
        useGame.getState().setWorldPanel("cup-catch");
        // Older clients may still send their old exit command.
        const net = (window as any).__officeNet;
        net.shootout({ action: "leave", shootoutId: net.latest.shootout.id });
      });
    }
    await page.screenshot({ path: info.outputPath("forced-shootout.png") });
    await button("End shootout").click();
    for (const tab of [page, desk]) {
      await expect.poll(() => snapshot(tab)).toEqual([null, false, false, 1, false, undefined, "shootout"]);
      const standings = await tab.evaluate(() => (window as any).__officeNet.latest.shootoutResults.standings);
      expect(standings).toHaveLength(2);
      expect(standings.every((p: { withdrew: boolean }) => !p.withdrew)).toBe(true);
    }
  } finally {
    const state = await (await host.request.get("/api/admin/state")).json();
    if (state.hostedLobby) await host.request.post("/api/admin/action", { data: { action: "cancel-game", lobbyId: state.hostedLobby.id } });
    if (state.shootout) await host.request.post("/api/admin/action", { data: { action: "end-shootout", shootoutId: state.shootout.id } });
    await page.request.post("/api/leave");
    await desk.request.post("/api/leave");
    await host.request.post("/api/admin/logout");
    await desk.close();
    await host.close();
  }
});

test("Blackout ends concurrent station and desktop games and keeps them off until power returns", async ({ page, browser, request }, info) => {
  test.setTimeout(90_000);
  const desk = await browser.newPage();
  const action = async (data: object) => {
    const r = await request.post("/api/admin/action", { data });
    expect(r.ok()).toBe(true);
    return (await r.json()).stats;
  };
  let runId = "";
  try {
    expect((await request.post("/api/admin/login", { data: { password: "DotHQ-Event-2026!" } })).ok()).toBe(true);
    const { apps, arcade, play } = await startSideGames(page, desk);
    const cut = await action({ action: "trigger-blackout", scenario: "release", scored: false });
    runId = cut.blackout.runId;
    const station = () => page.evaluate(async () => {
      const s = (await import("/src/store.ts")).useGame.getState();
      return [s.view?.blackout.phase, s.worldPanel, s.stationRound, s.scoreboard];
    });
    await expect.poll(station).toEqual(["briefing", null, null, null]);
    await expect(desk.locator(".branch-desktop")).toHaveCount(0);
    await expect(play).toHaveCount(0);
    await page.screenshot({ path: info.outputPath("cup-interrupted.png") });
    await desk.getByRole("button", { name: /Use computer/ }).click();
    await expect(arcade).toBeDisabled();
    await expect(apps.getByRole("button", { name: "Camel Crossing" })).toBeDisabled();
    await expect(desk.locator(".dotnet-cache")).toBeVisible();
    await expect(desk.getByLabel("Snake arcade")).toHaveCount(0);
    await action({ action: "start-blackout", runId });
    await expect.poll(station).toEqual(["running", null, null, null]);
    await page.evaluate(async () => {
      const s = (await import("/src/store.ts")).useGame.getState();
      s.setWorldPanel("cup-catch");
      s.setWorldPanel("basketball");
      s.setWorldPanel("copier");
    });
    expect(await station()).toEqual(["running", null, null, null]);
    await expect(play).toHaveCount(0);
    await expect(arcade).toBeDisabled();
    await action({ action: "end-blackout", runId });
    runId = "";
    await expect(arcade).toBeEnabled();
    await expect(desk.getByLabel("Snake arcade")).toHaveCount(0);
    await play.click();
    await expect(page.getByRole("region", { name: "Water Cooler Cup Catch" })).toBeVisible();
  } finally {
    if (runId) await request.post("/api/admin/action", { data: { action: "cancel-blackout", runId } });
    await request.post("/api/admin/logout");
    await page.request.post("/api/leave");
    await desk.request.post("/api/leave");
    await desk.close();
  }
});

test("Trigger blackout takes priority over waiting rooms and scored hosted games without publishing results", async ({ page, browser }) => {
  const host = await browser.newPage();
  const state = async () => (await host.request.get("/api/admin/state")).json();
  const action = async (data: object) => {
    const r = await host.request.post("/api/admin/action", { data });
    expect(r.ok()).toBe(true);
    return (await r.json()).stats;
  };
  const panel = () => page.evaluate(async () => {
    const s = (await import("/src/store.ts")).useGame.getState();
    const me = s.view?.players.find(p => p.id === s.selfId);
    return [s.view?.blackout.phase, me?.floor, s.worldPanel, !!s.basketballRound, s.scoreboard, !!s.view?.hostedLobby];
  });
  try {
    expect((await host.request.post("/api/admin/login", { data: { password: "DotHQ-Event-2026!" } })).ok()).toBe(true);
    await join(page, "Kai");
    const before = await state();
    const prepare = { action: "prepare-game", game: "basketball-shootout", scored: true };
    const waiting = await action(prepare);
    await expect.poll(async () => (await panel()).at(-1)).toBe(true);
    const cut = await action({ action: "trigger-blackout", scored: false });
    await expect.poll(panel).toEqual(["briefing", 1, null, false, null, false]);
    expect((await host.request.post("/api/admin/action", { data: { action: "start-game", lobbyId: waiting.hostedLobby.id } })).status()).toBe(409);
    await action({ action: "cancel-blackout", runId: cut.blackout.runId });

    const lobby = await action(prepare);
    await action({ action: "start-game", lobbyId: lobby.hostedLobby.id });
    await expect.poll(panel).toEqual(["idle", 3, "basketball-shootout", true, null, false]);
    await host.goto("/admin#blackout");
    const controls = host.getByRole("region", { name: "Operation Blackout" });
    await controls.getByLabel("Blackout mode").selectOption("release");
    await controls.getByRole("button", { name: "Trigger blackout" }).click();
    await expect.poll(panel).toEqual(["briefing", 1, null, false, null, false]);
    const after = await state();
    expect(after.shootout).toBeNull();
    expect(after.shootoutResults).toEqual(before.shootoutResults);
    expect(after.eventScoring).toEqual(before.eventScoring);
    expect(after.eventStandings).toEqual(before.eventStandings);
    expect((await host.request.post("/api/admin/action", { data: prepare })).status()).toBe(409);
    await action({ action: "start-blackout", runId: after.blackout.runId });
    await expect.poll(panel).toEqual(["running", 1, null, false, null, false]);
    expect((await host.request.post("/api/admin/action", { data: prepare })).status()).toBe(409);
    await action({ action: "cancel-blackout", runId: after.blackout.runId });
    const reopened = await action(prepare);
    await action({ action: "cancel-game", lobbyId: reopened.hostedLobby.id });
  } finally {
    const s = await state();
    if (s.hostedLobby) await action({ action: "cancel-game", lobbyId: s.hostedLobby.id });
    if (s.shootout) await action({ action: "end-shootout", shootoutId: s.shootout.id });
    if (["briefing", "running"].includes(s.blackout.phase)) await action({ action: "cancel-blackout", runId: s.blackout.runId });
    await page.request.post("/api/leave");
    await host.request.post("/api/admin/logout");
    await host.close();
  }
});

test("Blackout releases card seats and dancers and rejects late game inputs", async ({ page, browser, request }) => {
  const dancer = await browser.newPage();
  const action = async (data: object) => {
    const r = await request.post("/api/admin/action", { data });
    expect(r.ok()).toBe(true);
    return (await r.json()).stats;
  };
  let runId = "";
  try {
    expect((await request.post("/api/admin/login", { data: { password: "DotHQ-Event-2026!" } })).ok()).toBe(true);
    const playerId = await join(page, "Sam");
    await action({ action: "move", playerId, from: 1, to: 3 });
    await expect(page.getByRole("button", { name: /Use the elevator/ })).toBeVisible();
    await walk(page, "a", 5);
    await walk(page, "w", 0);
    await walk(page, "a", 0.3);
    const sit = page.getByRole("button", { name: /Sit at the card table/ });
    await page.keyboard.down("w");
    try { await expect(sit).toBeVisible(); } finally { await page.keyboard.up("w"); }
    await sit.click();
    await expect(page.getByText("Shared office table")).toBeVisible();
    await page.evaluate(async () => (await import("/src/game/net.ts")).net.cards({ game: "dot-clash", action: "solo" }));
    await expect(page.getByText(/Private game/)).toBeVisible();
    const otherId = await join(dancer, "Ren");
    await action({ action: "move", playerId: otherId, from: 1, to: DISCO_FLOOR });
    const invite = dancer.getByRole("button", { name: "Start dance-off" });
    await invite.click();
    await expect(dancer.getByRole("button", { name: "Leave round" })).toBeVisible();
    const cut = await action({ action: "trigger-blackout", scenario: "release", scored: false });
    runId = cut.blackout.runId;
    const table = () => page.evaluate(async () => {
      const s = (await import("/src/store.ts")).useGame.getState();
      return [s.view?.blackout.phase, s.worldPanel, s.cards?.mode, s.cards?.clash.players.length,
        s.view?.players.find(p => p.id === s.selfId)?.seatId];
    });
    await expect.poll(table).toEqual(["briefing", null, "office", 0, ""]);
    await expect(sit).toHaveCount(0);
    const dance = () => dancer.evaluate(async () => (await import("/src/game/net.ts")).net.latest?.danceOff);
    await expect.poll(dance).toMatchObject({ phase: "idle", participants: [] });
    await expect(invite).toHaveCount(0);
    // Send queued inputs directly. The rejected interaction follows them on the same socket.
    const rejected = (tab: Page) => tab.evaluate(async () => {
      const { net } = await import("/src/game/net.ts");
      const { bus } = await import("/src/game/bus.ts");
      return new Promise(resolve => {
        const off = bus.on("interact:rejected", reply => { off(); resolve(reply.reason); });
        net.cards({ game: "dot-clash", action: "solo" });
        net.danceOff({ action: "start" });
        net.interact("card-table");
      });
    });
    expect(await rejected(page)).toBe("unavailable");
    expect(await rejected(dancer)).toBe("unavailable");
    await action({ action: "start-blackout", runId });
    await expect.poll(table).toEqual(["running", null, "office", 0, ""]);
    expect(await dance()).toMatchObject({ phase: "idle", participants: [] });
    await action({ action: "cancel-blackout", runId });
    runId = "";
    await expect(invite).toBeVisible();
    await sit.click();
    await expect(page.getByText("Shared office table")).toBeVisible();
  } finally {
    if (runId) await request.post("/api/admin/action", { data: { action: "cancel-blackout", runId } });
    await request.post("/api/admin/logout");
    await page.request.post("/api/leave");
    await dancer.request.post("/api/leave");
    await dancer.close();
  }
});
