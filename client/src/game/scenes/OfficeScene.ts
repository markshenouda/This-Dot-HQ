import Phaser from "phaser";
import type { Direction, EmoteId } from "@shared/constants";
import type {
  ChatMessage,
  EmoteEventPayload,
  FxPayload,
  OfficeView,
  PlayerView,
  TaskDonePayload,
  TaskStartedPayload,
} from "@shared/protocol";
import {
  NPCS,
  TALK_RADIUS,
  distance,
  nearestNpc,
  nearestStation,
  slideMove,
  speedForY,
  stationById,
  type NpcDef,
  type StationDef,
} from "@shared/world";
import { useGame } from "../../store";
import { bus } from "../bus";
import { inputState } from "../input";
import { net } from "../net";
import { Character } from "../entities/Character";
import { spriteForPlayer } from "../assets";

interface RemoteEntry {
  char: Character;
  targetX: number;
  targetY: number;
  dir: Direction;
  connected: boolean;
  moving: boolean;
}

interface Interactable {
  kind: "station" | "npc";
  id: string;
  label: string;
  icon: string;
  distance: number;
}

const WATER_GOSSIP = [
  "Did you hear the branch might merge with Stamford?",
  "I heard someone put a stapler in Jell-O. Again.",
  "The microwave has a sign now. A strongly worded one.",
  "There's a birthday cake in the break room. Nobody knows whose.",
  "Dwight measured the parking spaces. With a tape measure.",
  "The thermostat is set to seventy-two. That's a war crime.",
];

const CONFERENCE_LINES = [
  "The conference room is empty. Someone definitely booked it.",
  "A meeting that could have been an email. Naturally.",
  "I think the projector is broken. Or haunted.",
];

const CONFETTI_COLORS = [0xd8b46a, 0x7fa6a1, 0xe7dcc4, 0xa34c45, 0x6b87a8, 0xc7a25a];

export class OfficeScene extends Phaser.Scene {
  private local: Character | null = null;
  private localX = 0;
  private localY = 0;
  private localDir: Direction = "down";
  private localMoving = false;

  private remotes = new Map<string, RemoteEntry>();
  private npcs = new Map<string, Character>();
  private keys!: Record<
    "up" | "down" | "left" | "right" | "upArrow" | "downArrow" | "leftArrow" | "rightArrow",
    Phaser.Input.Keyboard.Key
  >;

  private taskMarker?: Phaser.GameObjects.Container;
  private taskRing?: Phaser.GameObjects.Graphics;
  private taskBadge?: Phaser.GameObjects.Container;
  private taskBadgeText?: Phaser.GameObjects.Text;
  private taskOwnerText?: Phaser.GameObjects.Text;

  private readyDeadline = 0;
  private readyEmitted = false;
  private lastSendAt = 0;
  private lastSentX = 0;
  private lastSentY = 0;
  private lastSentDir: Direction = "down";
  private lastSentMoving = false;

  private lastPromptAt = 0;
  private lastFootstepAt = 0;
  private lastInteractAt = 0;
  private lastAmbientAt = 0;
  private lastTaskMarkerAt = 0;
  private cancelRequestedFor = "";
  private offBus: Array<() => void> = [];

  constructor() {
    super("office");
  }

