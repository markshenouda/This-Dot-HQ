export const SKIN_TONES = {
  ivory: { label: "Ivory", color: 0xf1c6a4 },
  beige: { label: "Beige", color: 0xe0aa82 },
  tan: { label: "Tan", color: 0xc08c62 },
  bronze: { label: "Bronze", color: 0xaa6946 },
  brown: { label: "Brown", color: 0x8a573a },
  deep: { label: "Deep brown", color: 0x583722 },
} as const;

export const HAIR_COLORS = {
  black: { label: "Black", color: 0x252029 },
  brown: { label: "Brown", color: 0x553628 },
  copper: { label: "Copper", color: 0x9e4d34 },
  blond: { label: "Blond", color: 0xcd9e60 },
  silver: { label: "Silver", color: 0xa6a1a8 },
} as const;

export const HAIR_STYLES = {
  short: "Short",
  curlyShort: "Short curls",
  curlyLong: "Long curls",
  ponytail: "Ponytail",
  side: "Side part",
  wavy: "Wavy",
  quiff: "Quiff",
} as const;

export const OUTFIT_COLORS = {
  teal: { label: "Teal", color: 0x398e89 },
  blue: { label: "Blue", color: 0x628ccc },
  coral: { label: "Coral", color: 0xd96761 },
  gold: { label: "Gold", color: 0xcb9d46 },
  plum: { label: "Plum", color: 0x8d6395 },
  cream: { label: "Cream", color: 0xe7ddc4 },
} as const;

export type HairStyle = keyof typeof HAIR_STYLES;

export interface AvatarAppearance {
  skin: keyof typeof SKIN_TONES;
  hairColor: keyof typeof HAIR_COLORS;
  hairStyle: HairStyle;
  outfit: keyof typeof OUTFIT_COLORS;
  glasses: boolean;
}

function isOption<Key extends string>(options: Record<Key, unknown>, value: unknown): value is Key {
  return typeof value === "string" && Object.hasOwn(options, value);
}

export function readAppearance(value: unknown): AvatarAppearance | null {
  if (!value || typeof value !== "object") return null;
  const { skin, hairColor, hairStyle, outfit, glasses } = value as Record<string, unknown>;
  if (!isOption(SKIN_TONES, skin) || !isOption(HAIR_COLORS, hairColor) ||
      !isOption(HAIR_STYLES, hairStyle) || !isOption(OUTFIT_COLORS, outfit) || typeof glasses !== "boolean") {
    return null;
  }
  return { skin, hairColor, hairStyle, outfit, glasses };
}

export function colorHex(color: number): string {
  return `#${color.toString(16).padStart(6, "0")}`;
}
