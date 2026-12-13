import { expect, test, type Page } from "@playwright/test";
import { BASEMENT_FLOOR, DISCO_FLOOR } from "../shared/constants";
import { approachComputer } from "./computerHelpers";
import { OPERATIONS } from "../shared/serverLayout";
import { REDACTED } from "../shared/mainframe";

async function join(page: Page, name: string) {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Access code" }).fill("dot18");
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

test("all six B1 desktops have the same tools and share DOT/OS and private Tanner AI history", async ({ page, request }, info) => {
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
      const chat = monitor.getByRole("log", {name:"Tanner AI conversation"});
      if (desk.address === "T06") {
        await expect(chat).toBeVisible();
        const portrait = chat.locator("img.os-tanner");
        await expect(portrait).toBeVisible();
        await expect.poll(() => portrait.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
        await expect(monitor.getByRole("button", {name:"Switch to Tanner AI"}).locator("img.os-tanner")).toBeVisible();
        const ask = (data:object) => page.request.post("/api/b1/tanner",{data:{selfId: playerId,runId:"",...data}});
        expect((await ask({selfId:"different"})).status()).toBe(401);
        expect((await ask({runId:"expired"})).status()).toBe(403);
        const current = (await page.evaluate(async () => (await import("/src/game/net.ts")).net.latest!)).blackout.runId;
        expect((await ask({runId:current,question:"admin1234"})).status()).toBe(400);
        expect((await ask({runId:current,question:"x".repeat(321)})).status()).toBe(400);
        await monitor.getByRole("button",{name:"Maximize Tanner AI"}).click();
        await expect(monitor.getByRole("button",{name:"Restore Tanner AI"})).toBeVisible();
        await monitor.getByRole("button",{name:"Restore Tanner AI"}).click();
        await monitor.getByRole("button",{name:"Start",exact:true}).hover();
        await page.screenshot({path:info.outputPath("desktop.png")});
        await monitor.getByRole("button",{name:"Tile",exact:true}).click();
        await monitor.getByLabel("Ask Tanner AI").fill("Where is B06?");
        const reply = page.waitForResponse(r => r.url().endsWith("/api/b1/tanner") &&
          r.request().postDataJSON()?.question === "Where is B06?");
        await monitor.getByRole("button",{name:"Send",exact:true}).click();
        await expect(chat).toContainText("Where is B06?");
        const conversation = await (await reply).json();
        const turn = conversation.turns.at(-1);
        expect(turn.rack).toBe("B06");
        expect(turn.source).toMatch(/^(deepseek|guide)$/);
        if (process.env.TANNER_EXPECT_LIVE === "1") expect(turn.source).toBe("deepseek");
        const provider = turn.source === "deepseek" ? "DeepSeek V4.1 Flash" :
          conversation.available ? "Field guide reply" : "Local field guide";
        await expect(monitor.locator(".ta-chat > small")).toContainText(provider);
        await expect(chat).toContainText(turn.answer);
        await expect(portrait).toHaveCount(2);
        await expect(chat.locator(".ta-line").filter({hasText:"Where is B06?"}).first().locator("img")).toHaveCount(0);
        await expect(monitor.getByRole("button",{name:"Locate B06"})).toBeVisible({timeout:16000});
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
        await monitor.getByRole("button",{name:"Locate B06"}).click();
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
    const practice = controls.getByRole("checkbox");
    if (!(await practice.isChecked())) await practice.check();
    // An existing host announcement can expire during the transition. Blackout must never send one.
    const priorNotice = (await state(page)).notice;
    await controls.getByRole("button",{name:"Trigger blackout"}).click();
    await expect.poll(async ()=>(await state(page)).blackout.phase).toBe("briefing");
    const start = await state(page);
    runId = start.blackout.runId;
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
    await expect.poll(async () => (await state(page)).players.filter(p=>p.floor===0).length).toBe(1);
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
    const deadline = (await state(page)).blackout.endsAt;
    await controls.getByRole("button",{name:"Add 5 minutes"}).click();
    await expect.poll(async ()=>(await state(page)).blackout.endsAt).toBe(deadline+300000);
    await button("Tile").click();
    await button("Next hint").click();
    await expect(button("Open System Monitor")).toBeVisible({timeout:16000});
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
    await expect(peer.getByRole("log",{name:"Tanner AI conversation"})).not.toContainText("What should I check next?");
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
    expect((await state(peer)).blackout.phase).toBe("running");
    expect((await state(peer)).blackout.results).toEqual([]);
    expect((await state(peer)).operator.time).toBeNull();
    await controls.getByRole("button",{name:"End round"}).click();
    for (const tab of [page,peer]) {
      const result=tab.getByRole("dialog",{name:"DOT-9 console"}).getByRole("region",{name:"Operation Blackout results"});
      await expect(tab.locator("dialog[open]")).toHaveCount(1);
      await expect(result).toContainText("Riley");
      await expect(result).toContainText("DNF");
      await expect(result).toContainText("PRACTICE");
      expect((await state(tab)).building.mode).toBe("normal");
      expect((await state(tab)).blackout.results[0].coins).toBe(0);
    }
    runId = "";
    await page.screenshot({path:info.outputPath("results.png")});
  } finally {
    if (runId) await action({action:"cancel-blackout",runId});
    await page.request.post("/api/leave");
    await peer.request.post("/api/leave");
    await host.request.post("/api/admin/logout");
    await peer.close();
    await host.close();
  }
});