  create(): void {
    this.cameras.main.setBackgroundColor("#14120e");
    this.add.image(0, 0, "office").setOrigin(0, 0).setDepth(-1000);
    this.add
      .image(1240, 806, "shadow")
      .setDisplaySize(150, 46)
      .setAlpha(0.46)
      .setDepth(799);
    this.add.image(1240, 800, "coffee-cart").setOrigin(0.5, 1).setScale(0.58).setDepth(800);
    this.add.image(0, 0, "vignette").setOrigin(0, 0).setDepth(5000);

    this.createDustMotes();
    this.createNpcs();
    this.createTaskMarker();

    this.keys = this.input.keyboard!.addKeys({
      up: Phaser.Input.Keyboard.KeyCodes.W,
      down: Phaser.Input.Keyboard.KeyCodes.S,
      left: Phaser.Input.Keyboard.KeyCodes.A,
      right: Phaser.Input.Keyboard.KeyCodes.D,
      upArrow: Phaser.Input.Keyboard.KeyCodes.UP,
      downArrow: Phaser.Input.Keyboard.KeyCodes.DOWN,
      leftArrow: Phaser.Input.Keyboard.KeyCodes.LEFT,
      rightArrow: Phaser.Input.Keyboard.KeyCodes.RIGHT,
    }) as typeof this.keys;

    this.input.keyboard!.on("keydown-E", this.tryInteract);
    this.bindBus();

    this.tryCreateLocal();
    this.syncRemotes();
    this.updateTaskMarker(true);

    this.time.addEvent({
      delay: 1400,
      loop: true,
      callback: () => this.spawnCoffeeSteam(),
    });
    this.time.addEvent({
      delay: 27_000,
      loop: true,
      callback: () => this.ambientBark(),
    });

    this.readyDeadline = this.time.now + 1800;
    this.cameras.main.fadeIn(650, 10, 9, 6);

    this.events.once("shutdown", this.cleanup, this);
    this.events.once("destroy", this.cleanup, this);
  }

  update(time: number, delta: number): void {
    const dt = Math.min(0.05, delta / 1000);

    if (!this.local) this.tryCreateLocal();
    if (!this.readyEmitted && (this.local || time > this.readyDeadline)) {
      this.readyEmitted = true;
      bus.emit("ready", undefined);
    }

    this.syncRemotes();
    this.updateLocal(dt, time);
    this.updateNpcs(dt, time);
    this.updateRemotes(dt, time);
    this.updatePrompt(time);
    this.updateTaskMarker(false, time);
  }

  // -------------------------------------------------------------------------
  // Setup
  // -------------------------------------------------------------------------

  private createDustMotes(): void {
    for (let index = 0; index < 34; index += 1) {
      const sunlit = index < 22;
      const x = sunlit
        ? Phaser.Math.Between(40, 780)
        : Phaser.Math.Between(780, 1600);
      const y = Phaser.Math.Between(120, 860);
      const mote = this.add
        .image(x, y, "dust")
        .setDepth(4000)
        .setAlpha(Phaser.Math.FloatBetween(0.04, 0.16))
        .setScale(Phaser.Math.FloatBetween(0.12, 0.42));
      this.tweens.add({
        targets: mote,
        x: x + Phaser.Math.Between(-26, 26),
        y: y - Phaser.Math.Between(20, 76),
        alpha: { from: mote.alpha, to: 0.025 },
        duration: Phaser.Math.Between(6000, 14_000),
        delay: Phaser.Math.Between(0, 6000),
        yoyo: true,
        repeat: -1,
        ease: "Sine.easeInOut",
      });
    }
  }

  private createNpcs(): void {
    for (const npc of NPCS) {
      const character = new Character({
        scene: this,
        sprite: npc.sprite,
        name: npc.name,
        x: npc.x,
        y: npc.y,
        dir: npc.dir,
        isNpc: true,
      });
      this.npcs.set(npc.id, character);
    }
  }

