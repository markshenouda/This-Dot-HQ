import { mountForRider } from "../../shared/personalMounts";
import {
  PHOTO_BOOTH,
  isPhotoPose,
  isPhotoReaction,
  type GroupPhoto,
  type PhotoBoothView,
} from "../../shared/photoBooth";
import { distance } from "../../shared/world";
import type { OfficeState, PlayerState } from "./state";

export class PhotoBooth {
  private members: PhotoBoothView["members"] = [];
  private captureAt = 0;

  constructor(
    private readonly office: OfficeState,
    private readonly deliver: (id: string, photo: GroupPhoto) => void,
    private readonly warn: (id: string, text: string) => void,
  ) {}

  get view(): PhotoBoothView {
    return { members: this.members, captureAt: this.captureAt };
  }

  get deadline(): number {
    return this.captureAt;
  }

  private atBooth(id: string, player: PlayerState | undefined): player is PlayerState {
    return Boolean(player?.connected && player.floor === PHOTO_BOOTH.floor && !player.seatId &&
      !player.usingComputer && !player.drinking && !player.eatingUntil && !mountForRider(this.office, id) &&
      distance(player.x, player.y, PHOTO_BOOTH.queueX, PHOTO_BOOTH.queueZ) <= PHOTO_BOOTH.queueRadius + 0.4);
  }

  handle(id: string, input: unknown, now = Date.now()): void {
    if (!input || typeof input !== "object") return;
    const { action, reaction, pose } = input as { action?: unknown; reaction?: unknown; pose?: unknown };
    if (action === "leave") {
      this.release(id);
      return;
    }
    if (!this.atBooth(id, this.office.players.get(id))) {
      if (action === "join") this.warn(id, "Stand near the Photo Booth to join the queue.");
      return;
    }
    const member = this.members.find((entry) => entry.id === id);
    if (action === "join" && !member) {
      if (this.captureAt) this.warn(id, "A picture is underway. Join after the shutter.");
      else if (this.members.length >= PHOTO_BOOTH.capacity) this.warn(id, "The Photo Booth is full.");
      else this.members.push({ id, reaction: "smile", pose: "relaxed" });
    } else if (action === "react" && member && isPhotoReaction(reaction)) {
      member.reaction = reaction;
    } else if (action === "pose" && member && isPhotoPose(pose)) {
      member.pose = pose;
    } else if (action === "capture" && this.members[0]?.id === id && !this.captureAt) {
      this.captureAt = now + PHOTO_BOOTH.countdownMs;
    }
  }

  tick(now: number): void {
    if (!this.members.length) return;
    this.members = this.members.filter(({ id }) => this.atBooth(id, this.office.players.get(id)));
    if (!this.members.length) this.captureAt = 0;
    if (!this.captureAt || now < this.captureAt) return;

    const photo: GroupPhoto = {
      id: `photo-booth-${this.captureAt}`,
      capturedAt: this.captureAt,
      subjects: this.members.flatMap((member) => {
        const player = this.office.players.get(member.id);
        if (!player) return [];
        const { name, preset, appearance } = player;
        return [{ ...member, name, preset, appearance }];
      }),
    };
    this.captureAt = 0;
    for (const { id } of photo.subjects) this.deliver(id, photo);
  }

  release(id: string): void {
    const index = this.members.findIndex((member) => member.id === id);
    if (index < 0) return;
    this.members.splice(index, 1);
    if (!this.members.length) this.captureAt = 0;
  }

  restore(saved: PhotoBoothView | undefined): void {
    this.members = saved?.members.map((member) => ({
      ...member, pose: isPhotoPose(member.pose) ? member.pose : "relaxed",
    })) ?? [];
    this.captureAt = saved?.captureAt ?? 0;
  }
}
