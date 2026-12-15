import { expect, test, type WebSocketRoute } from "@playwright/test";
import { EventEngine } from "../server/src/EventEngine";
import { DISCO_FLOOR } from "../shared/constants";

// Dance-off has no host finish button. Run the real engine on the test side of
// the socket so we can step through the beat times without spending event rounds.
test("Floor 9 has no loaners and only the scored Dance-off winner earns a reindeer", async ({ page }) => {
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

  await page.goto("/");
  await page.getByRole("textbox", { name: "Access code" }).fill("dot18");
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

  const play = async (scored: boolean) => {
    if (scored) expect(office.eventStandings.setArmed("dance-off", true)).toBe(true);
    await start.click();
    const lobby = page.getByRole("region", { name: "Join the dance-off" });
    await expect(lobby).toBeVisible();
    if (scored) await expect(lobby).toContainText("reindeer");
    else await expect(lobby).not.toContainText("reindeer");
    const { roundId, notes, endsAt } = (await view()).danceOff;
    office.handle(peer, "dance-off", { action: "join" });
    const { at, direction } = notes[0];
    const hit = { action: "hit", roundId, direction, noteIndex: 0 } as const;
    office.danceOff.handle(self, hit, at);
    office.danceOff.handle(peer, hit, at + 150);
    office.danceOff.tick(endsAt);
    publish();
    await expect.poll(async () => (await view()).danceOff).toMatchObject({
      phase: "results", scored, winnerId: self, crown: { playerId: self },
    });
    return (await view()).danceOff.resultsUntil;
  };

  const practiceEnd = await play(false);
  expect((await view()).personalMounts).toEqual([]);
  office.danceOff.tick(practiceEnd);
  publish();
  const scoredEnd = await play(true);
  await expect(page.getByRole("region", { name: "Dance-off results" })).toContainText("won a personal reindeer");
  const results = await view();
  expect(results.personalMounts).toEqual([
    expect.objectContaining({ kind: "reindeer", source: "dance-off", ownerId, floor: DISCO_FLOOR }),
  ]);
  expect(results.eventStandings.find(p => p.name === "Noel")?.trophies).toEqual(["reindeer"]);
  office.danceOff.tick(scoredEnd);
  publish();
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

  await play(true);
  expect((await view()).danceOff.reindeerAwarded).toBe(false);
  expect((await view()).personalMounts.map(m => m.awardedAt)).toEqual([results.personalMounts[0].awardedAt]);
});
