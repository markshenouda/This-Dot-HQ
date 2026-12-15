import assert from "node:assert/strict";
import test from "node:test";
import { PHOTO_BOOTH, type GroupPhoto } from "../../shared/photoBooth";
import { PhotoBooth } from "./PhotoBooth";
import { OfficeState, PlayerState } from "./state";

test("the booth admits 20, delivers a team photo to everyone and reopens a vacated spot", () => {
  const office = new OfficeState();
  const copies = new Map<string, GroupPhoto>();
  const warnings: string[] = [];
  const booth = new PhotoBooth(office, (id, photo) => copies.set(id, photo), id => warnings.push(id));
  const guests = Array.from({ length: 21 }, (_, i) => `Guest${i + 1}`);
  for (const id of guests) {
    office.players.set(id, Object.assign(new PlayerState(), {
      name: id, connected: true, floor: PHOTO_BOOTH.floor, x: PHOTO_BOOTH.queueX, y: PHOTO_BOOTH.queueZ,
    }));
    booth.handle(id, { action: "join" }, 1000);
  }
  const team = guests.slice(0, 20);
  assert.deepEqual(booth.view.members.map(member => member.id), team);
  assert.deepEqual(warnings, [guests[20]]);
  booth.handle(guests[0], { action: "capture" }, 1100);
  booth.tick(1100 + PHOTO_BOOTH.countdownMs);
  assert.deepEqual([...copies.keys()], team);
  for (const photo of copies.values()) assert.deepEqual(photo.subjects.map(subject => subject.id), team);

  booth.handle(guests[0], { action: "leave" }, 6000);
  booth.handle(guests[20], { action: "join" }, 6001);
  assert.deepEqual(booth.view.members.map(member => member.id), guests.slice(1));
});

test("the shutter records each member's last valid expression and pose independently", () => {
  const office = new OfficeState();
  const copies = new Map<string, GroupPhoto>();
  const booth = new PhotoBooth(office, (id, photo) => copies.set(id, photo), (_, message) => assert.fail(message));
  for (const id of ["Ana", "Mo"]) {
    office.players.set(id, Object.assign(new PlayerState(), {
      name: id, connected: true, floor: PHOTO_BOOTH.floor, x: PHOTO_BOOTH.queueX, y: PHOTO_BOOTH.queueZ,
    }));
    booth.handle(id, { action: "join" }, 1000);
  }
  assert.deepEqual(booth.view.members[0], { id: "Ana", reaction: "smile", pose: "relaxed" });
  booth.handle("Ana", { action: "react", reaction: "wink" }, 1100);
  booth.handle("Mo", { action: "pose", pose: "heart" }, 1200);
  booth.handle("Ana", { action: "capture" }, 1300);
  const shutter = 1300 + PHOTO_BOOTH.countdownMs;
  booth.handle("Ana", { action: "pose", pose: "wave" }, shutter - 3);
  booth.handle("Mo", { action: "react", reaction: "laugh" }, shutter - 2);
  booth.handle("Mo", { action: "pose", pose: "constructor" }, shutter - 1);
  booth.restore(structuredClone(booth.view));
  booth.tick(shutter - 1);
  assert.equal(copies.size, 0);
  booth.tick(shutter);
  assert.deepEqual([...copies.keys()], ["Ana", "Mo"]);
  booth.handle("Ana", { action: "pose", pose: "relaxed" }, shutter + 1);
  for (const photo of copies.values()) {
    assert.deepEqual(photo.subjects.map(({ id, reaction, pose }) => ({ id, reaction, pose })), [
      { id: "Ana", reaction: "wink", pose: "wave" },
      { id: "Mo", reaction: "laugh", pose: "heart" },
    ]);
  }
});

test("restoring a queue from before poses preserves expressions and relaxes the arms", () => {
  const booth = new PhotoBooth(new OfficeState(), () => {}, () => {});
  booth.restore(JSON.parse('{"members":[{"id":"Ana","reaction":"wink"}],"captureAt":0}'));
  assert.deepEqual(booth.view.members, [{ id: "Ana", reaction: "wink", pose: "relaxed" }]);
});
