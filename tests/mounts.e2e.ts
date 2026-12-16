import { expect, test, type WebSocketRoute } from "@playwright/test";
import { EventEngine } from "../server/src/EventEngine";
import { DISCO_FLOOR } from "../shared/constants";

// Run the real engine on the test side of the socket so we can step through
// the beat times without spending the office's scored rounds.
test("Floor 9 has no loaners and only a scored hosted Dance-off awards a reindeer", async ({ page }, info) => {
  let socket: WebSocketRoute;
  let self = "";
  const peerToasts: unknown[] = [];
  const send = (type: string, payload: unknown) => socket.send(JSON.stringify({ type, payload }));
  const office = new EventEngine(2, {
    cardsChanged() {},
    send(id, type, payload) {
      if (id === self) send(type, payload);
      else if (type === "toast") peerToasts.push(payload);
    },
    broadcast: send,
  });
  const publish = () => send("snapshot", office.snapshotFor(self));
  const view = () => page.evaluate(async () => (await import("/src/game/net.ts")).net.latest!);
  await page.route("**/api/join", async route => {
    const options = route.request().postDataJSON();
    self = office.join(null, options).id;
    office.bindProfile(self, options.employeeId);
    await route.fulfill({ json: { selfId: self } });
  });
  await page.routeWebSocket("**/api/play?*", client => {
    socket = client;
    client.onMessage(data => {
      const { type, payload } = JSON.parse(String(data));
      office.handle(self, type, payload);
      if (type !== "ping" && type !== "activity") publish();
    });
    office.connect(self);
  });

  await page.clock.install();
  await page.goto("/");
  await page.getByRole("textbox", { name: "Access code" }).fill("dot10");
  await page.getByRole("button", { name: "Enter office", exact: true }).click();
  await page.getByRole("textbox", { name: "Your first name" }).fill("Noel");
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toHaveText("Noel");
  const peer = office.join(null, { name: "Jo", preset: "manager" }).id;
  office.bindProfile(peer, "jo");
  office.connect(peer);
  office.movePlayers(1, DISCO_FLOOR);
  publish();
  const start = page.getByRole("button", { name: "Start dance-off" });
  await expect(start).toBeEnabled();
  const initial = await view();
  expect(initial).not.toHaveProperty("unicorn");
  expect(initial).not.toHaveProperty("reindeer");
  expect(initial.personalMounts).toEqual([]);
  const ownerId = initial.players.find(p => p.id === self)!.profileId;

  // Walk past both former loaner spots and away from the elevator.
  await page.keyboard.down("a");
  try {
    await expect.poll(async () => (await view()).players.find(p => p.id === self)?.x, { intervals: [30] }).toBeLessThan(4.6);
  } finally { await page.keyboard.up("a"); }
  await expect(page.getByRole("button", { name: /Hop on/ })).toHaveCount(0);

  const scoreSteps = () => {
    const { roundId, notes } = office.danceOff.view;
    const { at, direction } = notes[1];
    const hit = { action: "hit", roundId, direction, noteIndex: 1 } as const;
    office.danceOff.handle(self, hit, at);
    office.danceOff.handle(peer, hit, at + 150);
  };
  const finish = () => {
    scoreSteps();
    office.danceOff.tick(office.danceOff.view.endsAt);
    publish();
  };
  for (const scored of [false, true]) {
    if (scored) expect(office.eventStandings.setArmed("dance-off", true)).toBe(true);
    await start.click();
    const lobby = page.getByRole("region", { name: "Join the dance-off" });
    await expect(lobby).toBeVisible();
    await expect(lobby).not.toContainText("reindeer");
    office.handle(peer, "dance-off", { action: "join" });
    finish();
    await expect.poll(async () => (await view()).danceOff).toMatchObject({
      phase: "results", scored, winnerId: self, crown: { playerId: self },
    });
    expect((await view()).personalMounts).toEqual([]);
    office.danceOff.tick(office.danceOff.view.resultsUntil);
    publish();
  }

  const hosted = async (scored: boolean) => {
    const lobby = office.prepareHostedGame("dance-off", scored)!;
    if (!scored) {
      // The office-wide lobby replaces even a dance already on this floor.
      office.disconnect(peer);
      publish();
      await expect.poll(async () => (await view()).danceOff).toMatchObject({
        roundId: lobby.id, phase: "prepared", participants: [{ id: self, score: 0 }],
      });
      office.connect(peer);
      office.restore(structuredClone(office.serialize()));
      expect(office.danceOff.summary).toEqual({ id: lobby.id, phase: "prepared", players: 2 });
    }
    expect(office.startHostedGame(lobby.id)).toBe(true);
    publish();
    const countdown = page.getByRole("region", { name: "Dance-off countdown" });
    await expect(countdown).toBeVisible();
    if (lobby.scored) await expect(countdown).toContainText("reindeer");
    else await expect(countdown).not.toContainText("reindeer");
    const { startsAt } = office.danceOff.view;
    if (lobby.scored) {
      const now = await page.evaluate(async () => (await import("/src/game/net.ts")).net.serverNow());
      await page.clock.fastForward(Math.max(0, Math.ceil(startsAt - now)));
    }
    office.danceOff.tick(startsAt);
    publish();
    await expect(page.getByRole("region", { name: "Dance-off rhythm game" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Leave round" })).toHaveCount(0);
    await page.keyboard.press("ArrowLeft");
    await expect.poll(async () => (await view()).danceOff.participants.find(p => p.id === self)?.lastMove?.direction).toBe("left");
    if (lobby.scored) {
      office.disconnect(peer);
      office.connect(peer);
      await page.screenshot({ path: info.outputPath("hosted-dance.png") });
    }
    finish();
    const results = page.getByRole("dialog", { name: "Dance-off results" });
    await expect(results).toBeVisible();
    if (lobby.scored) {
      await expect(results).toContainText("Santa’s reindeer");
      await results.screenshot({ path: info.outputPath("dance-results.png") });
    }
    await results.getByRole("button", { name: "Close leaderboard" }).click();
    const snapshot = await view();
    expect(snapshot.danceResults).toMatchObject({ id: lobby.id, scored: lobby.scored, winnerId: self, reindeerAwarded: lobby.scored });
    expect(snapshot.danceOff).toMatchObject({ phase: "idle", crown: { playerId: self } });
    return snapshot;
  };
  await start.click();
  await expect(page.getByRole("region", { name: "Join the dance-off" })).toBeVisible();
  office.handle(peer, "dance-off", { action: "join" });
  office.danceOff.tick(office.danceOff.view.startsAt);
  const practice = await hosted(false);
  expect(practice.personalMounts).toEqual([]);
  expect(practice.eventScoring.used["dance-off"]).toBe(1);

  // Disabling a live local competition must not settle it or consume the last prize slot.
  expect(office.eventStandings.setArmed("dance-off", true)).toBe(true);
  await start.click();
  await expect.poll(async () => (await view()).danceOff.phase).toBe("joining");
  office.handle(peer, "dance-off", { action: "join" });
  scoreSteps();
  publish();
  await expect.poll(async () => (await view()).danceOff).toMatchObject({
    phase: "dancing", scored: true, participants: [{ score: 100 }, { score: 60 }],
  });
  office.danceOff.setLocalEnabled(false);
  office.restore(structuredClone(office.serialize()));
  publish();
  await expect.poll(async () => (await view()).danceOff).toMatchObject({ phase: "idle", localEnabled: false, participants: [] });
  expect((await view()).eventStandings).toEqual(practice.eventStandings);
  await expect(start).toHaveCount(0);
  const results = await hosted(true);
  expect(results.danceResults?.scored).toBe(true);
  expect(results.danceOff.localEnabled).toBe(false);
  office.danceOff.setLocalEnabled(true);
  publish();
  expect(results.personalMounts).toEqual([
    expect.objectContaining({ kind: "reindeer", source: "dance-off", ownerId, floor: DISCO_FLOOR }),
  ]);
  expect(results.eventStandings.find(p => p.name === "Noel")?.trophies).toEqual(["reindeer"]);
  await expect(page.getByTitle("Noel’s reindeer · won in the scored Dance-off")).toBeVisible();
  office.handle(peer, "interact", { stationId: `mount:reindeer:${ownerId}:mount` });
  expect(peerToasts).toContainEqual(expect.objectContaining({ text: "Only Noel can ride Noel’s reindeer." }));
  await page.getByRole("button", { name: /Hop on Noel’s reindeer/ }).click();
  await expect.poll(async () => (await view()).personalMounts[0].riderId).toBe(self);
  await expect(start).toBeDisabled();
  // The elevator takes the primary interaction slot. Keep a separate way to hop off.
  await page.keyboard.down("d");
  try {
    await expect(page.getByRole("button", { name: /Take the elevator with Noel’s reindeer/ })).toBeVisible();
  } finally { await page.keyboard.up("d"); }
  await page.getByRole("button", { name: /Hop off Noel’s reindeer/ }).click();
  await expect(start).toBeEnabled();

  // Both scored slots are now used, one local and one hosted.
  const extra = await hosted(true);
  expect(extra.danceResults?.scored).toBe(false);
  expect(extra.personalMounts.map(m => m.awardedAt)).toEqual([results.personalMounts[0].awardedAt]);
});
