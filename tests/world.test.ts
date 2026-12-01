import { describe, expect, it } from "vitest";
import {
  SPAWNS,
  STATIONS,
  TALK_RADIUS,
  isWalkable,
  nearestNpc,
  nearestStation,
  scaleForY,
  slideMove,
  speedForY,
} from "../shared/world";

describe("office walkable mask", () => {
  it("keeps every spawn on the carpet", () => {
    for (const spawn of SPAWNS) {
      expect(isWalkable(spawn.x, spawn.y), `spawn ${spawn.x},${spawn.y}`).toBe(true);
    }
  });

  it("keeps every station reachable", () => {
    for (const station of STATIONS) {
      expect(isWalkable(station.x, station.y), `station ${station.id}`).toBe(true);
    }
  });

  it("blocks the painted furniture and outside walls", () => {
    expect(isWalkable(100, 100)).toBe(false);
    expect(isWalkable(200, 400)).toBe(false);
    expect(isWalkable(1500, 300)).toBe(false);
    expect(isWalkable(1670, 940)).toBe(false);
  });

  it("opens the central floor and both wings", () => {
    expect(isWalkable(820, 500)).toBe(true);
    expect(isWalkable(430, 800)).toBe(true);
    expect(isWalkable(1300, 820)).toBe(true);
    expect(isWalkable(640, 380)).toBe(true);
  });

  it("slides along a blocked axis instead of stopping dead", () => {
    const next = slideMove(820, 600, 820, 5000);
    expect(next).toEqual({ x: 820, y: 600 });
    const along = slideMove(820, 600, 850, 5000);
    expect(along).toEqual({ x: 850, y: 600 });
  });
});

describe("interactions", () => {
  it("finds the copier and coffee cart", () => {
    expect(nearestStation(1382, 728)?.station.id).toBe("copier");
    expect(nearestStation(1240, 858)?.station.id).toBe("coffee");
  });

  it("finds Pam and Michael when close", () => {
    expect(nearestNpc(790, 656)?.npc.id).toBe("pam");
    expect(nearestNpc(610, 380)?.npc.id).toBe("michael");
    expect(nearestNpc(100, 100)).toBeNull();
    expect(TALK_RADIUS).toBeGreaterThan(0);
  });
});

describe("depth", () => {
  it("scales characters up toward the camera", () => {
    expect(scaleForY(900)).toBeGreaterThan(scaleForY(300));
    expect(speedForY(900)).toBeGreaterThan(speedForY(300));
  });
});
