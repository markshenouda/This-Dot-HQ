import { CAMEL, type CamelState } from "./camel";
import { DISCO_FLOOR } from "./constants";

export const CREATURE_IDS = ["camel", "unicorn"] as const;
export type CreatureId = (typeof CREATURE_IDS)[number];
export type CreatureState = CamelState;

/** Shared movement and parking rules for the two office mounts. */
export const CREATURES = {
  camel: { ...CAMEL, label: "Office camel" },
  unicorn: {
    homeFloor: DISCO_FLOOR,
    homeX: 4.2,
    homeZ: 4.5,
    radius: 0.55,
    speed: 3.4,
    interactRadius: 1.8,
    label: "Office unicorn",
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
  view: { camel?: CreatureState; unicorn?: CreatureState } | null | undefined,
  riderId: string | null,
): CreatureId | null {
  if (!view || !riderId) return null;
  return CREATURE_IDS.find((id) => view[id]?.riderId === riderId) ?? null;
}
