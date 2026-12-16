import { type Direction, type FloorId } from "./constants";
import { ELEVATOR, isWalkable } from "./world";

/**
 * All mounts are permanent, owner-only game prizes.
 *
 * Idle position is derived from the shared server clock instead of streamed
 * every tick. That keeps a crowded floor cheap on the wire and lets every
 * client animate the same walk smoothly.
 */
export const PERSONAL_MOUNT_IDS = ["camel", "unicorn", "reindeer"] as const;
export type PersonalMountKind = (typeof PERSONAL_MOUNT_IDS)[number];
export const MOUNT_REWARDS = {
  "camel-crossing": "camel",
  blackout: "unicorn",
  "dance-off": "reindeer",
} as const satisfies Record<string, PersonalMountKind>;
export const PERSONAL_MOUNT_SOURCES = {
  "camel-crossing": "Camel Crossing",
  "dance-off": "the scored Dance-off",
  blackout: "Operation Blackout",
  // Kept so previously earned reindeer restore.
  "scavenger-hunt": "the retired Scavenger Hunt",
} as const;
export type PersonalMountSource = keyof typeof PERSONAL_MOUNT_SOURCES;

export interface PersonalMountState {
  floor: FloorId;
  riderId: string;
  kind: PersonalMountKind;
  source: PersonalMountSource;
  /** Epoch ms when an idle mount hides. Ownership is permanent; recall revives it. */
  activeUntil: number;
  ownerId: string;
  ownerName: string;
  /** Saddle colour sampled from the owner's outfit. */
  saddle: number;
  awardedAt: number;
  mode: "wander" | "called" | "riding";
  /** Centre of the idle pacing loop, in network x/y coordinates. */
  homeX: number;
  homeZ: number;
  wanderRadius: number;
  /** Time offset so mounts do not pace in lockstep. */
  phase: number;
  /** Last known position, used for mounting and as a restore fallback. */
  x: number;
  y: number;
  dir: Direction;
  calledAt: number;
  callUntil: number;
  callFromX: number;
  callFromZ: number;
  callToX: number;
  callToZ: number;
  lastCallAt: number;
}

export interface PersonalMountPose {
  x: number;
  y: number;
  angle: number;
  moving: boolean;
  mode: PersonalMountState["mode"];
}

export type PersonalMountAction =
  | { action: "claim"; kind: "camel"; crossings: number; score: number }
  | { action: "call"; kind: PersonalMountKind };

export const PERSONAL_MOUNT = {
  radius: 0.55,
  speed: 3.4,
  /** Time an idle mount stays visible before hiding. Riding or recalling resets it. */
  activeMs: 120_000,
  callCooldownMs: 15_000,
  callSpeed: 4.2,
  callMinMs: 650,
  callMaxMs: 3_600,
  wanderRadius: 1.1,
  wanderCycleMs: 14_000,
  wanderWalkMs: 10_000,
  interactRadius: 1.8,
} as const;

/** Camel Crossing is the one solo, always-available way to win a personal mount. */
export const CAMEL_CROSSING = {
  /** Reach the water cooler this many times in one run to win a camel. */
  unlockCrossings: 3,
  maxClaimCrossings: 60,
  maxClaimScore: 200_000,
} as const;

export const PERSONAL_MOUNTS = {
  camel: {
    name: "camel",
    icon: "🐪",
    hint: "Cross the office to the cooler three times in Camel Crossing.",
  },
  unicorn: {
    name: "unicorn",
    icon: "🦄",
    hint: "Win a scored Operation Blackout recovery race.",
  },
  reindeer: {
    name: "reindeer",
    icon: "🦌",
    hint: "Win a scored Dance-off hosted by an admin.",
  },
} as const;

export const PERSONAL_MOUNT_SADDLES: Record<PersonalMountKind, number> = {
  camel: 0x316f70,
  unicorn: 0xa78ace,
  reindeer: 0x215646,
};

/** The server stores mounts by owner and kind, while clients receive a list. */
export function mountForRider(
  office: { personalMounts: PersonalMountState[] | Map<string, PersonalMountState> } | null | undefined,
  riderId: string | null,
): PersonalMountState | undefined {
  if (!office?.personalMounts || !riderId) return;
  for (const mount of office.personalMounts.values()) {
    if (mount.riderId === riderId) return mount;
  }
}

export function isPersonalMountKind(value: unknown): value is PersonalMountKind {
  return typeof value === "string" && (PERSONAL_MOUNT_IDS as readonly string[]).includes(value);
}

export function isPersonalMountSource(value: unknown): value is PersonalMountSource {
  return typeof value === "string" && Object.hasOwn(PERSONAL_MOUNT_SOURCES, value);
}

export function personalMountKey(kind: PersonalMountKind, ownerId: string): string {
  return `${kind}:${ownerId}`;
}

export function personalMountLabel(ownerName: string, kind: PersonalMountKind): string {
  return `${ownerName}’s ${kind}`;
}

/** Ridden mounts always count as visible; idle mounts hide on the timer. */
export function isPersonalMountVisible(mount: PersonalMountState | undefined, now: number): boolean {
  return Boolean(mount && (mount.riderId !== "" || mount.activeUntil > now));
}

function directionAngle(direction: Direction): number {
  if (direction === "up") return Math.PI;
  if (direction === "left") return -Math.PI / 2;
  if (direction === "right") return Math.PI / 2;
  return 0;
}

