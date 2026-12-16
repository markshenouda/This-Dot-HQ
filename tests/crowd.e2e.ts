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

async function joinDriver(page: Page) {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Access code" }).fill("dot18");
  await page.getByRole("button", { name: "Enter office", exact: true }).click();
  await page.getByRole("textbox", { name: "Your first name" }).fill("Driver");
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toHaveText("Driver");
}

test("20 coworkers can walk, race, shoot, putt, ship and vote together through delayed replies", async ({ page, request, browser }) => {
  test.setTimeout(105_000);
  const peers: Page[] = [];
  const errors: string[] = [];
  const packets: { type: string; bytes: number; sections: string[] }[] = [];
  const sent: string[] = [];
  const controls: { throttle: number; steer: number; inputAt: number }[] = [];
  let connections = 0;
  let hold = false;
  const delayed: Array<() => void> = [];
  function release() {
    hold = false;
    for (const deliver of delayed.splice(0)) deliver();
  }
  await page.routeWebSocket("**/api/play?*", client => {
    connections++;
    const server = client.connectToServer();
    client.onMessage(data => {
      const { type, payload } = JSON.parse(String(data));
      sent.push(type);
      if (type === "rc-race") controls.push(payload);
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
    const prepared = await host({ action: "prepare-game", game, scored: false });
    const lobby = prepared.hostedLobby!;
    expect(prepared[key]).toMatchObject({ id: lobby.id, phase: "prepared" });
    cleanup = { action: "cancel-game", lobbyId: lobby.id };
    await expect(page.getByText("Waiting for the host to start the game.")).toBeVisible();
    await all(p => p.waitForFunction(({ key, id }) => {
      const match = (window as any).__officeNet.latest[key];
      return match?.id === id && !match.startsAt && !match.endsAt && (match.players ?? match.racers).length === 20;
    }, { key, id: lobby.id }));
    const match = (await host({ action: "start-game", lobbyId: lobby.id }))[key]!;
    expect(match).toMatchObject({ id: lobby.id, phase: "countdown" });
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
    await joinDriver(page);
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
      await page.waitForFunction(() => {
        const net = (window as any).__officeNet;
        const cars = net.latest.rcRace.racers;
        return cars.every((c: any) => c.driveAck) && cars.find((c: any) => c.id === net.selfId).speed > 3.5;
      });
    } finally {
      await page.keyboard.up("w");
    }
    await expect.poll(() => controls.at(-1)?.throttle).toBe(0);
    const frames = packets.filter(p => p.type === "office:delta");
    const bytes = frames.reduce((sum, frame) => sum + frame.bytes, 0);
    console.log("RC", controls.length, "inputs,", frames.length, "deltas in", Date.now() - started, "ms,", bytes, "bytes");
    expect(connections).toBe(1);
    expect(controls[0]).toMatchObject({ throttle: 1, steer: 0 });
    expect(controls.at(-1)).toMatchObject({ throttle: 0, steer: 0 });
    for (let i = 1; i < controls.length - 1; i++) {
      expect(controls[i].inputAt - controls[i - 1].inputAt).toBeGreaterThanOrEqual(300);
    }
    expect(frames.length).toBeGreaterThan(5);
    expect(frames.length).toBeLessThanOrEqual(Math.ceil((Date.now() - started) / 100) + 2);
    expect(bytes / frames.length).toBeLessThan(2500);
    const released = controls.at(-1)!.inputAt;
    await peers[0].waitForFunction(({ id, released }) => {
      const car = (window as any).__officeNet.latest.rcRace.racers.find((c: any) => c.id === id);
      return car.driveAck?.inputAt === released && car.speed === 0;
    }, { id: driver.id, released });
    expect(controls.at(-1)!.inputAt).toBe(released);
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
    const seats = (await stats()).cardEvent!.seats;
    expect(seats).toHaveLength(20);
    await expect(page.getByText("Waiting for the host to start the game.")).toBeVisible();
    const table = (await host({ action: "start-game", lobbyId: lobby.id })).cardEvent!;
    expect(table.seats).toEqual(seats);
    cleanup = { action: "end-card-event", eventId: table.id };
    await expect(page.getByRole("timer").filter({ hasText: "Dealing in" })).toBeVisible();
    await page.keyboard.press("Escape");
    expect(await page.evaluate(() => {
      const read = (window as any).readCards;
      read().setWorldPanel("cup-catch");
      return read().worldPanel;
    })).toBe("card-long-table");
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

test("group RC coasts to a stop without fresh controls and resumes the same car after a dropped socket", async ({ page, browser, request }) => {
  const peer = await browser.newPage();
  let connections = 0;
  let disconnect: () => Promise<void>;
  let dropControls = false;
  let holdReplies = false;
  const replies: Array<() => void> = [];
  await page.routeWebSocket("**/api/play?*", client => {
    connections++;
    const server = client.connectToServer();
    client.onMessage(data => {
      if (dropControls && JSON.parse(String(data)).type === "rc-race") return;
      server.send(data);
    });
    server.onMessage(data => {
      if (holdReplies) replies.push(() => client.send(data));
      else client.send(data);
    });
    disconnect = async () => {
      await server.close({ code: 4000 });
      await client.close({ code: 4000 });
    };
  });
  const host = async (data: AdminAction): Promise<EventStats> => {
    const response = await request.post("/api/admin/action", { data });
    expect(response.ok()).toBe(true);
    return (await response.json()).stats;
  };
  let cleanup: AdminAction | undefined;
  try {
    expect((await request.post("/api/admin/login", { data: { password: "DotHQ-Event-2026!" } })).ok()).toBe(true);
    await joinPeer(peer, 1);
    await joinDriver(page);
    const id = await page.evaluate(() => (window as any).__officeNet.selfId);
    const raceId = (await host({ action: "prepare-game", game: "rc-race", scored: false })).hostedLobby!.id;
    cleanup = { action: "cancel-game", lobbyId: raceId };
    await page.waitForFunction(() => (window as any).__officeNet.latest.rcRace?.phase === "prepared");
    await host({ action: "start-game", lobbyId: raceId });
    cleanup = { action: "end-race", raceId };
    await page.waitForFunction(() => (window as any).__officeNet.latest.rcRace?.phase === "racing");
    const car = () => peer.evaluate(id =>
      (window as any).__officeNet.latest.rcRace.racers.find((c: any) => c.id === id), id);
    const grid = await car();
    expect(grid).toMatchObject({ speed: 0, slip: 0, gate: 0, lap: 0 });
    await page.keyboard.down("w");
    await expect.poll(async () => (await car()).speed).toBeGreaterThan(3);
    // Steering and release must reach the peer before the driver receives any acknowledgement.
    holdReplies = true;
    await page.keyboard.down("a");
    await expect.poll(async () => (await car()).slip, { intervals: [30] }).toBeGreaterThan(0.1);
    await page.keyboard.up("a");
    await expect.poll(async () => (await car()).steering).toBeLessThan(0.05);
    expect(replies.length).toBeGreaterThan(0);
    dropControls = true;
    holdReplies = false;
    for (const deliver of replies.splice(0)) deliver();
    await expect.poll(async () => (await car()).speed).toBe(0);
    const stopped = await car();
    expect(stopped.slip).toBe(0);
    expect(stopped.x).toBeLessThan(grid.x);
    expect(stopped.gate).toBe(0);
    expect(connections).toBe(1);
    await disconnect!();
    dropControls = false;
    await page.waitForFunction(() => {
      const net = (window as any).__officeNet;
      return net.connected && net.sessionVersion > 1;
    });
    await expect.poll(async () => (await car()).speed).toBeGreaterThan(0);
    await page.keyboard.up("w");
    expect(await car()).toMatchObject({ id, number: grid.number, retired: false });
    expect(connections).toBe(2);
    const results = (await host(cleanup)).rcResults!;
    cleanup = undefined;
    expect(results).toMatchObject({ id: raceId, reason: "host-ended" });
    expect(results.standings).toHaveLength(2);
    await page.waitForFunction(id => (window as any).__officeNet.latest.rcResults?.id === id, raceId);
  } finally {
    await page.keyboard.up("a");
    await page.keyboard.up("w");
    if (cleanup) await request.post("/api/admin/action", { data: cleanup });
    for (const p of [page, peer]) await p.request.post("/api/leave");
    await peer.close();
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

test("Dot Bluff seats late arrivals before Start and keeps their tables through the countdown", async ({ page, browser, request }) => {
  const peers: Page[] = [];
  const host = async (data: AdminAction): Promise<EventStats> => {
    const response = await request.post("/api/admin/action", { data });
    expect(response.ok()).toBe(true);
    return (await response.json()).stats;
  };
  const state = async (): Promise<EventStats> => (await request.get("/api/admin/state")).json();
  const player = () => page.evaluate(async () => {
    const store = performance.getEntriesByType("resource").find(r => new URL(r.name).pathname === "/src/store.ts")!;
    const s = (await import(store.name)).useGame.getState();
    const event = s.view?.cardEvent;
    return { panel: s.worldPanel, phase: event?.phase, seats: event?.seats, mode: s.cards?.mode,
      deadline: s.cards?.bluff.deadline, privateCardId: s.cards?.bluff.privateCardId };
  });
  expect((await request.post("/api/admin/login", { data: { password: "DotHQ-Event-2026!" } })).ok()).toBe(true);
  try {
    await page.goto("/");
    await page.getByRole("textbox", { name: "Access code" }).fill("dot18");
    await page.getByRole("button", { name: "Enter office", exact: true }).click();
    await page.getByRole("textbox", { name: "Your first name" }).fill("Dealer");
    await page.getByRole("button", { name: "Enter the office" }).click();
    await expect(page.locator(".scene-name.is-local")).toHaveText("Dealer");
    const prepared = await host({ action: "prepare-game", game: "dot-bluff", scored: false });
    const lobbyId = prepared.hostedLobby!.id;
    expect(prepared.cardEvent).toMatchObject({ phase: "prepared", startsAt: 0, endsAt: 0 });
    await expect.poll(player).toMatchObject({ panel: "card-event", phase: "prepared", mode: "event", deadline: 0, privateCardId: null });
    const start = { action: "start-game", lobbyId } as const;
    expect((await request.post("/api/admin/action", { data: start })).status()).toBe(409);
    for (let i = 0; i < 3; i++) {
      const peer = await browser.newPage();
      peers.push(peer);
      await joinPeer(peer, i);
    }
    await expect.poll(async () => (await player()).seats).toHaveLength(4);
    await peers[0].evaluate(() => (window as any).__officeNet.leave());
    await expect.poll(async () => (await player()).seats).toHaveLength(3);
    const before = (await state()).cardEvent!;
    expect(before).toMatchObject({ id: lobbyId, phase: "prepared", startsAt: 0, endsAt: 0 });
    const started = await host(start);
    expect(started.cardEvent).toMatchObject({ id: lobbyId, phase: "countdown", seats: before.seats });
    expect(started.cardEvent!.startsAt).toBeGreaterThan(started.updatedAt);
    await expect.poll(player).toMatchObject({ panel: "card-event", phase: "countdown", seats: before.seats,
      deadline: 0, privateCardId: null });
    await expect(page.getByRole("timer")).toContainText("Dealing in");
    await host({ action: "end-card-event", eventId: lobbyId });
    await expect.poll(player).toMatchObject({ panel: null, mode: "office" });
  } finally {
    const current = await state();
    if (current.hostedLobby) await host({ action: "cancel-game", lobbyId: current.hostedLobby.id });
    else if (current.cardEvent) await host({ action: "end-card-event", eventId: current.cardEvent.id });
    for (const p of [page, ...peers]) await p.request.post("/api/leave");
    await Promise.all(peers.map(p => p.close()));
    await request.post("/api/admin/logout");
  }
});
