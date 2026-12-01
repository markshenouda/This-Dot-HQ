import Phaser from "phaser";
import type { Direction, EmoteId } from "@shared/constants";
import { bodyHeightForY, scaleForY } from "@shared/world";
import { textureKey } from "../assets";
import { EMOTE_EMOJI } from "../emotes";

const TAG_FONT = '"Inter", system-ui, sans-serif';
const TAG_HEIGHT = 300;
const FOOT_ORIGIN = 292 / TAG_HEIGHT;
const TAG_DEPTH = 5100;
const BUBBLE_DEPTH = 5200;
const EMOTE_DEPTH = 5300;


export interface CharacterConfig {
  scene: Phaser.Scene;
  sprite: string;
  name: string;
  x: number;
  y: number;
  dir?: Direction;
  isLocal?: boolean;
  isNpc?: boolean;
}

export class Character {
  readonly scene: Phaser.Scene;
  readonly sprite: string;
  readonly name: string;
  readonly isLocal: boolean;
  readonly isNpc: boolean;

  readonly container: Phaser.GameObjects.Container;
  private readonly image: Phaser.GameObjects.Image;
  private readonly shadow: Phaser.GameObjects.Image;
  private readonly tagBox: Phaser.GameObjects.Container;
  private readonly tagBg: Phaser.GameObjects.Graphics;
  private readonly tagText: Phaser.GameObjects.Text;
  private bubble?: Phaser.GameObjects.Container;
  private bubbleBg?: Phaser.GameObjects.Graphics;
  private bubbleText?: Phaser.GameObjects.Text;
  private bubbleTimer?: Phaser.Time.TimerEvent;

  private direction: Direction;
  private bodyHeight = 0;
  private scale = 1;
  private walkPhase = Math.random() * Math.PI * 2;
  private readonly phaseOffset = Math.random() * Math.PI * 2;
  private away = false;
  private moving = false;

  constructor(config: CharacterConfig) {
    this.scene = config.scene;
    this.sprite = config.sprite;
    this.name = config.name;
    this.isLocal = config.isLocal === true;
    this.isNpc = config.isNpc === true;
    this.direction = config.dir ?? "down";

    this.container = this.scene.add.container(config.x, config.y);
    this.container.setDepth(config.y);

    this.shadow = this.scene.add
      .image(0, -2, "shadow")
      .setOrigin(0.5, 0.5)
      .setAlpha(0.48);
    this.image = this.scene.add
      .image(0, 0, textureKey(this.sprite, this.direction))
      .setOrigin(0.5, FOOT_ORIGIN);

    this.container.add([this.shadow, this.image]);

    this.tagText = this.scene.add
      .text(0, -4, config.name, {
        fontFamily: TAG_FONT,
        fontSize: this.isNpc ? "12px" : "13px",
        fontStyle: this.isLocal ? "600" : "500",
        color: this.isLocal ? "#ffe6a8" : "#f1e7d2",
      })
      .setOrigin(0.5, 1);
    this.tagBg = this.scene.add.graphics();
    this.tagBox = this.scene.add.container(config.x, config.y);
    this.tagBox.add([this.tagBg, this.tagText]);
    this.tagBox.setDepth(TAG_DEPTH);

    this.updateScale(config.y);
    this.drawTag();
  }

  get x(): number {
    return this.container.x;
  }

  get y(): number {
    return this.container.y;
  }

  setPosition(x: number, y: number): void {
    this.container.setPosition(x, y);
    this.container.setDepth(y);
    this.updateScale(y);
    this.tagBox.setPosition(x, y - this.bodyHeight - 10);
    if (this.bubble) {
      this.bubble.setPosition(x, y - this.bodyHeight - 34);
    }
  }

  setDirection(direction: Direction): void {
    if (direction === this.direction) return;
    this.direction = direction;
    const key = textureKey(this.sprite, direction);
    if (this.scene.textures.exists(key)) this.image.setTexture(key);
  }

  setMoving(moving: boolean): void {
    this.moving = moving;
  }

  faceTowards(x: number, y: number): void {
    const dx = x - this.container.x;
    const dy = y - this.container.y;
    if (Math.abs(dx) > Math.abs(dy) * 1.1) {
      this.setDirection(dx < 0 ? "left" : "right");
    } else {
      this.setDirection(dy < 0 ? "up" : "down");
    }
  }

  setAway(away: boolean): void {
    if (this.away === away) return;
    this.away = away;
    this.image.setAlpha(away ? 0.45 : 1);
    this.shadow.setAlpha(away ? 0.24 : 0.48);
    this.tagText.setText(away ? `${this.name} · away` : this.name);
    this.tagBox.setAlpha(away ? 0.6 : 1);
    this.drawTag();
  }

  setTagVisible(visible: boolean): void {
    this.tagBox.setVisible(visible);
  }

