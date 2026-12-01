import Phaser from "phaser";
import { loadAllCharacterTextures, STATIC_IMAGES } from "../assets";
import { OfficeScene } from "./OfficeScene";

export class BootScene extends Phaser.Scene {
  constructor() {
    super("boot");
  }

  preload(): void {
    this.load.on("loaderror", (file: Phaser.Loader.File) => {
      console.error("[assets] failed to load", file.key, file.src);
    });

    for (const [key, url] of STATIC_IMAGES) {
      this.load.image(key, url);
    }
    loadAllCharacterTextures(this.load);
  }

  create(): void {
    this.scene.start("office");
  }
}
