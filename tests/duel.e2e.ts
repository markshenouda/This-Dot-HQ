import { expect, test, type Page } from "@playwright/test";
import type { EventStats } from "../shared/event";

async function join(page: Page, name: string) {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Access code" }).fill("dot18");
  await page.getByRole("button", { name: "Enter office", exact: true }).click();
  await page.getByRole("textbox", { name: "Your first name" }).fill(name);
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toContainText(name);
  return page.evaluate(() => (window as any).__officeNet.selfId as string);
}

async function stats(admin: Page): Promise<EventStats> {
  return (await admin.request.get("/api/admin/state")).json();
}

test("Dot Clash Duel keeps picks secret, resumes, evolves and ranks a live match", async ({page: admin, browser}) => {
  test.setTimeout(90_000);
  const first = await browser.newPage();
  const second = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const players = [first, second];
  const preview = { animations: "disabled" } as const;
  const click = (page: Page, name: RegExp) => page.getByRole("button", { name }).click();
  try {
    await admin.goto("/admin");
    await admin.getByLabel("Admin password").fill("DotHQ-Event-2026!");
    await click(admin, /^Sign in$/);
    await expect(admin.getByRole("heading", { name: "Event overview" })).toBeVisible();
    const alice = await join(first,"DuelAlice");
    const bob = await join(second,"DuelBob");
    await expect(admin.getByLabel("Online now", { exact:true })).toHaveText("2");
    await admin.getByRole("link", { name: "Group games", exact: true }).click();
    await admin.getByLabel("Start hosted games as practice").check();
    await admin.getByRole("combobox", { name:"Rounds", exact:true }).selectOption("1");
    await admin.getByLabel("Battle time").selectOption("50");
    await click(admin,/^Prepare Dot Clash Duel$/);
    await expect(first.getByText("Waiting for the host to start the game.")).toBeVisible();
    await expect(admin.getByText(/The tutorial opens automatically/)).toBeVisible();
    const prepared = (await stats(admin)).cardEvent!;
    expect(prepared).toMatchObject({ phase: "prepared", startsAt: 0, endsAt: 0, duel: { deadline: 0 } });
    expect(prepared.seats).toHaveLength(2);
    const practice = (p: Page) => p.getByRole("group", { name: "Practice moves" });
    const skip = (p: Page) => p.getByRole("button", { name: "Skip tutorial", exact: true });
    for (const p of players) {
      await expect(practice(p)).toBeVisible();
      await expect(skip(p)).toBeInViewport({ ratio: 1 });
      await expect(p.getByRole("timer")).toHaveCount(0);
    }
    const charge = second.getByRole("button", { name: /^Charge/ });
    await expect(charge).toBeInViewport({ ratio: 1 });
    if (process.env.DUEL_PREVIEW) {
      await first.screenshot({...preview, path:process.env.DUEL_PREVIEW+"/tutorial.png"});
      await second.screenshot({...preview, path:process.env.DUEL_PREVIEW+"/tutorial-mobile.png"});
    }
    await skip(first).click();
    await expect(practice(first)).toBeHidden();
    await expect(first.getByText("You vs DuelBob")).toBeVisible();
    await expect(first.getByRole("button", { name: /Dotember/ })).toBeDisabled();
    await expect(charge).toBeEnabled();
    await click(first, /^Try the tutorial$/);
    await expect(first.getByRole("button", { name: /^Charge/ })).toBeFocused();
    await first.keyboard.press("Enter");
    await expect(first.getByText("Evolved!")).toBeVisible();
    await charge.tap();
    await expect(second.getByRole("region", { name: "You" })).toContainText("3 / 3");
    await expect(second.getByRole("region", { name: "You" })).toContainText("9 / 12");
    await expect(second.getByRole("region", { name: "Rival" })).toContainText("used Strike");
    await second.setViewportSize({ width: 844, height: 390 });
    const feint = second.getByRole("button", { name: /^Feint/ });
    await expect(feint).toBeInViewport({ ratio: 1 });
    if (process.env.DUEL_PREVIEW) await second.screenshot({...preview, path:process.env.DUEL_PREVIEW+"/tutorial-wide.png"});
    await feint.tap();
    await expect(second.getByRole("region", { name: "Rival" })).toContainText("7 / 12");
    await expect(second.getByRole("region", { name: "Rival" })).toContainText("used Guard");
    await second.setViewportSize({ width: 360, height: 740 });
    await second.getByRole("button", { name: /^Inferno/ }).tap();
    await expect(second.getByRole("heading", { name: "Knockout! You win." })).toBeVisible();
    await expect(second.getByRole("region", { name: "Rival" })).toContainText("0 / 12");
    await expect(second.getByRole("button", { name: "Practice again" })).toBeInViewport({ ratio: 1 });
    if (process.env.DUEL_PREVIEW) await second.screenshot({...preview, path:process.env.DUEL_PREVIEW+"/tutorial-win.png"});
    await second.setViewportSize({ width: 320, height: 568 });
    await second.getByRole("button", { name: "Meet the starters" }).tap();
    await expect(second.getByText("Dotember", { exact: true })).toBeVisible();
    await expect(second.getByText("Dotling", { exact: true })).toBeVisible();
    await expect(second.getByRole("heading", { name: "Dot Clash Duel" })).toBeInViewport({ ratio: 1 });
    await expect(second.getByRole("button", { name: "Practice again" })).toBeInViewport({ ratio: 1 });
    await click(second, /^Practice again$/);
    await expect(charge).toBeEnabled();
    await expect(practice(first).getByRole("button", { name: /^Feint/ })).toBeEnabled();
    await skip(first).click();
    await expect(first.getByText("You vs DuelBob")).toBeVisible();
    expect((await stats(admin)).cardEvent).toEqual(prepared);
    await second.setViewportSize({ width: 390, height: 844 });
    await click(admin,/^Start game$/);
    for (const p of players) {
      await expect(practice(p)).toHaveCount(0);
      await expect(p.getByRole("button", { name: /Dotember/ })).toBeEnabled();
    }
    await expect(first.getByRole("group",{name:"Choose your creature"})).toBeVisible();
    await click(admin,/^Pause duels$/);
    await expect(second.getByRole("button",{name:/Dotember/})).toBeDisabled();
    await second.keyboard.press("Escape");
    await expect(second.getByRole("button", { name: /^(Leave|Forfeit tournament)$/ })).toHaveCount(0);
    const paused = (await stats(admin)).cardEvent!;
    expect(paused.seats).toEqual(prepared.seats);
    expect(paused.id).toBe(prepared.id);
    expect(paused.duel?.pausedAt).toBeTruthy();
    expect(paused.duel?.rounds).toBe(1);
    if (process.env.DUEL_PREVIEW) {
      await first.screenshot({path:process.env.DUEL_PREVIEW+"/pick.png"});
      await second.screenshot({path:process.env.DUEL_PREVIEW+"/mobile-pick.png"});
      await admin.locator(".admin-duel").screenshot({path:process.env.DUEL_PREVIEW+"/admin.png"});
    }
    await click(admin,/^Resume duels$/);
    await click(first,/Dotsprout/);
    await expect(first.getByRole("button",{name:/Dotsprout/})).toHaveAttribute("aria-pressed","true");
    await expect(first.getByRole("button",{name:/Dotember/})).toBeDisabled();
    const hidden = (await stats(admin)).cardEvent;
    expect(hidden?.duel?.matches[0].fighters).toBeNull();
    expect(JSON.stringify(hidden)).not.toContain("plant");
    await click(second,/Dotember/);
    await expect(second.getByRole("heading",{name:"Dotsprout"})).toBeVisible();
    await click(first,/^Strike/);
    await expect(first.getByRole("button",{name:/^Strike/})).toHaveAttribute("aria-pressed","true");
    expect((await stats(admin)).cardEvent?.duel?.matches[0].last).toBeNull();
    await click(second,/^Charge/);
    await expect(first.getByRole("heading",{name:"Dotwrath"})).toBeVisible();
    await expect(second.getByRole("button",{name:/^Inferno/})).toBeEnabled();
    if (process.env.DUEL_PREVIEW) {
      await first.screenshot({path:process.env.DUEL_PREVIEW+"/duel.png"});
      await second.screenshot({path:process.env.DUEL_PREVIEW+"/mobile.png"});
    }
    const moves = [[/^Guard/,/^Inferno/],[/^Charge/,/^Guard/],[/^Guard/,/^Strike/],[/^Feint/,/^Guard/]];
    for (const [i,[a,b]] of moves.entries()) {
      await Promise.all(players.map(p => expect.poll(() => p.evaluate(() => {
        const event = (window as any).__officeNet.latest.cardEvent;
        return [event?.turn, event?.duel?.phase];
      }), { intervals: [80, 150, 250] }).toEqual([i + 2, "choosing"])));
      await Promise.all([click(first,a),click(second,b)]);
    }
    for (const p of players) await expect(p.getByRole("dialog",{name:"Dot Clash Duel results"})).toBeVisible();
    const results = (await stats(admin)).cardEventResults!;
    expect(results).toMatchObject({id:paused.id,format:"duel",reason:"complete",scored:false,duelRounds:1});
    expect(results.tables[0].standings).toMatchObject([
      {id:alice,place:1,score:2,coins:0,duel:{margin:12}},
      {id:bob,place:2,score:0,coins:0,duel:{margin:-12}},
    ]);
    if (process.env.DUEL_PREVIEW) await second.screenshot({path:process.env.DUEL_PREVIEW+"/results.png"});
    await click(admin,/^Prepare Dot Clash Duel$/);
    await expect(practice(first)).toBeVisible();
    await expect(charge).toBeEnabled();
    await skip(second).tap();
    await expect(second.getByText("You vs DuelAlice")).toBeVisible();
    await expect(practice(first)).toBeVisible();
    await click(admin,/^Start game$/);
    await click(admin,/^End Dot Clash Duel$/);
    await expect.poll(async ()=>(await stats(admin)).cardEventResults?.reason).toBe("host-ended");
    expect((await stats(admin)).cardEventResults?.duelRounds).toBe(0);
    await expect(first.getByText("No ranked finishers",{exact:true})).toBeVisible();
  } finally {
    const state = await stats(admin);
    if (state.cardEvent?.duel) await admin.request.post("/api/admin/action",{data:{action:"end-card-event",eventId:state.cardEvent.id}});
    if (state.hostedLobby?.duel) await admin.request.post("/api/admin/action",{data:{action:"cancel-game",lobbyId:state.hostedLobby.id}});
    for (const p of players) {
      await p.request.post("/api/leave");
      await p.close();
    }
  }
});
