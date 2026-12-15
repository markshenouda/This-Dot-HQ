import { expect, test, type Page } from "@playwright/test";
import type { AdminAction, EventStats, HostedGameId } from "../shared/event";

// Exercise the real browser transport in separate cookie jars. Only the player
// at the keyboard needs a WebGL scene on the test machine.
async function joinPeer(peer: Page, index: number) {
  await peer.goto("/health");
  await peer.evaluate(async index => {
    const { net } = await import("/src/game/net.ts");
    const guest = await net.activate("dot18");
    await net.connect({ employeeId: guest.id, name: "Guest" + index, preset: "custom", appearance: guest.appearance });
  }, index);
}

test("20 coworkers can walk, race, shoot, putt, ship and vote together through delayed replies", async ({ page, request, browser }) => {
  test.setTimeout(105_000);
  const peers: Page[] = [];
  const errors: string[] = [];
  const packets: { type: string; bytes: number; sections: string[] }[] = [];
  const sent: string[] = [];
  let hold = false;
  const delayed: Array<() => void> = [];
  function release() {
    hold = false;
    for (const deliver of delayed.splice(0)) deliver();
  }
  await page.routeWebSocket("**/api/play?*", client => {
    const server = client.connectToServer();
    client.onMessage(data => {
      sent.push(JSON.parse(String(data)).type);
      server.send(data);
    });
    server.onMessage(data => {
      const { type, payload } = JSON.parse(String(data));
      packets.push({ type, bytes: Buffer.byteLength(data), sections: Object.keys(payload.world ?? {}) });
      if (hold) delayed.push(() => client.send(data));
      else client.send(data);
    });
  });
  const positions = () => page.evaluate(() => {
    const { players } = (window as any).__officeNet.latest;
    return players.filter((p: any) => p.connected).map((p: any) => [p.id, p.floor, p.x, p.y]).sort();
  });
  const readRound = (key: "basketballRound" | "golfRound") => page.evaluate(async key => {
    const store = performance.getEntriesByType("resource").find(r => new URL(r.name).pathname === "/src/store.ts")!;
    return (await import(store.name)).useGame.getState()[key];
  }, key);
  const stats = async (): Promise<EventStats> => (await request.get("/api/admin/state")).json();
  const host = async (data: AdminAction): Promise<EventStats> => {
    const response = await request.post("/api/admin/action", { data });
    expect(response.ok(), JSON.stringify(data)).toBe(true);
    return (await response.json()).stats;
  };
  const all = (fn: (p: Page, i: number) => Promise<unknown>) => Promise.all([page, ...peers].map(fn));
  let cleanup: AdminAction | undefined;
  async function start(game: HostedGameId, key: "rcRace" | "shootout" | "groupGolf" | "swagSprint") {
    const lobby = (await host({ action: "prepare-game", game, scored: false })).hostedLobby!;
    cleanup = { action: "cancel-game", lobbyId: lobby.id };
    await expect(page.getByText("Waiting for the host to start the game.")).toBeVisible();
    const match = (await host({ action: "start-game", lobbyId: lobby.id }))[key]!;
    const id = match.id;
    cleanup = key === "rcRace" ? { action: "end-race", raceId: id } :
      key === "shootout" ? { action: "end-shootout", shootoutId: id } :
      key === "groupGolf" ? { action: "end-golf", golfId: id } : { action: "end-swag", sprintId: id };
    await all(p => p.waitForFunction(({ key, id }) => {
      const net = (window as any).__officeNet;
      const match = net.latest[key];
      return match?.id === id && (match.players ?? match.racers).length === 20 && net.serverNow() >= match.startsAt;
    }, { key, id }, { timeout: 15_000 }));
    packets.length = sent.length = 0;
    return id;
  }
  async function finish(key: "rcResults" | "shootoutResults" | "golfResults" | "swagResults", id: string) {
    await host(cleanup!);
    cleanup = undefined;
    await all(p => p.waitForFunction(({ key, id }) => {
      const net = (window as any).__officeNet;
      const results = net.latest[key];
      return net.connected && results?.id === id && results.standings.length === 20 && !results.scored;
    }, { key, id }));
    await page.getByRole("button", { name: "Close leaderboard" }).click();
  }
  try {
    expect((await request.post("/api/admin/login", { data: { password: "DotHQ-Event-2026!" } })).ok()).toBe(true);
    expect((await stats()).online).toBe(0);
    page.on("pageerror", e => errors.push(e.message));
    await page.goto("/");
    await page.getByRole("textbox", { name: "Access code" }).fill("dot18");
    await page.getByRole("button", { name: "Enter office", exact: true }).click();
    await page.getByRole("textbox", { name: "Your first name" }).fill("Driver");
    await page.getByRole("button", { name: "Enter the office" }).click();
    await expect(page.locator(".scene-name.is-local")).toHaveText("Driver");
    await Promise.all(Array.from({ length: 19 }, async (_, i) => {
      const peer = await browser.newPage();
      peers.push(peer);
      peer.on("pageerror", e => errors.push(e.message));
      await joinPeer(peer, i);
    }));
    await page.bringToFront();
    expect((await stats()).online).toBe(20);
    await page.waitForFunction(() => (window as any).__officeNet.latest.players.filter((p: any) => p.connected).length === 20);
    const opening = await positions();
    expect(new Set(opening.map(([, floor, x, y]) => [floor, x, y].join())).size).toBe(20);
    const driver = await page.evaluate(() => {
      const net = (window as any).__officeNet;
      return net.latest.players.find((p: any) => p.id === net.selfId);
    });
    hold = true;
    await page.keyboard.down("d");
    try {
      await peers[0].waitForFunction(({ id, x }) =>
        (window as any).__officeNet.latest.players.some((p: any) => p.id === id && p.x > x + 1), driver);
    } finally {
      await page.keyboard.up("d");
      release();
    }
    await page.waitForFunction(({ id, x }) =>
      (window as any).__officeNet.latest.players.some((p: any) => p.id === id && p.x > x + 1 && !p.moving), driver);
    expect(packets.filter(p => p.type === "correction")).toHaveLength(0);

    await host({ action: "gather" });
    await expect.poll(positions).toEqual(opening);
    const race = await start("rc-race", "rcRace");
    const grid = await page.evaluate(() => (window as any).__officeNet.latest.rcRace.racers.map(
      (car: any) => [car.x, car.z].join()));
    expect(new Set(grid).size).toBe(20);
    const started = Date.now();
    await page.keyboard.down("w");
    try {
      await Promise.all(peers.map((p, i) => p.evaluate(async ({ race, i }) => {
        const net = (window as any).__officeNet;
        for (let tick = 0; tick < 40; tick++) {
          net.rcRace({ action: "drive", raceId: race, throttle: 1, steer: Math.sin(i + tick / 4),
            inputAt: performance.timeOrigin + performance.now() });
          await new Promise(resolve => setTimeout(resolve, 50));
        }
        net.rcRace({ action: "drive", raceId: race, throttle: 0, steer: 0, inputAt: performance.timeOrigin + performance.now() });
      }, { race, i })));
      await page.waitForFunction(() => (window as any).__officeNet.latest.rcRace.racers.every((c: any) => c.driveAck));
    } finally {
      await page.keyboard.up("w");
    }
    const frames = packets.filter(p => p.type === "office:delta");
    const bytes = frames.reduce((sum, frame) => sum + frame.bytes, 0);
    console.log("RC", frames.length, "deltas in", Date.now() - started, "ms,", Math.round(bytes / frames.length), "bytes/delta");
    expect(frames.length).toBeGreaterThan(5);
    expect(bytes / frames.length).toBeLessThan(2500);
    await finish("rcResults", race);

    const shootout = await start("basketball-shootout", "shootout");
    hold = true;
    await page.getByRole("button", { name: "Shoot", exact: true }).click();
    await page.keyboard.press("Space");
    const shot = await readRound("basketballRound");
    expect(shot).toMatchObject({ ready: false, inFlight: true, results: [] });
    expect(sent.filter(t => t === "basketball-shootout")).toHaveLength(1);
    await Promise.all(peers.map(p => p.evaluate(shootoutId =>
      (window as any).__officeNet.shootout({ action: "shoot", shootoutId, attempt: 0, yaw: 0, pitch: 0.18 }), shootout)));
    await peers[0].waitForFunction(() => (window as any).__officeNet.latest.shootout.players.every((p: any) => p.shot || p.results.length));
    console.log("Shootout", packets.filter(p => p.sections.includes("shootout")).length, "broadcasts,", sent.filter(t => t === "basketball-shootout").length, "local shots");
    expect(packets.filter(p => p.sections.includes("shootout")).length).toBeLessThan(6);
    release();
    await page.waitForFunction(() => (window as any).__officeNet.latest.shootout.players.every((p: any) => p.results.length === 1));
    await finish("shootoutResults", shootout);
    expect(await positions()).toEqual(opening);

    const golf = await start("desk-golf", "groupGolf");
    hold = true;
    await page.getByRole("button", { name: "Putt", exact: true }).click();
    const putt = await readRound("golfRound");
    expect(putt).toMatchObject({ rolling: true, busy: true, strokes: 0 });
    await Promise.all(peers.map(p => p.evaluate(golfId =>
      (window as any).__officeNet.groupGolf({ action: "putt", golfId, hole: 0, stroke: 0, angle: 0, power: 54 }), golf)));
    await peers[0].waitForFunction(() => (window as any).__officeNet.latest.groupGolf.players.every((p: any) => p.strokes === 1));
    console.log("Golf", packets.filter(p => p.sections.includes("groupGolf")).length, "broadcasts");
    expect(packets.filter(p => p.sections.includes("groupGolf")).length).toBeLessThan(6);
    release();
    await page.waitForFunction(() => (window as any).__officeNet.latest.groupGolf.players.every((p: any) => p.strokes === 1 && !p.shot));
    await finish("golfResults", golf);

    const sprint = await start("swag-sprint", "swagSprint");
    await all(p => p.evaluate(sprintId => {
      const net = (window as any).__officeNet;
      net.swagSprint({ action: "ship", sprintId, order: 0, packed: net.latest.swagSprint.orders[0].ids });
    }, sprint));
    await page.waitForFunction(() => (window as any).__officeNet.latest.swagSprint.players.every((p: any) => p.perfectOrders === 1));
    console.log("Swag", packets.filter(p => p.sections.includes("swagSprint")).length, "broadcasts");
    expect(packets.filter(p => p.sections.includes("swagSprint")).length).toBeLessThan(6);
    await finish("swagResults", sprint);

    // A private draw and 19 simultaneous votes share one table. Follow the
    // dealt card so the assertions work for any seating order or shuffle.
    await all(p => p.evaluate(async () => {
      const store = performance.getEntriesByType("resource").find(r => new URL(r.name).pathname === "/src/store.ts");
      (window as any).readCards = (await import(store?.name ?? "/src/store.ts")).useGame.getState;
    }));
    const lobby = (await host({ action: "prepare-game", game: "dot-bluff", format: "long-table", scored: false })).hostedLobby!;
    cleanup = { action: "cancel-game", lobbyId: lobby.id };
    const table = (await host({ action: "start-game", lobbyId: lobby.id })).cardEvent!;
    cleanup = { action: "end-card-event", eventId: table.id };
    await expect(page.getByRole("timer").filter({ hasText: "Taking seats" })).toBeVisible();
    await page.keyboard.press("Escape");
    expect(await page.evaluate(() => {
      const read = (window as any).readCards;
      read().setWorldPanel("cup-catch");
      return read().worldPanel;
    })).toBeNull();
    const phase = (state: string) => all(p => p.waitForFunction(state => {
      const { cards } = (window as any).readCards();
      return cards?.mode === "long-table" && cards.bluff.phase === state;
    }, state, { timeout: 22_000 }));
    await phase("claiming");
    await expect(page.getByRole("button", { name: "Leave event" })).toHaveCount(0);
    const draws = await all(p => p.evaluate(() => {
      const { privateCardId, speakerId, roundKey } = (window as any).readCards().cards.bluff;
      const net = (window as any).__officeNet;
      if (privateCardId) net.cards({ game: "dot-bluff", action: "claim", roundKey, cardId: privateCardId });
      return privateCardId ? (speakerId === net.selfId ? "speaker" : "leak") : null;
    }));
    expect(draws.filter(Boolean)).toEqual(["speaker"]);
    await phase("voting");
    packets.length = 0;
    await all(p => p.evaluate(() => {
      const { speakerId, roundKey } = (window as any).readCards().cards.bluff;
      const net = (window as any).__officeNet;
      if (speakerId !== net.selfId) net.cards({ game: "dot-bluff", action: "vote", roundKey, believe: true });
    }));
    await phase("reveal");
    const votes = packets.filter(p => p.type === "cards:state").length;
    console.log("Long Table", votes, "private updates for 19 votes");
    expect(votes).toBeLessThan(6);
    const result = (await host(cleanup)).cardEventResults!;
    cleanup = undefined;
    expect(result.tables[0].standings.filter(p => p.score === 1)).toHaveLength(19);
    await page.getByRole("button", { name: "Close leaderboard" }).click();
    expect((await stats()).online).toBe(20);
    await expect.poll(positions).toEqual(opening);
    expect(errors).toEqual([]);
  } finally {
    release();
    if (cleanup) await request.post("/api/admin/action", { data: cleanup });
    await all(p => p.evaluate(() => (window as any).__officeNet?.leave()).catch(() => {}));
    await Promise.all(peers.map(p => p.close()));
    await request.post("/api/admin/logout");
  }
});

