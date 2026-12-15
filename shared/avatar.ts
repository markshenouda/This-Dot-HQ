export const BODY_SHAPES = { a: "Shape A", b: "Shape B", c: "Shape C" } as const;
export type BodyShape = keyof typeof BODY_SHAPES;

export const SKIN_TONES = {
  fair: { label: "Fair", color: 0xf6d9c3 },
  ivory: { label: "Ivory", color: 0xf1c6a4 },
  beige: { label: "Beige", color: 0xe0aa82 },
  olive: { label: "Olive", color: 0xc6a17d },
  tan: { label: "Tan", color: 0xc08c62 },
  bronze: { label: "Bronze", color: 0xaa6946 },
  brown: { label: "Brown", color: 0x8a573a },
  warmBrown: { label: "Warm brown", color: 0x754b35 },
  deep: { label: "Deep brown", color: 0x583722 },
} as const;

export const HAIR_COLORS = {
  black: { label: "Black", color: 0x252029 },
  darkBrown: { label: "Dark brown", color: 0x382a24 },
  brown: { label: "Brown", color: 0x553628 },
  lightBrown: { label: "Light brown", color: 0x806044 },
  auburn: { label: "Auburn", color: 0x754332 },
  copper: { label: "Copper", color: 0x9e4d34 },
  blond: { label: "Blond", color: 0xcd9e60 },
  silver: { label: "Silver", color: 0xa6a1a8 },
  white: { label: "White", color: 0xe2ded8 },
} as const;

export const HAIR_STYLES = {
  bald: "Bald",
  buzz: "Buzz cut",
  closeShave: "Close shave",
  crewCut: "Short crop",
  slickedBack: "Brushed back",
  receding: "Receding",
  short: "Short",
  curlyShort: "Short curls",
  curlyLong: "Long curls",
  ponytail: "Ponytail",
  side: "Side part",
  wavy: "Wavy",
  quiff: "Quiff",
  longStraight: "Long straight",
} as const;

export const FACIAL_HAIR_STYLES = {
  none: "None",
  stubble: "Stubble",
  mustache: "Mustache",
  goatee: "Goatee",
  beard: "Beard",
  longBeard: "Long beard",
} as const;

export const OUTFIT_COLORS = {
  teal: { label: "Teal", color: 0x398e89 },
  blue: { label: "Blue", color: 0x628ccc },
  coral: { label: "Coral", color: 0xd96761 },
  gold: { label: "Gold", color: 0xcb9d46 },
  plum: { label: "Plum", color: 0x8d6395 },
  cream: { label: "Cream", color: 0xe7ddc4 },
  white: { label: "White", color: 0xf3f0e9 },
  gray: { label: "Gray", color: 0x727779 },
  black: { label: "Black", color: 0x26282d },
  navy: { label: "Navy", color: 0x2b3b56 },
  olive: { label: "Olive", color: 0x707044 },
  burgundy: { label: "Burgundy", color: 0x803d51 },
  forest: { label: "Forest", color: 0x365e4b },
  rust: { label: "Rust", color: 0xac5a36 },
  lavender: { label: "Lavender", color: 0xaaa0c8 },
} as const;

const EVERYDAY_TOPS = {
  tee: "T-shirt",
  sweater: "Sweater",
  jacket: "Studio jacket",
  classic: "Shirt & tie",
  hoodie: "Hoodie",
  polo: "Polo shirt",
  buttonDown: "Button-down shirt",
  overshirt: "Open overshirt",
  bomber: "Bomber jacket",
  graphicTee: "Graphic tee",
  stripedTee: "Striped tee",
} as const;

export const CHRISTMAS_SWEATERS = {
  snowflakeSweater: "Snowflake sweater",
  reindeerSweater: "Reindeer sweater",
  candyCaneSweater: "Candy cane sweater",
  snowmanSweater: "Snowman sweater",
  gingerbreadSweater: "Gingerbread sweater",
  giftSweater: "Wrapped gift sweater",
} as const;

export const HALLOWEEN_TOPS = {
  pumpkinSweater: "Jack-o’-lantern sweater",
  skeletonShirt: "Skeleton shirt",
  ghostHoodie: "Ghost hoodie",
  batSweater: "Midnight bat sweater",
  spiderwebTee: "Spiderweb tee",
} as const;

const HOLIDAY_TOPS = { ...CHRISTMAS_SWEATERS, ...HALLOWEEN_TOPS } as const;
export const OUTFIT_STYLES = { ...EVERYDAY_TOPS, ...HOLIDAY_TOPS } as const;

export type HolidayTop = keyof typeof HOLIDAY_TOPS;

export function isHolidayTop(style: AvatarAppearance["outfitStyle"] | undefined): style is HolidayTop {
  return style !== undefined && Object.hasOwn(HOLIDAY_TOPS, style);
}

export function isHolidaySweater(style: AvatarAppearance["outfitStyle"] | undefined): boolean {
  return style !== undefined && (Object.hasOwn(CHRISTMAS_SWEATERS, style) || style === "pumpkinSweater" || style === "batSweater");
}

export const BOTTOM_STYLES = {
  trousers: "Trousers", skirt: "Skirt", jeans: "Jeans", joggers: "Joggers", shorts: "Shorts",
} as const;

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

export const SHOE_STYLES = { loafers: "Loafers", sneakers: "Sneakers", boots: "Boots" } as const;

