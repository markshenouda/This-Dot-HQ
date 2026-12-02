import { schema, t, type SchemaType } from "@colyseus/schema";

/**
 * Colyseus schema definitions using the modern decorator-free builder API.
 * The exported type aliases are the instance types used by Room generics.
 */

export const PlayerState = schema(
  {
    name: t.string(),
    preset: t.string(),
    floor: t.number(),
    x: t.number(),
    y: t.number(),
    dir: t.string(),
    moving: t.boolean(),
    connected: t.boolean(),
    energy: t.number(),
    earned: t.number(),
    tasksDone: t.number(),
    taskId: t.string(),
  },
  "PlayerState",
);
export type PlayerState = SchemaType<typeof PlayerState>;

export const TaskState = schema(
  {
    id: t.string(),
    status: t.string(),
    claimedBy: t.string(),
    claimedByName: t.string(),
    progress: t.number(),
    x: t.number(),
    y: t.number(),
  },
  "TaskState",
);
export type TaskState = SchemaType<typeof TaskState>;

export const OfficeState = schema(
  {
    players: t.map(PlayerState),
    task: TaskState,
    minutes: t.number(),
    day: t.number(),
    quota: t.number(),
    quotaGoal: t.number(),
    phase: t.string(),
  },
  "OfficeState",
);
export type OfficeState = SchemaType<typeof OfficeState>;