  showBubble(text: string, duration = 6500): void {
    if (!this.bubble) this.ensureBubble();
    if (!this.bubble || !this.bubbleText || !this.bubbleBg) return;

    this.bubbleText.setText(text);
    this.bubbleText.setWordWrapWidth(238);
    const width = Math.min(268, this.bubbleText.width + 24);
    const height = this.bubbleText.height + 18;
    this.bubbleBg.clear();
    this.bubbleBg.fillStyle(0xf6ecd9, 0.97);
    this.bubbleBg.fillRoundedRect(-width / 2, -height - 10, width, height, 10);
    this.bubbleBg.fillTriangle(-7, -10, 7, -10, 0, -1);
    this.bubbleBg.lineStyle(1.5, 0x5c4a32, 0.32);
    this.bubbleBg.strokeRoundedRect(-width / 2, -height - 10, width, height, 10);
    this.bubbleText.setPosition(0, -11);

    this.bubble.setPosition(
      this.container.x,
      this.container.y - this.bodyHeight - 34,
    );
    this.bubble.setVisible(true);
    this.bubble.setAlpha(1);
    this.bubble.setScale(0.92);
    this.scene.tweens.add({
      targets: this.bubble,
      scale: 1,
      duration: 150,
      ease: "Back.easeOut",
    });

    this.bubbleTimer?.remove();
    this.bubbleTimer = this.scene.time.delayedCall(duration, () => {
      if (!this.bubble) return;
      this.scene.tweens.add({
        targets: this.bubble,
        alpha: 0,
        y: this.bubble.y - 8,
        duration: 240,
        ease: "Quad.easeIn",
        onComplete: () => this.bubble?.setVisible(false),
      });
    });
  }

  hideBubble(): void {
    this.bubbleTimer?.remove();
    this.bubble?.setVisible(false);
  }

  showEmote(emote: EmoteId): void {
    const label = EMOTE_EMOJI[emote] ?? "✨";
    const text = this.scene.add
      .text(this.container.x, this.container.y - this.bodyHeight - 26, label, {
        fontFamily:
          '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif',
        fontSize: "44px",
      })
      .setOrigin(0.5, 1)
      .setDepth(EMOTE_DEPTH)
      .setAlpha(0);
    this.scene.tweens.add({
      targets: text,
      alpha: { from: 0, to: 1 },
      y: text.y - 18,
      duration: 180,
      ease: "Back.easeOut",
      onComplete: () => {
        this.scene.tweens.add({
          targets: text,
          alpha: 0,
          y: text.y - 44,
          delay: 1300,
          duration: 700,
          ease: "Cubic.easeIn",
          onComplete: () => text.destroy(),
        });
      },
    });
  }

  tick(dt: number, time: number): void {
    const target = this.moving ? 1 : 0;
    if (this.moving) {
      this.walkPhase += dt * 9.2;
      const p = Math.sin(this.walkPhase);
      this.image.y = -Math.abs(p) * 3;
      this.image.rotation = p * 0.016;
      this.image.setScale(this.scale);
    } else {
      this.walkPhase = 0;
      const ease = Math.min(1, dt * 12);
      this.image.y += (0 - this.image.y) * ease;
      this.image.rotation += (0 - this.image.rotation) * ease;
      const breathe = 1 + Math.sin(time * 0.0018 + this.phaseOffset) * 0.004;
      this.image.setScale(this.scale, this.scale * breathe);
    }
    // Keep the tag pinned even while the sprite bobs.
    if (this.bubble?.visible) {
      this.bubble.setPosition(
        this.container.x,
        this.container.y - this.bodyHeight - 34,
      );
    }
    void target;
  }

  destroy(): void {
    this.bubbleTimer?.remove();
    this.bubble?.destroy(true);
    this.tagBox.destroy(true);
    this.container.destroy(true);
  }

  private updateScale(y: number): void {
    this.bodyHeight = bodyHeightForY(y);
    this.scale = scaleForY(y);
    this.image.setScale(this.scale);
    this.shadow.setDisplaySize(this.bodyHeight * 0.58, this.bodyHeight * 0.2);
    this.shadow.setAlpha(this.away ? 0.24 : 0.48);
    this.tagBox?.setPosition(this.container.x, y - this.bodyHeight - 10);
  }

  private drawTag(): void {
    const padX = 9;
    const padY = 4;
    const width = this.tagText.width + padX * 2;
    const height = this.tagText.height + padY * 2;
    this.tagText.setPosition(0, -padY - 1);
    this.tagBg.clear();
    this.tagBg.fillStyle(0x151a16, this.isNpc ? 0.68 : 0.76);
    this.tagBg.fillRoundedRect(-width / 2, -height, width, height, 7);
    this.tagBg.lineStyle(
      1,
      this.isLocal ? 0xd8b46a : 0x9a8051,
      this.isLocal ? 0.95 : this.isNpc ? 0.3 : 0.5,
    );
    this.tagBg.strokeRoundedRect(-width / 2, -height, width, height, 7);
  }

  private ensureBubble(): void {
    this.bubbleText = this.scene.add
      .text(0, -11, "", {
        fontFamily: TAG_FONT,
        fontSize: "14px",
        color: "#241d14",
        align: "center",
        lineSpacing: 2,
        wordWrap: { width: 238, useAdvancedWrap: true },
      })
      .setOrigin(0.5, 1);
    this.bubbleBg = this.scene.add.graphics();
    this.bubble = this.scene.add
      .container(this.container.x, this.container.y - this.bodyHeight - 34)
      .setDepth(BUBBLE_DEPTH)
      .setVisible(false);
    this.bubble.add([this.bubbleBg, this.bubbleText]);
  }
}
