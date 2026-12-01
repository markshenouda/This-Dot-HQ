import type Phaser from "phaser";
import { DIRECTIONS, type Direction, type PresetId } from "@shared/constants";
import type { NpcDef } from "@shared/world";

export const PLAYER_SPRITE_BY_PRESET: Record<PresetId, string> = {
  manager: "player-manager",
  assistant: "player-assistant",
  receptionist: "player-receptionist",
  sales: "player-sales",
};

export const NPC_SPRITES = ["npc-michael", "npc-dwight", "npc-pam", "npc-jim"];

export const ALL_SPRITES = [...Object.values(PLAYER_SPRITE_BY_PRESET), ...NPC_SPRITES];

export function spriteForPlayer(preset: PresetId): string {
  return PLAYER_SPRITE_BY_PRESET[preset] ?? "player-manager";
}

export function textureKey(sprite: string, direction: string): string {
  return `${sprite}-${direction}`;
}

export const STATIC_IMAGES: Array<[string, string]> = [
  ["office", "/assets/office-gameplay.webp"],
  ["coffee-cart", "/assets/props/coffee-cart.png"],
  ["shadow", "/assets/effects/shadow.png"],
  ["dust", "/assets/effects/dust.png"],
  ["vignette", "/assets/effects/vignette.png"],
];

const VIEW_FILE: Record<Direction, string> = {
  down: "front",
  up: "back",
  left: "left",
  right: "right",
};

export function loadAllCharacterTextures(load: Phaser.Loader.LoaderPlugin): void {
  for (const sprite of ALL_SPRITES) {
    for (const direction of DIRECTIONS) {
      load.image(
        textureKey(sprite, direction),
        `/assets/characters/${sprite}/${VIEW_FILE[direction]}.png`,
      );
    }
  }
}

export type NpcSprite = NpcDef["sprite"];