  private createTaskMarker(): void {
    const station = stationById("copier")!;
    const ring = this.add.graphics();
    ring.lineStyle(2, 0xd8b46a, 0.8);
    ring.strokeEllipse(0, 0, 86, 30);
    ring.fillStyle(0xd8b46a, 0.07);
    ring.fillEllipse(0, 0, 86, 30);

    const badge = this.add.container(0, -86);
    const badgeCircle = this.add
      .circle(0, 0, 20, 0x171c17, 0.94)
      .setStrokeStyle(2, 0xd8b46a, 0.9);
    const badgeText = this.add
      .text(0, 0, "!", {
        fontFamily: '"Inter", system-ui, sans-serif',
        fontSize: "21px",
        fontStyle: "700",
        color: "#f7e7bd",
      })
      .setOrigin(0.5);
    const ownerText = this.add
      .text(0, -28, "", {
        fontFamily: '"Inter", system-ui, sans-serif',
        fontSize: "11px",
        fontStyle: "600",
        color: "#f6ecd9",
        backgroundColor: "rgba(20,25,20,0.72)",
        padding: { x: 7, y: 3 },
      })
      .setOrigin(0.5, 1)
      .setVisible(false);
    badge.add([badgeCircle, badgeText, ownerText]);

    const marker = this.add
      .container(station.x, station.y, [ring, badge])
      .setDepth(4000)
      .setVisible(false);

    this.taskRing = ring;
    this.taskBadge = badge;
    this.taskBadgeText = badgeText;
    this.taskOwnerText = ownerText;
    this.taskMarker = marker;

    this.tweens.add({
      targets: badge,
      y: -92,
      duration: 1200,
      yoyo: true,
      repeat: -1,
      ease: "Sine.easeInOut",
    });
    this.tweens.add({
      targets: ring,
      alpha: { from: 0.9, to: 0.35 },
      duration: 1700,
      yoyo: true,
      repeat: -1,
      ease: "Sine.easeInOut",
    });
  }

  // -------------------------------------------------------------------------
  private bindBus(): void {
    this.offBus.push(bus.on("interact", () => this.tryInteract()));

    this.offBus.push(
      bus.on("chat", (message: ChatMessage) => {
        if (message.system) return;
        const character = this.characterForSession(message.sessionId);
        character?.showBubble(message.text);
      }),
    );

    this.offBus.push(
      bus.on("emote", (payload: EmoteEventPayload) => {
        this.characterForSession(payload.id)?.showEmote(payload.emote as EmoteId);
      }),
    );

    this.offBus.push(
      bus.on("fx", (payload: FxPayload) => {
        this.playFx(payload);
      }),
    );

    this.offBus.push(
      bus.on("correction", ({ x, y }) => {
        if (!this.local) return;
        if (distance(this.localX, this.localY, x, y) > 36) {
          this.localX = x;
          this.localY = y;
          this.local.setPosition(x, y);
        }
      }),
    );

    this.offBus.push(
      bus.on("taskStarted", (payload: TaskStartedPayload) => {
        if (payload.byId === net.selfId && this.local) {
          this.local.showBubble("On it. Mostly.", 4500);
        }
        this.updateTaskMarker(true);
      }),
    );

    this.offBus.push(
      bus.on("taskDone", (payload: TaskDonePayload) => {
        this.updateTaskMarker(true);
        const station = stationById("copier")!;
        this.floatText(station.x, station.y - 118, `+$${payload.reward}`, "#f1d17c");
      }),
    );

    this.offBus.push(bus.on("taskCancelled", () => this.updateTaskMarker(true)));

    this.offBus.push(
      bus.on("dayStart", () => {
        this.updateTaskMarker(true);
        this.cameras.main.flash(380, 255, 238, 200, true);
      }),
    );
  }

  // -------------------------------------------------------------------------
  // Local player
  // -------------------------------------------------------------------------

  private tryCreateLocal(): boolean {
    const view = net.latest;
    if (!view) return false;
    const self = view.players.find((player) => player.id === net.selfId);
    if (!self) return false;

    this.local = new Character({
      scene: this,
      sprite: spriteForPlayer(self.preset),
      name: self.name,
      x: self.x,
      y: self.y,
      dir: self.dir,
      isLocal: true,
    });
    this.localX = self.x;
    this.localY = self.y;
    this.localDir = self.dir;
    this.lastSentX = self.x;
    this.lastSentY = self.y;
    this.lastSentDir = self.dir;
    this.lastSentMoving = false;
    this.local.showBubble("Just clocked in.", 2800);
    if (view.phase === "work" && view.task?.status === "open") {
      useGame
        .getState()
        .addToast("Copier's jammed. Follow the ! to the far right when you're ready.", "info");
    }
    return true;
  }

