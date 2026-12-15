import { BOTTOM_COLORS, HAIR_COLORS, isHolidayTop, OUTFIT_COLORS, SHOE_COLORS, SKIN_TONES, type AvatarAppearance, type HairStyle } from "@shared/avatar";

export interface AvatarLook {
  bodyShape?: AvatarAppearance["bodyShape"];
  skin: number;
  hair: number;
  hairStyle: HairStyle;
  shirt: number;
  jacket?: number;
  pants: number;
  accent?: number;
  shoes: number;
  outfitStyle?: AvatarAppearance["outfitStyle"];
  detailColor?: number;
  bottomStyle?: AvatarAppearance["bottoms"];
  shoeStyle?: AvatarAppearance["shoeStyle"];
  glasses?: boolean | "round";
  smile?: boolean;
  crewneck?: boolean;
  mustache?: boolean;
  facialHair?: AvatarAppearance["facialHair"];
  earrings?: boolean;
  skirt?: boolean;
  shortSleeves?: boolean;
  mug?: boolean;
  build?: "slim" | "regular" | "broad";
  accessory?: AvatarAppearance["accessory"];
  accessoryColor?: number;
}

/**
 * Coworker presets. Colors are pulled from the generated portrait art so
 * the 3D avatars and their employee-ID photos feel like the same people.
 */
export const AVATAR_LOOKS: Record<string, AvatarLook> = {
  manager: {
    skin: 0x8a573a,
    hair: 0x241914,
    hairStyle: "curlyShort",
    shirt: 0xf0e4cd,
    jacket: 0x6d2b38,
    pants: 0x2c2b2e,
    accent: 0xd8b46a,
    shoes: 0x1d1916,
    earrings: true,
    build: "regular",
  },
  assistant: {
    skin: 0xb47d55,
    hair: 0x211b17,
    hairStyle: "side",
    shirt: 0x9eb9cf,
    jacket: 0xc99b3f,
    pants: 0xbcaa86,
    accent: 0x2b3e5c,
    shoes: 0x3d2b20,
    glasses: true,
    build: "slim",
  },
  receptionist: {
    skin: 0xe0b08a,
    hair: 0x8a3b21,
    hairStyle: "curlyLong",
    shirt: 0xf1e6d4,
    jacket: 0x2f6d69,
    pants: 0x3a2c28,
    shoes: 0x211a15,
    skirt: true,
    build: "slim",
  },
  sales: {
    skin: 0xb07a58,
    hair: 0x2f211b,
    hairStyle: "wavy",
    shirt: 0x8aa8c4,
    pants: 0x4b4e50,
    accent: 0x2f4260,
    shoes: 0x5a3c2a,
    build: "slim",
  },
  custom: {
    skin: 0xaa7d63,
    hair: 0x221d27,
    hairStyle: "quiff",
    shirt: 0x7394b2,
    pants: 0x343a42,
    shoes: 0x3e3632,
    glasses: "round",
    smile: true,
    crewneck: true,
    shortSleeves: true,
  },
  michael: {
    skin: 0xd7a077,
    hair: 0x3a2a22,
    hairStyle: "short",
    shirt: 0x9db6cc,
    jacket: 0x5b5b5b,
    pants: 0x4b4643,
    accent: 0x6b2940,
    shoes: 0x1f1b18,
    glasses: true,
    mustache: true,
    mug: true,
    build: "regular",
  },
  dwight: {
    skin: 0xd6a277,
    hair: 0x4a3526,
    hairStyle: "side",
    shirt: 0xc99b3f,
    pants: 0x533a2a,
    accent: 0x5c4530,
    shoes: 0x1f1b18,
    glasses: true,
    shortSleeves: true,
    build: "regular",
  },
  pam: {
    skin: 0xe8b98f,
    hair: 0x6b4429,
    hairStyle: "ponytail",
    shirt: 0xf1e7d2,
    jacket: 0xcbb7a0,
    pants: 0x4a3730,
    shoes: 0x2b211b,
    skirt: true,
    build: "slim",
  },
  jim: {
    skin: 0xe0b08a,
    hair: 0x4b3526,
    hairStyle: "wavy",
    shirt: 0x93aec9,
    pants: 0x4b4c4c,
    accent: 0x2f4260,
    shoes: 0x5a3c2a,
    build: "slim",
  },
};

export function lookForPlayer(preset: string, appearance: AvatarAppearance | null): AvatarLook {
  if (!appearance) return AVATAR_LOOKS[preset] ?? AVATAR_LOOKS.manager;
  const style = appearance.outfitStyle ?? "tee";
  const color = OUTFIT_COLORS[appearance.outfit].color;
  const detailColor = OUTFIT_COLORS[appearance.detailColor ?? "cream"].color;
  const layered = style === "jacket" || style === "overshirt" || style === "bomber";
  return {
    ...AVATAR_LOOKS.custom,
    bodyShape: appearance.bodyShape,
    skin: SKIN_TONES[appearance.skin].color,
    hair: HAIR_COLORS[appearance.hairColor].color,
    hairStyle: appearance.hairStyle,
    shirt: layered ? detailColor : color,
    jacket: layered ? color : undefined,
    outfitStyle: style,
    detailColor,
    bottomStyle: appearance.bottoms,
    shoeStyle: appearance.shoeStyle ?? "loafers",
    accent: style === "classic" ? detailColor : undefined,
    crewneck: isHolidayTop(style) || ["tee", "sweater", "hoodie", "bomber", "graphicTee", "stripedTee"].includes(style),
    shortSleeves: ["tee", "polo", "graphicTee", "stripedTee", "spiderwebTee"].includes(style),
    skirt: appearance.bottoms === "skirt",
    pants: BOTTOM_COLORS[appearance.bottomColor ?? "charcoal"].color,
    shoes: SHOE_COLORS[appearance.shoes ?? "espresso"].color,
    glasses: appearance.glasses ? "round" : false,
    accessory: appearance.accessory ?? "none",
    accessoryColor: OUTFIT_COLORS[appearance.accessoryColor ?? appearance.outfit].color,
    earrings: appearance.earrings === true,
    mustache: appearance.mustache === true,
    facialHair: appearance.facialHair ?? (appearance.mustache ? "mustache" : "none"),
  };
}