test("an open socket that stops answering recovers the same player and position", async ({ page }) => {
  let connections = 0;
  let releaseSnapshot: (() => void) | undefined;
  await page.routeWebSocket("**/api/play?*", client => {
    const route = ++connections;
    const server = client.connectToServer();
    server.onMessage(data => {
      const { type } = JSON.parse(String(data));
      if (route === 1 && type === "pong") return;
      if (route === 2 && type === "snapshot" && !releaseSnapshot) {
        releaseSnapshot = () => client.send(data);
        return;
      }
      client.send(data);
    });
  });
  await page.clock.install();
  try {
    await joinPeer(page, 1);
    const self = () => page.evaluate(() => {
      const net = (window as any).__officeNet;
      const player = net.latest.players.find((p: any) => p.id === net.selfId);
      return { id: player.id, x: player.x, y: player.y, floor: player.floor, connected: net.connected };
    });
    const before = await self();
    await page.clock.runFor(13_100);
    await expect.poll(() => Boolean(releaseSnapshot)).toBe(true);
    // A second visibility notification while the baseline is in transit
    // must not open a competing connection or send stale movement.
    expect(await page.evaluate(() => {
      const net = (window as any).__officeNet;
      window.dispatchEvent(new PageTransitionEvent("pageshow"));
      return [net.connected, net.sendMove({ floor: 1, x: 0, y: 0, dir: "up", moving: true })];
    })).toEqual([false, false]);
    releaseSnapshot!();
    await expect.poll(self).toEqual(before);
    expect(connections).toBe(2);
  } finally {
    await page.evaluate(() => (window as any).__officeNet?.leave());
  }
});

test("24 people on one network can validate their guest code at the same time", async ({ baseURL }) => {
  const guests = await Promise.all(Array.from({ length: 24 }, async () => {
    const response = await fetch(new URL("/api/activate", baseURL), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ activationCode: "dot18" }),
    });
    expect(response.status).toBe(200);
    return (await response.json()).employee.id;
  }));
  expect(new Set(guests).size).toBe(24);
});