  private updateLocal(dt: number, time: number): void {
    if (!this.local) return;
    const state = useGame.getState();
    const blocked =
      inputState.typing ||
      Boolean(state.payday || state.inviteOpen || state.emoteWheel || state.rosterOpen);

    let ix = 0;
    let iy = 0;
    if (!blocked) {
      if (this.keys.left.isDown || this.keys.leftArrow.isDown) ix -= 1;
      if (this.keys.right.isDown || this.keys.rightArrow.isDown) ix += 1;
      if (this.keys.up.isDown || this.keys.upArrow.isDown) iy -= 1;
      if (this.keys.down.isDown || this.keys.downArrow.isDown) iy += 1;
      ix += inputState.joyX;
      iy += inputState.joyY;
    }

    const inputLength = Math.hypot(ix, iy);
    const moving = inputLength > 0.16;
    if (moving) {
      ix /= inputLength;
      iy /= inputLength;
      const speed = speedForY(this.localY);
      const next = slideMove(
        this.localX,
        this.localY,
        this.localX + ix * speed * dt,
        this.localY + iy * speed * dt,
      );
      this.localX = next.x;
      this.localY = next.y;

      if (Math.abs(ix) > Math.abs(iy) * 1.05) {
        this.localDir = ix < 0 ? "left" : "right";
      } else {
        this.localDir = iy < 0 ? "up" : "down";
      }
    }
    this.localMoving = moving;

    this.local.setPosition(this.localX, this.localY);
    this.local.setDirection(this.localDir);
    this.local.setMoving(moving);
    this.local.tick(dt, time);

    if (moving && time - this.lastFootstepAt > 265) {
      this.lastFootstepAt = time;
      this.spawnDustPuff(
        this.localX + Phaser.Math.Between(-8, 8),
        this.localY + 2,
        0.32,
      );
    }

    this.sendMove(time);

    const working = state.working;
    if (working) {
      const station = stationById("copier")!;
      if (
        distance(this.localX, this.localY, station.x, station.y) >
          station.radius + 34 &&
        this.cancelRequestedFor !== working.taskId
      ) {
        this.cancelRequestedFor = working.taskId;
        net.cancelTask(working.taskId);
      }
    } else {
      this.cancelRequestedFor = "";
    }
  }

  private sendMove(time: number): void {
    if (!this.local) return;
    const moved = distance(this.localX, this.localY, this.lastSentX, this.lastSentY);
    const changed =
      moved > 1.2 ||
      this.localDir !== this.lastSentDir ||
      this.localMoving !== this.lastSentMoving;
    if (!changed || time - this.lastSendAt < 48) return;

    net.sendMove({
      x: Math.round(this.localX * 10) / 10,
      y: Math.round(this.localY * 10) / 10,
      dir: this.localDir,
      moving: this.localMoving,
    });
    this.lastSendAt = time;
    this.lastSentX = this.localX;
    this.lastSentY = this.localY;
    this.lastSentDir = this.localDir;
    this.lastSentMoving = this.localMoving;
  }

  // -------------------------------------------------------------------------
  // Other players
  // -------------------------------------------------------------------------

  private syncRemotes(): void {
    const view = net.latest;
    if (!view) return;
    const seen = new Set<string>();

    for (const player of view.players) {
      if (player.id === net.selfId) continue;
      seen.add(player.id);
      let entry = this.remotes.get(player.id);
      if (!entry) {
        const char = new Character({
          scene: this,
          sprite: spriteForPlayer(player.preset),
          name: player.name,
          x: player.x,
          y: player.y,
          dir: player.dir,
        });
        entry = {
          char,
          targetX: player.x,
          targetY: player.y,
          dir: player.dir,
          connected: player.connected,
          moving: player.moving,
        };
        this.remotes.set(player.id, entry);
      } else {
        entry.targetX = player.x;
        entry.targetY = player.y;
        entry.dir = player.dir;
        entry.moving = player.moving;
        if (entry.connected !== player.connected) {
          entry.connected = player.connected;
          entry.char.setAway(!player.connected);
        }
      }
    }

    for (const [id, entry] of this.remotes) {
      if (seen.has(id)) continue;
      entry.char.destroy();
      this.remotes.delete(id);
    }
  }

