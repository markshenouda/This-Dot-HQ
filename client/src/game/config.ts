import Phaser from "phaser";
import { SCENE_H, SCENE_W } from "@shared/world";
import { BootScene } from "./scenes/BootScene";
import { OfficeScene } from "./scenes/OfficeScene";

export function createGame(parent: HTMLElement): Phaser.Game {
  return new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    width: SCENE_W,
    height: SCENE_H,
    backgroundColor: "#14120e",
    transparent: false,
    render: {
      antialias: true,
      pixelArt: false,
      roundPixels: false,
      powerPreference: "high-performance",
    },
    scale: {
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
      width: SCENE_W,
      height: SCENE_H,
    },
    scene: [BootScene, OfficeScene],
  });
}
