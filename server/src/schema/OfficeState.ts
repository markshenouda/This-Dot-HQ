import { schema, t, type SchemaType } from "@colyseus/schema";

/**
 * Colyseus schema definitions using the modern decorator-free builder API.
 * The exported type aliases are the instance types used by Room generics.
 */

export const AvatarAppearanceState = schema({
  skin: t.string(),
  hairColor: t.string(),
  hairStyle: t.string(),
  outfit: t.string(),
  glasses: t.boolean(),
}, "AvatarAppearanceState");

export const PlayerState = schema(
  {
    name: t.string(),
    preset: t.string(),
    appearance: AvatarAppearanceState,
    floor: t.number(),
    x: t.number(),
    y: t.number(),
    dir: t.string(),
    moving: t.boolean(),
    seatId: t.string(),
    usingComputer: t.boolean(),
    drinking: t.boolean(),
    connected: t.boolean(),
  },
  "PlayerState",
);
export type PlayerState = SchemaType<typeof PlayerState>;

export const BoardNoteState = schema({ id: t.string(), author: t.string(), text: t.string() }, "BoardNoteState");
export const DotAwardState = schema({ title: t.string(), winner: t.string(), detail: t.string() }, "DotAwardState");

export const OfficeState = schema(
  {
    players: t.map(PlayerState),
    board: t.array(BoardNoteState),
    dots: t.array(DotAwardState),
  },
  "OfficeState",
);
export type OfficeState = SchemaType<typeof OfficeState>;
