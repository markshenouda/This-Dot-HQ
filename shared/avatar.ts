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

export const OUTFIT_STYLES = {
  tee: "T-shirt",
  sweater: "Sweater",
  jacket: "Studio jacket",
  classic: "Shirt & tie",
} as const;

export const BOTTOM_STYLES = { trousers: "Trousers", skirt: "Skirt" } as const;

export const BOTTOM_COLORS = {
  charcoal: { label: "Charcoal", color: 0x343a42 },
  denim: { label: "Denim", color: 0x526c88 },
  sand: { label: "Sand", color: 0xc3ad87 },
  olive: { label: "Olive", color: 0x67735a },
} as const;

export const SHOE_COLORS = {
  espresso: { label: "Espresso", color: 0x3e3632 },
  black: { label: "Black", color: 0x25252b },
  cream: { label: "Cream", color: 0xe2d9c5 },
} as const;

export const ACCESSORIES = { none: "None", headphones: "Headphones", beanie: "Beanie" } as const;

export type HairStyle = keyof typeof HAIR_STYLES;

export interface AvatarAppearance {
  skin: keyof typeof SKIN_TONES;
  hairColor: keyof typeof HAIR_COLORS;
  hairStyle: HairStyle;
  outfit: keyof typeof OUTFIT_COLORS;
  glasses: boolean;
  outfitStyle: keyof typeof OUTFIT_STYLES;
  bottoms: keyof typeof BOTTOM_STYLES;
  bottomColor: keyof typeof BOTTOM_COLORS;
  shoes: keyof typeof SHOE_COLORS;
  accessory: keyof typeof ACCESSORIES;
  earrings: boolean;
  mustache: boolean;
}

function isOption<Key extends string>(options: Record<Key, unknown>, value: unknown): value is Key {
  return typeof value === "string" && Object.hasOwn(options, value);
}

export function readAppearance(value: unknown): AvatarAppearance | null {
  if (!value || typeof value !== "object") return null;
  // Older saved looks and clients keep their original T-shirt and dark trousers.
  const candidate: Record<string, unknown> = {
    outfitStyle: "tee", bottoms: "trousers", bottomColor: "charcoal", shoes: "espresso",
    accessory: "none", earrings: false, mustache: false,
    ...value as Record<string, unknown>,
  };
  const { skin, hairColor, hairStyle, outfit, glasses, outfitStyle, bottoms, bottomColor,
    shoes, accessory, earrings, mustache } = candidate;
  if (!isOption(SKIN_TONES, skin) || !isOption(HAIR_COLORS, hairColor) ||
      !isOption(HAIR_STYLES, hairStyle) || !isOption(OUTFIT_COLORS, outfit) || typeof glasses !== "boolean" ||
      !isOption(OUTFIT_STYLES, outfitStyle) || !isOption(BOTTOM_STYLES, bottoms) ||
      !isOption(BOTTOM_COLORS, bottomColor) || !isOption(SHOE_COLORS, shoes) ||
      !isOption(ACCESSORIES, accessory) || typeof earrings !== "boolean" || typeof mustache !== "boolean") {
    return null;
  }
  return { skin, hairColor, hairStyle, outfit, glasses, outfitStyle, bottoms, bottomColor,
    shoes, accessory, earrings, mustache };
}

export function colorHex(color: number): string {
  return `#${color.toString(16).padStart(6, "0")}`;
}
