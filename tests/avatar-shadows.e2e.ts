import { expect, test } from "@playwright/test";
import type { Mesh, Scene } from "three";
import type { net } from "../client/src/game/net";

test("walking avatar meshes cast shadows without receiving the office shadow map", async ({ page }) => {
  const name = "ShadowWalker";
  await page.addInitScript(() => {
    const scenes: Scene[] = [];
    const inspector = new EventTarget();
    inspector.addEventListener("observe", (event) => {
      const object = (event as CustomEvent).detail;
      if (object.isScene) scenes.push(object);
    });
    Object.assign(window, { __THREE_DEVTOOLS__: inspector, scenes });
  });

  const shadowFlags = () => page.evaluate((name) => {
    const { scenes } = window as typeof window & { scenes: Scene[] };
    const avatar = scenes.map((scene) => scene.getObjectByName(`avatar-${name}`)).find(Boolean);
    let cast = 0;
    let receive = 0;
    avatar?.traverse((part) => {
      if (!(part as Mesh).isMesh) return;
      if (part.castShadow) cast++;
      if (part.receiveShadow) receive++;
    });
    return { cast, receive };
  }, name);

  const player = () => page.evaluate(() => {
    const { __officeNet: client } = window as typeof window & { __officeNet: typeof net };
    return client.latest?.players.find((entry) => entry.id === client.selfId);
  });

  try {
    await page.goto("/");
    await page.getByRole("textbox", { name: "Access code" }).fill("dot10");
    await page.getByRole("button", { name: "Enter office", exact: true }).click();
    await page.getByRole("textbox", { name: "Your first name" }).fill(name);
    await page.getByRole("button", { name: "Enter the office" }).click();
    await expect(page.locator(".scene-name.is-local")).toHaveText(name);
    const start = (await player())!;
    expect(start.moving).toBe(false);

    await page.keyboard.down("d");
    try {
      await expect.poll(async () => (await player())?.x).toBeGreaterThan(start.x + 0.5);
      expect((await player())?.moving).toBe(true);
      const { cast, receive } = await shadowFlags();
      expect(cast).toBeGreaterThan(0);
      expect(receive).toBe(0);
    } finally {
      await page.keyboard.up("d");
    }
  } finally {
    await page.request.post("/api/leave");
  }
});
