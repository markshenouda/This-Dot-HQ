import { expect, test, type Page } from "@playwright/test";
import { approachComputer } from "./computerHelpers";

test.afterEach(async ({ page }) => { await page.request.post("/api/leave"); });

async function join(page: Page, name: string) {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Access code" }).fill("dot10");
  await page.getByRole("button", { name: "Enter office", exact: true }).click();
  await page.getByRole("textbox", { name: "Your first name" }).fill(name);
  await page.getByRole("button", { name: "Enter the office" }).click();
  await expect(page.locator(".scene-name.is-local")).toHaveText(name);
}

const openComputer = approachComputer;

test("Escape closes the computer first, then stands up from the cubicle", async ({ page }) => {
  await join(page, "DeskVisitor");
  await openComputer(page);
  const player = () => page.evaluate(() => {
    const { __officeNet: net } = window as unknown as { __officeNet: typeof import("../client/src/game/net").net };
    return net.latest!.players.find(entry => entry.id === net.selfId)!;
  });
  await expect.poll(player).toMatchObject({ usingComputer: true });
  const seated = await player();

  await page.keyboard.press("Escape");
  const stand = page.getByRole("button", { name: /Stand up/ });
  await expect(stand.locator("kbd")).toHaveText("Esc");
  await expect.poll(player).toMatchObject({ seatId: seated.seatId, usingComputer: false });

  await page.keyboard.press("Escape");
  await expect.poll(player).toMatchObject({ seatId: "", usingComputer: false });
  expect(await player()).not.toMatchObject({ x: seated.x, y: seated.y });
  await expect(stand).toBeHidden();
});

test("the workstation preserves legacy notes, checklists, window layout and wallpaper across visits", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await join(page, "NotebookVisitor");
  await page.evaluate(() => localStorage.setItem("clocked-in:branch-os:notes:notebookvisitor", "Keep this original note."));
  await openComputer(page);
  const computer = page.getByRole("dialog", { name: "Office computer", exact: true });
  const desktopApps = computer.getByRole("navigation", { name: "Desktop apps" });
  const openApps = computer.getByRole("navigation", { name: "Open apps" });
  await expect(computer.getByRole("heading", { name: "Hey, NotebookVisitor." })).toBeVisible();
  await page.screenshot({ path: "test-results/computer-dotnet-desktop.png" });

  await desktopApps.getByRole("button", { name: "Notepad", exact: true }).click();
  const notes = computer.getByRole("region", { name: "Notepad", exact: true });
  await expect(notes.getByRole("textbox", { name: "Notes", exact: true })).toHaveValue("Keep this original note.");
  await notes.getByRole("button", { name: "+ Note", exact: true }).click();
  await notes.getByRole("textbox", { name: "Note title" }).fill("Standup ideas");
  await notes.getByRole("textbox", { name: "Notes", exact: true }).fill("Share the desktop improvements.");
  await notes.getByRole("button", { name: "+ Checklist", exact: true }).click();
  await notes.getByRole("textbox", { name: "Note title" }).fill("Before the demo");
  await notes.getByRole("textbox", { name: "New task" }).fill("Try DotNet");
  await notes.getByRole("textbox", { name: "New task" }).press("Enter");
  await notes.getByRole("checkbox", { name: "Complete Try DotNet" }).check();
  await expect(notes.getByText("1 of 1 complete", { exact: true })).toBeVisible();
  await notes.getByRole("button", { name: "Delete note" }).click();
  await notes.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(notes.getByRole("checkbox", { name: "Complete Try DotNet" })).toBeChecked();
  await expect(notes.getByText("Saved in this browser", { exact: true })).toBeVisible();

  const titlebar = notes.locator(".branch-titlebar");
  const original = await notes.boundingBox();
  await titlebar.focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await notes.boundingBox())!.x).toBeCloseTo(original!.x + 10, 0);
  const moved = await notes.boundingBox();
  const drag = await titlebar.boundingBox();
  await page.mouse.move(drag!.x + 120, drag!.y + 12);
  await page.mouse.down();
  await page.mouse.move(drag!.x + 140, drag!.y + 32, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await notes.boundingBox())!.x).toBeCloseTo(moved!.x + 20, 0);
  const beforeResize = await notes.boundingBox();
  await notes.getByRole("button", { name: "Resize Notepad" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await notes.boundingBox())!.width).toBeCloseTo(beforeResize!.width + 10, 0);
  const storedBounds = await notes.boundingBox();
  await notes.getByRole("button", { name: "Maximize Notepad" }).click();
  await expect(notes).toHaveClass(/is-maximized/);
  await notes.getByRole("button", { name: "Restore Notepad" }).click();
  await expect.poll(async () => (await notes.boundingBox())!.width).toBeCloseTo(storedBounds!.width, 0);
  await page.screenshot({ path: "test-results/computer-notepad-desktop.png" });
  await notes.getByRole("button", { name: "Minimize Notepad" }).click();
  await expect(notes).toBeHidden();
  await openApps.getByRole("button", { name: "Notepad", exact: true }).click();
  await notes.getByRole("button", { name: "Close Notepad" }).click();
  await desktopApps.getByRole("button", { name: "Notepad", exact: true }).click();
  await expect(notes.getByRole("textbox", { name: "Note title" })).toHaveValue("Before the demo");

  await computer.getByRole("button", { name: "This Dot OS apps" }).click();
  await computer.getByRole("button", { name: "blueprint wallpaper" }).click();
  await expect(computer.locator(".branch-desktop")).toHaveClass(/branch-wallpaper-blueprint/);
  await computer.getByRole("button", { name: "This Dot OS apps" }).click();
  await computer.getByRole("button", { name: "Exit computer" }).click();
  await page.getByRole("button", { name: /Use computer/ }).click();
  await expect(notes.getByRole("textbox", { name: "Note title" })).toHaveValue("Before the demo");
  await expect.poll(async () => (await notes.boundingBox())!.x).toBeCloseTo(storedBounds!.x, 0);

  for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 740 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport);
    await expect(notes).toHaveClass(/is-maximized/);
    await expect(notes.getByRole("textbox", { name: "Note title" })).toBeInViewport({ ratio: 1 });
    await expect(computer.getByRole("button", { name: "Exit computer" })).toBeInViewport({ ratio: 1 });
    expect(await notes.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await page.screenshot({ path: `test-results/computer-notepad-${viewport.width}.png` });
  }
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.reload();
  // Disconnecting releases the chair; return to it after the session resumes.
  await page.getByRole("button", { name: /Sit at cubicle/ }).click();
  await page.getByRole("button", { name: /Use computer/ }).click();
  await expect(notes.getByRole("checkbox", { name: "Complete Try DotNet" })).toBeChecked();
  await expect(computer.locator(".branch-desktop")).toHaveClass(/branch-wallpaper-blueprint/);
  await expect(notes.getByRole("navigation", { name: "Your notes" }).getByRole("button")).toHaveCount(3);
  expect(errors).toEqual([]);
});

