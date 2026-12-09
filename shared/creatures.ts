import { CAMEL, type CamelState } from "./camel";

/** Shared company mounts. Personal mounts are a separate, owner-bound collection. */
export const CREATURE_IDS = ["unicorn", "reindeer"] as const;
export type CreatureId = (typeof CREATURE_IDS)[number];
export type CreatureState = CamelState;
/** Visual riding poses include camels even though the shared camel is retired. */
export type MountKind = CreatureId | "camel";

/** Shared movement and parking rules for the office mounts. */
export const CREATURES = {
  unicorn: {
    ...CAMEL,
    homeX: 4.2,
    label: "Office unicorn",
  },
  reindeer: {
    ...CAMEL,
    homeX: 6.1,
    homeZ: 7.25,
    label: "Santa’s reindeer",
  },
} as const;

export function createCreature(id: CreatureId): CreatureState {
  const config = CREATURES[id];
  return {
    floor: config.homeFloor,
    x: config.homeX,
    y: config.homeZ,
    dir: "left",
    riderId: "",
  };
}

export function ridingCreature(
  view: Partial<Record<CreatureId, CreatureState>> | null | undefined,
  riderId: string | null,
): CreatureId | null {
  if (!view || !riderId) return null;
  return CREATURE_IDS.find((id) => view[id]?.riderId === riderId) ?? null;
}
