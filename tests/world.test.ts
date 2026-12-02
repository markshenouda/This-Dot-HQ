import { describe, expect, it } from "vitest";
import { OFFICE_FLOOR_IDS } from "../shared/constants";
import {
  ELEVATOR,
  OFFICE,
  OFFICE_LEVELS,
  SPAWNS,
  TALK_RADIUS,
  cameraWallRuns,
  isWalkable,
  nearestNpc,
  nearestStation,
  slideMove,
  wallSegments,
} from "../shared/world";

describe("office collision", () => {
  it("keeps every spawn on the carpet", () => {
    for (const spawn of SPAWNS) {
      expect(isWalkable(spawn.x, spawn.z), `spawn ${spawn.x},${spawn.z}`).toBe(true);
    }
  });

  it("keeps every station reachable", () => {
    for (const floor of OFFICE_FLOOR_IDS) {
      for (const station of OFFICE_LEVELS[floor].stations) {
        expect(isWalkable(station.x, station.z, undefined, floor), `floor ${floor} station ${station.id}`).toBe(true);
      }
    }
  });

  it("keeps a walkable elevator landing inside the east wall on each floor", () => {
    for (const floor of OFFICE_FLOOR_IDS) {
      const wall = OFFICE_LEVELS[floor].walls.find((candidate) => candidate.id === "outer-east");
      const elevator = OFFICE_LEVELS[floor].props.find((prop) => prop.kind === "elevator")!;
      expect(wall?.doors?.some(([start, end]) => start < elevator.z && elevator.z < end)).toBe(true);
      expect(elevator.x - elevator.d! / 2).toBeLessThan(wall!.at);
      expect(elevator.rotation).toBe(-Math.PI / 2);
      expect(isWalkable(OFFICE.maxX - 0.03, ELEVATOR.z, undefined, floor)).toBe(false);
      expect(isWalkable(ELEVATOR.landingX, ELEVATOR.z, undefined, floor)).toBe(true);
      expect(nearestStation(ELEVATOR.landingX, ELEVATOR.z, floor)?.station.id).toBe("elevator");
      expect(isWalkable(5.45, 4.85, undefined, floor)).toBe(true);
    }
  });

  it("blocks the outer walls and the furniture", () => {
    expect(isWalkable(OFFICE.minX - 0.4, 0)).toBe(false);
    expect(isWalkable(OFFICE.maxX + 0.4, 0)).toBe(false);
    expect(isWalkable(0, OFFICE.minZ - 0.4)).toBe(false);
    expect(isWalkable(0, OFFICE.maxZ + 0.4)).toBe(false);
    expect(isWalkable(1.5, 6.2)).toBe(false);
    expect(isWalkable(10.05, 0)).toBe(false);
    expect(isWalkable(-7.8, -6.4)).toBe(false);
  });

  it("opens the bullpen, the private offices and the break room", () => {
    expect(isWalkable(0, 4.4)).toBe(true);
    expect(isWalkable(5, 2.1)).toBe(true);
    expect(isWalkable(-9, 1.8)).toBe(true);
    expect(isWalkable(-7.8, -4.2, undefined, 3)).toBe(true);
    expect(isWalkable(0, -3.6)).toBe(true);
    expect(isWalkable(8, -4.2)).toBe(true);
  });

  it("applies only the active floor’s walls and stations", () => {
    expect(isWalkable(0, -2.9)).toBe(true);
    expect(isWalkable(0, -2.9, undefined, 3)).toBe(false);
    expect(isWalkable(-7.35, -2.65, undefined, 2)).toBe(true);
    expect(isWalkable(-9.1, -2.65, undefined, 2)).toBe(false);
    expect(isWalkable(8.05, -2.8, undefined, 2)).toBe(true);
    expect(nearestStation(8.8, 0.7, 3)).toBeNull();
    expect(nearestStation(8.5, 2.55, 2)?.station.id).toBe("shipping");
  });

  it("slides along a blocked axis instead of stopping dead", () => {
    const next = slideMove(0, 4.4, 0, 5.9);
    expect(next).toEqual({ x: 0, z: 4.4 });
    const along = slideMove(0, 4.4, 2.5, 5.9);
    expect(along).toEqual({ x: 2.5, z: 4.4 });
  });
});

describe("office shell", () => {
  it("cuts doors out of the wall runs", () => {
    const glass = OFFICE_LEVELS[3].walls.find((wall) => wall.id === "conference-south");
    expect(glass).toBeDefined();
    expect(wallSegments(glass!).map((segment) => [segment.start, segment.end])).toEqual([
      [-3.8, 1.2],
      [2.4, 3.8],
    ]);
  });

  it("only blocks the chase camera on solid walls", () => {
    const solid = cameraWallRuns();
    expect(solid.length).toBeGreaterThan(0);
    expect(solid.every((wall) => wall.style !== "glass")).toBe(true);
  });
});

describe("interactions", () => {
  it("finds the copier and coffee cart", () => {
    expect(nearestStation(8.8, 0.7)?.station.id).toBe("copier");
    expect(nearestStation(7.3, 5.2)?.station.id).toBe("coffee");
    expect(nearestStation(-9, 6.5)).toBeNull();
  });

  it("finds Pam and Michael when close", () => {
    expect(nearestNpc(1.5, 5.4)?.npc.id).toBe("pam");
    expect(nearestNpc(-8, -7)).toBeNull();
    expect(nearestNpc(-8, -7, 3)?.npc.id).toBe("michael");
    expect(nearestNpc(100, 100)).toBeNull();
    expect(TALK_RADIUS).toBeGreaterThan(0);
  });
});