  private updateRemotes(dt: number, time: number): void {
    for (const entry of this.remotes.values()) {
      const char = entry.char;
      const dx = entry.targetX - char.x;
      const dy = entry.targetY - char.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 190) {
        char.setPosition(entry.targetX, entry.targetY);
      } else {
        const ease = 1 - Math.exp(-dt * 13);
        char.setPosition(char.x + dx * ease, char.y + dy * ease);
      }
      char.setDirection(entry.dir);
      char.setMoving(entry.moving || dist > 1.4);
      char.tick(dt, time);
    }
  }

  // -------------------------------------------------------------------------
  // NPCs
  // -------------------------------------------------------------------------

  private updateNpcs(dt: number, time: number): void {
    for (const npc of NPCS) {
      const character = this.npcs.get(npc.id);
      if (!character) continue;
      if (
        npc.id !== "pam" &&
        this.local &&
        distance(this.localX, this.localY, npc.x, npc.y) < 230
      ) {
        character.faceTowards(this.localX, this.localY);
      } else {
        character.setDirection(npc.dir);
      }
      character.setMoving(false);
      character.tick(dt, time);
    }
  }

  private ambientBark(): void {
    if (!this.local) return;
    const state = useGame.getState();
    if (state.payday || state.inviteOpen || state.emoteWheel || state.rosterOpen) return;
    const now = performance.now();
    if (now - this.lastAmbientAt < 15_000) return;

    const nearby = NPCS.filter(
      (npc) => distance(this.localX, this.localY, npc.x, npc.y) < 560,
    );
    if (nearby.length === 0) return;
    const npc = Phaser.Utils.Array.GetRandom(nearby);
    const character = this.npcs.get(npc.id);
    if (!character) return;
    this.lastAmbientAt = now;
    character.faceTowards(this.localX, this.localY);
    character.showBubble(Phaser.Utils.Array.GetRandom(npc.barks), 5600);
  }

  // -------------------------------------------------------------------------
  // Interactions
  // -------------------------------------------------------------------------

  private nearestInteractable(): Interactable | null {
    if (!this.local) return null;
    const station = nearestStation(this.localX, this.localY);
    const npc = nearestNpc(this.localX, this.localY);

    const stationChoice: Interactable | null = station
      ? {
          kind: "station",
          id: station.station.id,
          label: this.stationLabel(station.station),
          icon: station.station.icon,
          distance: station.distance,
        }
      : null;
    const npcChoice: Interactable | null = npc
      ? {
          kind: "npc",
          id: npc.npc.id,
          label: `Talk to ${npc.npc.name}`,
          icon: "talk",
          distance: npc.distance,
        }
      : null;

    if (!stationChoice) return npcChoice;
    if (!npcChoice) return stationChoice;
    return stationChoice.distance <= npcChoice.distance ? stationChoice : npcChoice;
  }

  private stationLabel(station: StationDef): string {
    if (station.id !== "copier") return station.label;
    const task = net.latest?.task;
    if (!task) return station.label;
    if (task.status === "active") {
      return task.claimedBy === net.selfId
        ? "Back to the copier"
        : `${task.claimedByName || "Someone"} is on it`;
    }
    if (task.status === "done") return "Copier is fixed";
    return station.label;
  }

  private updatePrompt(time: number): void {
    if (time - this.lastPromptAt < 140) return;
    this.lastPromptAt = time;

    const state = useGame.getState();
    if (
      !this.local ||
      state.payday ||
      state.inviteOpen ||
      state.emoteWheel ||
      state.rosterOpen ||
      state.working
    ) {
      state.setPrompt(null);
      return;
    }

    const target = this.nearestInteractable();
    if (!target) {
      state.setPrompt(null);
      return;
    }
    state.setPrompt({
      id: target.id,
      kind: target.kind,
      label: target.label,
      icon: target.icon,
    });
  }

  private tryInteract = (): void => {
    if (inputState.typing || !this.local) return;
    const state = useGame.getState();
    if (
      state.payday ||
      state.inviteOpen ||
      state.emoteWheel ||
      state.rosterOpen ||
      state.working
    ) {
      return;
    }
    const now = performance.now();
    if (now - this.lastInteractAt < 420) return;
    this.lastInteractAt = now;

    const target = this.nearestInteractable();
    if (!target) return;

    if (target.kind === "npc") {
      this.talkToNpc(target.id);
      return;
    }

    const station = stationById(target.id);
    if (!station) return;
    if (station.network) {
      net.interact(station.id);
    } else {
      this.localInteraction(station.id);
    }
  };

  private talkToNpc(id: string): void {
    const definition = NPCS.find((npc) => npc.id === id);
    const character = this.npcs.get(id);
    if (!definition || !character) return;
    character.faceTowards(this.localX, this.localY);
    character.showBubble(Phaser.Utils.Array.GetRandom(definition.barks), 6200);
  }

  private localInteraction(stationId: string): void {
    if (!this.local) return;
    if (stationId === "water") {
      this.local.showBubble(Phaser.Utils.Array.GetRandom(WATER_GOSSIP), 6000);
      return;
    }
    if (stationId === "reception") {
      this.talkToNpc("pam");
      return;
    }
    if (stationId === "michael-office") {
      this.talkToNpc("michael");
      return;
    }
    if (stationId === "conference") {
      this.local.showBubble(Phaser.Utils.Array.GetRandom(CONFERENCE_LINES), 5200);
      return;
    }
    useGame.getState().addToast("Nothing to see here. Try the copier.", "info");
  }

  // -------------------------------------------------------------------------
  // Task marker
  // -------------------------------------------------------------------------

  private updateTaskMarker(force: boolean, time = 0): void {
    if (!force && time - this.lastTaskMarkerAt < 180) return;
    this.lastTaskMarkerAt = time;
    if (!this.taskMarker) return;

    const view = net.latest;
    const task = view?.task;
    const visible = Boolean(
      view && view.phase === "work" && task && task.status !== "done",
    );
    this.taskMarker.setVisible(visible);
    if (!visible || !task) return;

    this.taskMarker.setPosition(task.x || 1382, task.y || 728);
    const active = task.status === "active";
    if (this.taskBadgeText) this.taskBadgeText.setText(active ? "…" : "!");
    if (this.taskOwnerText) {
      this.taskOwnerText.setVisible(active);
      this.taskOwnerText.setText(active ? task.claimedByName.toUpperCase() : "");
    }
    if (this.taskRing) {
      this.taskRing.setAlpha(active ? 0.45 : 0.85);
    }
  }

  // -------------------------------------------------------------------------
  // Effects
  // -------------------------------------------------------------------------

  private spawnDustPuff(x: number, y: number, alpha = 0.3): void {
    const puff = this.add
      .image(x, y, "dust")
      .setDepth(4100)
      .setScale(Phaser.Math.FloatBetween(0.12, 0.24))
      .setAlpha(alpha);
    this.tweens.add({
      targets: puff,
      x: x + Phaser.Math.Between(-10, 10),
      y: y - Phaser.Math.Between(6, 16),
      alpha: 0,
      scale: 0.34,
      duration: Phaser.Math.Between(420, 760),
      ease: "Sine.easeOut",
      onComplete: () => puff.destroy(),
    });
  }

  private spawnCoffeeSteam(): void {
    const x = 1206 + Phaser.Math.Between(-10, 10);
    const y = 664 + Phaser.Math.Between(-6, 6);
    const puff = this.add
      .image(x, y, "dust")
      .setDepth(3000)
      .setScale(Phaser.Math.FloatBetween(0.16, 0.3))
      .setAlpha(0.13);
    this.tweens.add({
      targets: puff,
      x: x + Phaser.Math.Between(-8, 8),
      y: y - Phaser.Math.Between(24, 44),
      alpha: 0,
      scale: 0.42,
      duration: Phaser.Math.Between(1300, 2200),
      ease: "Sine.easeOut",
      onComplete: () => puff.destroy(),
    });
  }

  private playFx(payload: FxPayload): void {
    if (payload.kind === "coffee") {
      for (let index = 0; index < 6; index += 1) {
        this.time.delayedCall(index * 90, () => {
          const puff = this.add
            .image(payload.x + Phaser.Math.Between(-20, 20), payload.y - 170, "dust")
            .setDepth(3000)
            .setScale(0.2)
            .setAlpha(0.22);
          this.tweens.add({
            targets: puff,
            y: puff.y - Phaser.Math.Between(35, 65),
            alpha: 0,
            scale: 0.5,
            duration: 1500,
            ease: "Sine.easeOut",
            onComplete: () => puff.destroy(),
          });
        });
      }
      return;
    }

    if (payload.kind === "confetti") {
      this.burstConfetti(payload.x, payload.y - 40);
      return;
    }

    if (payload.kind === "fix") {
      for (let index = 0; index < 10; index += 1) {
        const spark = this.add
          .circle(payload.x + Phaser.Math.Between(-20, 20), payload.y - 60, 2.2, 0xf0d28a)
          .setDepth(5400);
        this.tweens.add({
          targets: spark,
          x: spark.x + Phaser.Math.Between(-40, 40),
          y: spark.y - Phaser.Math.Between(20, 70),
          alpha: 0,
          duration: Phaser.Math.Between(320, 700),
          ease: "Cubic.easeOut",
          onComplete: () => spark.destroy(),
        });
      }
      return;
    }

    if (payload.kind === "coin") {
      this.floatText(payload.x, payload.y - 120, "+$", "#f1d17c");
    }
  }

  private burstConfetti(x: number, y: number): void {
    for (let index = 0; index < 30; index += 1) {
      const color = Phaser.Utils.Array.GetRandom(CONFETTI_COLORS);
      const piece = this.add
        .rectangle(
          x + Phaser.Math.Between(-24, 24),
          y + Phaser.Math.Between(-16, 16),
          Phaser.Math.Between(4, 7),
          Phaser.Math.Between(7, 12),
          color,
        )
        .setDepth(5400)
        .setAngle(Phaser.Math.Between(0, 360));
      this.tweens.add({
        targets: piece,
        x: piece.x + Phaser.Math.Between(-130, 130),
        y: piece.y - Phaser.Math.Between(40, 180),
        angle: piece.angle + Phaser.Math.Between(180, 720),
        alpha: 0,
        duration: Phaser.Math.Between(850, 1600),
        ease: "Cubic.easeOut",
        onComplete: () => piece.destroy(),
      });
    }
  }

  private floatText(x: number, y: number, text: string, color: string): void {
    const label = this.add
      .text(x, y, text, {
        fontFamily: '"Inter", system-ui, sans-serif',
        fontSize: "19px",
        fontStyle: "700",
        color,
        stroke: "#18140e",
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setDepth(5450);
    this.tweens.add({
      targets: label,
      y: y - 54,
      alpha: 0,
      duration: 1200,
      ease: "Cubic.easeOut",
      onComplete: () => label.destroy(),
    });
  }

  // -------------------------------------------------------------------------
  private characterForSession(sessionId: string): Character | null {
    if (sessionId === net.selfId) return this.local;
    return this.remotes.get(sessionId)?.char ?? null;
  }

  private cleanup(): void {
    for (const off of this.offBus) off();
    this.offBus = [];
    this.remotes.forEach((entry) => entry.char.destroy());
    this.remotes.clear();
    this.npcs.forEach((character) => character.destroy());
    this.npcs.clear();
    this.local?.destroy();
    this.local = null;
  }
}