test("DotNet follows live coworkers and floors, and Notepad reports a failed save", async ({ page, browser }) => {
  await join(page, "DotNetVisitor");
  await openComputer(page);
  const computer = page.getByRole("dialog", { name: "Office computer", exact: true });
  const dotnet = computer.getByRole("region", { name: "DotNet", exact: true });
  const pages = dotnet.getByRole("navigation", { name: "DotNet pages" });
  await pages.getByRole("button", { name: "People", exact: true }).click();
  await expect(dotnet.getByRole("list", { name: "Online coworkers" })).toContainText("DotNetVisitor");
  const coworker = await browser.newContext({ baseURL: new URL(page.url()).origin });
  try {
    const peer = await coworker.newPage();
    await join(peer, "DirectoryCoworker");
    await expect(dotnet.getByRole("list", { name: "Online coworkers" })).toContainText("DirectoryCoworker");
    const elevator = peer.getByRole("button", { name: /Use the elevator/ });
    await peer.keyboard.down("d");
    try { await expect(elevator).toBeVisible(); } finally { await peer.keyboard.up("d"); }
    await elevator.click();
    await peer.getByRole("button", { name: /Floor 2/ }).click();
    await dotnet.getByRole("searchbox", { name: "Find a coworker" }).fill("DirectoryCoworker");
    await dotnet.getByRole("combobox", { name: "Filter people by floor" }).selectOption("2");
    await expect(dotnet.getByRole("list", { name: "Online coworkers" }).getByRole("listitem")).toHaveCount(1);
    await expect(dotnet.getByRole("list", { name: "Online coworkers" })).toContainText("Floor 2 · Team Rooms");
    await dotnet.getByRole("searchbox", { name: "Find a coworker" }).fill("Nobody here");
    await expect(dotnet.getByText("No coworkers match. Try another name or floor.")).toBeVisible();
    await pages.getByRole("button", { name: "Floors", exact: true }).click();
    await expect(dotnet.locator(".dotnet-floors article")).toHaveCount(4);
    await expect(dotnet.locator(".dotnet-floors article.is-here")).toContainText("Project Desks & Reception");
    await dotnet.getByRole("button", { name: "See people on Floor 2" }).click();
    await expect(dotnet.getByRole("searchbox", { name: "Find a coworker" })).toHaveValue("");
    await peer.request.post("/api/leave");
    await expect(dotnet.getByRole("list", { name: "Online coworkers" })).not.toContainText("DirectoryCoworker");
  } finally { await coworker.close(); }

  await pages.getByRole("button", { name: "Home", exact: true }).click();
  for (const viewport of [{ width: 320, height: 740 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport);
    expect(await dotnet.locator(".dotnet-page").evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await expect(pages.getByRole("button", { name: "People", exact: true })).toBeInViewport({ ratio: 1 });
    await expect(pages.getByRole("button", { name: "Floors", exact: true })).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: `test-results/computer-dotnet-${viewport.width}.png` });
  }
  await computer.getByRole("button", { name: "This Dot OS apps" }).click();
  await computer.getByRole("navigation", { name: "App launcher" }).getByRole("button", { name: /Notepad/ }).click();
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.includes("branch-os:notes")) throw new DOMException("Storage full", "QuotaExceededError");
      return original.call(this, key, value);
    };
  });
  const notes = computer.getByRole("region", { name: "Notepad", exact: true });
  await notes.getByRole("textbox", { name: "Notes", exact: true }).fill("Keep this visible even if saving fails.");
  await expect(notes.getByRole("textbox", { name: "Notes", exact: true })).toHaveValue("Keep this visible even if saving fails.");
  await expect(notes.getByText("Not saved · browser storage unavailable", { exact: true })).toBeVisible();
});