function directionForAngle(angle: number): Direction {
  const sin = Math.sin(angle);
  const cos = Math.cos(angle);
  if (Math.abs(sin) > Math.abs(cos)) return sin > 0 ? "right" : "left";
  return cos > 0 ? "down" : "up";
}

function orbitIsClear(x: number, z: number, radius: number, floor: FloorId): boolean {
  const { radius: mountRadius } = PERSONAL_MOUNT;
  if (!isWalkable(x, z, mountRadius, floor)) return false;
  for (let step = 0; step < 8; step++) {
    const angle = step * Math.PI / 4;
    if (!isWalkable(x + Math.cos(angle) * radius, z + Math.sin(angle) * radius, mountRadius, floor)) {
      return false;
    }
  }
  return true;
}

/**
 * Find a standable centre for a personal mount, shrinking the pacing circle
 * until it clears furniture. Personal mounts never need to path around the
 * office; they simply pace a safe patch.
 */
export function safePersonalMountSpot(
  floor: FloorId,
  x: number,
  z: number,
  preferredRadius: number = PERSONAL_MOUNT.wanderRadius,
): { homeX: number; homeZ: number; wanderRadius: number } {
  const { radius: mountRadius } = PERSONAL_MOUNT;
  const candidates: Array<[number, number]> = [[x, z]];
  for (const distance of [0.45, 0.8, 1.2, 1.6, 2.0]) {
    for (let step = 0; step < 8; step++) {
      const angle = step * Math.PI / 4 + 0.37;
      candidates.push([x + Math.cos(angle) * distance, z + Math.sin(angle) * distance]);
    }
  }
  for (const [cx, cz] of candidates) {
    if (!isWalkable(cx, cz, mountRadius, floor)) continue;
    for (const radius of [preferredRadius, 0.9, 0.7, 0.5, 0.4, 0.28, 0.16, 0]) {
      if (radius === 0 || orbitIsClear(cx, cz, radius, floor)) {
        return { homeX: cx, homeZ: cz, wanderRadius: radius };
      }
    }
  }
  if (isWalkable(ELEVATOR.landingX, ELEVATOR.z, mountRadius, floor)) {
    return { homeX: ELEVATOR.landingX, homeZ: ELEVATOR.z, wanderRadius: 0 };
  }
  return { homeX: x, homeZ: z, wanderRadius: 0 };
}

/** A distinct, validated home pad near the owner's floor elevator. */
export function personalMountHome(
  kind: PersonalMountKind,
  floor: FloorId,
  ownerId: string,
): { homeX: number; homeZ: number; wanderRadius: number } {
  let hash = 2166136261;
  for (const character of `${kind}:${ownerId}`) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619) >>> 0;
  const angle = (hash % 12) / 12 * Math.PI * 2;
  return safePersonalMountSpot(
    floor,
    ELEVATOR.landingX - 1.0 + Math.cos(angle) * 0.55,
    ELEVATOR.z + Math.sin(angle) * 1.0,
  );
}

export function personalMountPose(mount: PersonalMountState, now: number): PersonalMountPose {
  if (mount.mode === "riding") {
    return {
      x: mount.x,
      y: mount.y,
      angle: directionAngle(mount.dir),
      moving: false,
      mode: "riding",
    };
  }

  // An idle mount hides but is still owned. It should not keep pacing while away.
  if (mount.activeUntil <= now) {
    return {
      x: mount.homeX,
      y: mount.homeZ,
      angle: directionAngle(mount.dir),
      moving: false,
      mode: "wander",
    };
  }

  if (mount.mode === "called" && mount.callUntil > mount.calledAt && now < mount.callUntil) {
    const span = mount.callUntil - mount.calledAt;
    const progress = Math.max(0, Math.min(1, (now - mount.calledAt) / span));
    const eased = progress * progress * (3 - 2 * progress);
    const dx = mount.callToX - mount.callFromX;
    const dz = mount.callToZ - mount.callFromZ;
    return {
      x: mount.callFromX + dx * eased,
      y: mount.callFromZ + dz * eased,
      angle: Math.atan2(dx, dz),
      moving: true,
      mode: "called",
    };
  }

  if (mount.wanderRadius < 0.05) {
    return {
      x: mount.homeX,
      y: mount.homeZ,
      angle: directionAngle(mount.dir),
      moving: false,
      mode: "wander",
    };
  }

  const cycle = PERSONAL_MOUNT.wanderCycleMs / 1000;
  const walk = PERSONAL_MOUNT.wanderWalkMs / 1000;
  const local = (now / 1000 + mount.phase) % cycle;
  const progress = local < walk ? local / walk : 1;
  const base = mount.phase * Math.PI * 2;
  const angle = base + progress * Math.PI * 2;
  const x = mount.homeX + Math.cos(angle) * mount.wanderRadius;
  const y = mount.homeZ + Math.sin(angle) * mount.wanderRadius;
  return {
    x,
    y,
    angle: Math.atan2(-Math.sin(angle), Math.cos(angle)),
    moving: local < walk,
    mode: "wander",
  };
}

export function personalMountDirection(mount: PersonalMountState, now: number): Direction {
  return directionForAngle(personalMountPose(mount, now).angle);
}
