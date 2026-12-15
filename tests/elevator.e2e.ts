import { expect, test, type Page } from "@playwright/test";
import { BASEMENT_FLOOR, type FloorId } from "../shared/constants";
import { ELEVATOR } from "../shared/world";
import type { OfficeDelta } from "../shared/protocol";

async function playerPosition(page: Page) {
  return page.evaluate(() => {
    const { __officeNet: net } = window as unknown as { __officeNet: typeof import("../client/src/game/net").net };
    const player = net.latest?.players.find((entry) => entry.id === net.selfId);
    return player && { x: player.x, y: player.y, floor: player.floor };
  });
}

test.afterEach(async ({ page }) => {
  await page.request.post("/api/leave");
});

test("the elevator keeps the cabin open until delayed floor arrivals", async ({ page }) => {
  let delayedFloor: FloorId | undefined;
  const heldUpdates: Array<() => void> = [];
  await page.routeWebSocket("**/api/play?*", (client) => {
    const selfId = new URL(client.url()).searchParams.get("selfId");
    const server = client.connectToServer();
    server.onMessage((data) => {
      const { type, payload } = JSON.parse(String(data));
      const officeUpdate = type === "office:delta" || type === "snapshot";
      if (officeUpdate && (heldUpdates.length ||
        (payload as OfficeDelta).players?.some((player) => player.id === selfId && player.floor === delayedFloor))) {
        heldUpdates.push(() => client.send(data));
      } else {
        client.send(data);
      }
    });
  });
  const releaseArrival = () => {
    delayedFloor = undefined;
    for (const deliver of heldUpdates.splice(0)) deliver();
  };

  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByRole("textbox", { name: "Access code" }).fill("dot18");
  await page.getByRole("button", { name: "Enter office", exact: true }).click();
  await page.getByRole("textbox", { name: "Your first name" }).fill("CabinVisitor");
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toHaveText("CabinVisitor");

  const enter = page.getByRole("button", { name: /Use the elevator/ });
  await page.keyboard.down("d");
  try {
    await expect(enter).toBeVisible({ timeout: 15_000 });
  } finally {
    await page.keyboard.up("d");
  }
  await page.keyboard.press("e");
  const cabin = page.getByRole("dialog", { name: "Elevator", exact: true });
  await expect(cabin).toBeVisible();
  await expect(page.locator(".scene-name.is-local")).toBeHidden();
  await expect(cabin.getByRole("status")).toHaveAttribute("aria-label", "Current floor: Floor 1");
  await expect(cabin.getByRole("button", { name: /Floor 1/ })).toBeDisabled();
  await expect(cabin.getByRole("group", { name: "Choose a floor" }).getByRole("button")).toHaveCount(4);

  for (const viewport of [{ width: 844, height: 390 }, { width: 390, height: 844 }, { width: 320, height: 1000 }]) {
    await page.setViewportSize(viewport);
    const buttons = cabin.getByRole("group", { name: "Choose a floor" }).getByRole("button");
    for (const button of await buttons.all()) await expect(button).toBeInViewport({ ratio: 1 });
    await expect(cabin.getByRole("button", { name: "Close elevator" })).toBeInViewport({ ratio: 1 });
    const panel = await cabin.locator(".elevator-wall-panel").boundingBox();
    expect(panel!.x).toBeGreaterThanOrEqual(0);
    expect(panel!.x + panel!.width).toBeLessThanOrEqual(viewport.width);
  }

  await page.setViewportSize({ width: 1600, height: 900 });
  await page.keyboard.press("Escape");
  await expect(cabin).toHaveCount(0);
  await expect(page.locator(".scene-name.is-local")).toBeVisible();
  await expect(page.locator(".floor-status")).toHaveText("1F Reception");
  expect((await playerPosition(page))?.floor).toBe(1);

  await enter.click();
  const position = await playerPosition(page);
  // A physical floor button also supports standard keyboard activation.
  delayedFloor = 2;
  await cabin.getByRole("button", { name: /Floor 2/ }).focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => heldUpdates.length).toBeGreaterThan(0);
  await expect(cabin).toBeVisible();
  await expect(cabin.getByRole("status")).toHaveAttribute("aria-label", "Traveling to Floor 2");
  await expect(cabin.getByRole("button", { name: /Floor 3/ })).toBeDisabled();
  await expect(cabin.getByRole("button", { name: "Close elevator" })).toBeDisabled();
  await page.keyboard.down("w");
  try {
    await page.keyboard.press("Escape");
    await expect(cabin).toBeVisible();
    await expect(page.locator(".scene-name.is-local")).toBeHidden();
    expect(await playerPosition(page)).toEqual(position);

    releaseArrival();
    await expect(cabin).toHaveCount(0);
  } finally {
    await page.keyboard.up("w");
  }
  expect(await playerPosition(page)).toEqual({ x: ELEVATOR.landingX, y: ELEVATOR.z, floor: 2 });
  await expect(page.locator(".floor-status")).toHaveText("2F Team Rooms");
  await expect(page.locator(".scene-name.is-local")).toBeVisible();

  await enter.click();
  await cabin.getByRole("button", { name: /B1 ·/ }).click();
  await cabin.getByLabel("B1 password").fill("incorrect");
  await cabin.getByRole("button", { name: "Unlock B1" }).click();
  await expect(cabin.getByRole("alert")).toHaveText("Incorrect B1 password.");
  expect((await playerPosition(page))?.floor).toBe(2);

  delayedFloor = BASEMENT_FLOOR;
  await cabin.getByLabel("B1 password").fill("admin1234");
  await cabin.getByRole("button", { name: "Unlock B1" }).click();
  await expect.poll(() => heldUpdates.length).toBeGreaterThan(0);
  await expect(cabin).toBeVisible();
  await expect(cabin.getByRole("status")).toHaveAttribute("aria-label", "Traveling to B1");
  expect((await playerPosition(page))?.floor).toBe(2);

  releaseArrival();
  await expect(cabin).toHaveCount(0);
  expect(await playerPosition(page)).toEqual({ x: ELEVATOR.landingX, y: ELEVATOR.z, floor: BASEMENT_FLOOR });
  await expect(page.locator(".floor-status")).toHaveText("B1 Server Room");
  expect(errors).toEqual([]);
});