const EVERYDAY_ACCESSORIES = { none: "None", headphones: "Headphones", beanie: "Beanie", cap: "Baseball cap" } as const;
export const HALLOWEEN_HATS = { witchHat: "Witch hat", pumpkinBeanie: "Pumpkin beanie", batCap: "Bat-ear cap" } as const;
export const ACCESSORIES = { ...EVERYDAY_ACCESSORIES, santaHat: "Santa hat", ...HALLOWEEN_HATS } as const;

export type HairStyle = keyof typeof HAIR_STYLES;

export interface AvatarAppearance {
  bodyShape: BodyShape;
  skin: keyof typeof SKIN_TONES;
  hairColor: keyof typeof HAIR_COLORS;
  hairStyle: HairStyle;
  outfit: keyof typeof OUTFIT_COLORS;
  glasses: boolean;
  outfitStyle: keyof typeof OUTFIT_STYLES;
  detailColor?: keyof typeof OUTFIT_COLORS;
  bottoms: keyof typeof BOTTOM_STYLES;
  bottomColor: keyof typeof BOTTOM_COLORS;
  shoes: keyof typeof SHOE_COLORS;
  shoeStyle?: keyof typeof SHOE_STYLES;
  accessory: keyof typeof ACCESSORIES;
  accessoryColor?: keyof typeof OUTFIT_COLORS;
  earrings: boolean;
  facialHair?: keyof typeof FACIAL_HAIR_STYLES;
  /** Kept for saved looks from before facial-hair styles were introduced. */
  mustache: boolean;
}

/** Generate an editable starting look for visitors using the shared access code. */
export function randomAppearance(): AvatarAppearance {
  const pick = <Key extends string>(options: Record<Key, unknown>): Key => {
    const keys = Object.keys(options) as Key[];
    return keys[Math.floor(Math.random() * keys.length)];
  };
  const facialHair = Math.random() < 0.55 ? "none" : pick(FACIAL_HAIR_STYLES);
  return {
    bodyShape: pick(BODY_SHAPES),
    skin: pick(SKIN_TONES),
    hairColor: pick(HAIR_COLORS),
    hairStyle: pick(HAIR_STYLES),
    facialHair,
    mustache: facialHair === "mustache",
    glasses: Math.random() < 0.3,
    earrings: Math.random() < 0.2,
    outfit: pick(OUTFIT_COLORS),
    outfitStyle: pick(EVERYDAY_TOPS),
    detailColor: pick(OUTFIT_COLORS),
    bottoms: pick(BOTTOM_STYLES),
    bottomColor: pick(BOTTOM_COLORS),
    shoes: pick(SHOE_COLORS),
    shoeStyle: pick(SHOE_STYLES),
    accessory: Math.random() < 0.6 ? "none" : pick(EVERYDAY_ACCESSORIES),
    accessoryColor: pick(OUTFIT_COLORS),
  };
}

function isOption<Key extends string>(options: Record<Key, unknown>, value: unknown): value is Key {
  return typeof value === "string" && Object.hasOwn(options, value);
}

export function readAppearance(value: unknown): AvatarAppearance | null {
  if (!value || typeof value !== "object") return null;
  // Older saved looks keep the original proportions and clothing.
  const candidate: Record<string, unknown> = {
    bodyShape: "a", outfitStyle: "tee", bottoms: "trousers", bottomColor: "charcoal", shoes: "espresso",
    accessory: "none", earrings: false, mustache: false,
    ...value as Record<string, unknown>,
  };
  const { bodyShape, skin, hairColor, hairStyle, outfit, glasses, outfitStyle, bottoms, bottomColor,
    shoes, accessory, earrings, mustache } = candidate;
  const facialHair = candidate.facialHair ?? (mustache === true ? "mustache" : "none");
  const accessoryColor = candidate.accessoryColor ?? outfit;
  const detailColor = candidate.detailColor ?? "cream";
  const shoeStyle = candidate.shoeStyle ?? "loafers";
  if (!isOption(BODY_SHAPES, bodyShape) || !isOption(SKIN_TONES, skin) || !isOption(HAIR_COLORS, hairColor) ||
      !isOption(HAIR_STYLES, hairStyle) || !isOption(OUTFIT_COLORS, outfit) || typeof glasses !== "boolean" ||
      !isOption(OUTFIT_STYLES, outfitStyle) || !isOption(BOTTOM_STYLES, bottoms) ||
      !isOption(BOTTOM_COLORS, bottomColor) || !isOption(SHOE_COLORS, shoes) || !isOption(SHOE_STYLES, shoeStyle) ||
      !isOption(OUTFIT_COLORS, detailColor) ||
      !isOption(ACCESSORIES, accessory) || !isOption(OUTFIT_COLORS, accessoryColor) ||
      !isOption(FACIAL_HAIR_STYLES, facialHair) || typeof earrings !== "boolean" || typeof mustache !== "boolean") {
    return null;
  }
  return { bodyShape, skin, hairColor, hairStyle, outfit, glasses, outfitStyle, bottoms, bottomColor,
    shoes, shoeStyle, detailColor, accessory, accessoryColor, earrings, facialHair, mustache: facialHair === "mustache" };
}

export function colorHex(color: number): string {
  return `#${color.toString(16).padStart(6, "0")}`;
}
