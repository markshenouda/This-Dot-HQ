/** Creature identities and text transcribed from the supplied physical cards.
 * Original printed properties are reference material; Dot Clash rules live in cardGames.ts.
 */
export type CardFamily = "plant" | "fire" | "water" | "electric";
export type CardStage = 0 | 1 | 2;
export type CardId =
  | "dotsprout" | "dotstalk" | "dotcanopy"
  | "dotember" | "dotflare" | "dotwrath"
  | "dotdrop" | "dotcurrent" | "dotmare"
  | "dotling" | "dotmeteor" | "dotterault";

export interface CardDefinition {
  id: CardId;
  name: string;
  family: CardFamily;
  stage: CardStage;
  image: string;
  originalHp: number;
  originalWeakness: { type: string; multiplier: 2 };
  originalResistance: { type: string; reduction: 20 | 30 };
  originalRetreatCost: 1 | 2 | 3;
  originalAbility: { name: string; text: string };
  originalAttack: { name: string; text: string };
  description: string;
}

export const CARD_FAMILIES: readonly CardFamily[] = ["plant", "fire", "water", "electric"];
export const FAMILY_LABELS: Record<CardFamily, string> = {
  plant: "Plant", fire: "Fire", water: "Water", electric: "Electric",
};
export const CARD_BACK_URL = "/cards/generated-v1/card-back.png";
export function cardAssetUrl(id: CardId): string {
  return `/cards/generated-v1/${id}.png`;
}

export const CARD_CATALOG: readonly CardDefinition[] = [
  {
    id: "dotsprout", name: "Dotsprout", family: "plant", stage: 0,
    image: cardAssetUrl("dotsprout"), originalHp: 50,
    originalWeakness: { type: "Fire", multiplier: 2 },
    originalResistance: { type: "Water", reduction: 20 }, originalRetreatCost: 1,
    originalAbility: { name: "Photosynth Boost", text: "When you attach a Grass Energy to this Pokémon, heal 10 damage from it." },
    originalAttack: { name: "Leaf Ping", text: "If you healed any damage this turn, this attack does +20 more damage." },
    description: "Its tiny sprout grows brighter with sunlight, twitching when excited.",
  },
  {
    id: "dotstalk", name: "Dotstalk", family: "plant", stage: 1,
    image: cardAssetUrl("dotstalk"), originalHp: 90,
    originalWeakness: { type: "Fire", multiplier: 2 },
    originalResistance: { type: "Water", reduction: 30 }, originalRetreatCost: 2,
    originalAbility: { name: "Bloom Aura", text: "Your Grass Pokémon’s attacks cost 1 Colorless Energy less (but not less than 1 total)." },
    originalAttack: { name: "Luminous Vine", text: "Your opponent’s Active Pokémon is now Asleep." },
    description: "It spreads radiant roots of light, causing flowers to bloom wherever it floats.",
  },
  {
    id: "dotcanopy", name: "Dotcanopy", family: "plant", stage: 2,
    image: cardAssetUrl("dotcanopy"), originalHp: 180,
    originalWeakness: { type: "Fairy", multiplier: 2 },
    originalResistance: { type: "Water", reduction: 30 }, originalRetreatCost: 3,
    originalAbility: { name: "Root Network", text: "Once per turn, search your deck for a Grass Energy and attach it to one of your benched Pokémon." },
    originalAttack: { name: "Canopy Ascension", text: "Search your deck for any 1 Pokémon and put it into your hand." },
    description: "Ancient forests heed its call, their growth shaping canopy-like wings around it.",
  },
  {
    id: "dotember", name: "Dotember", family: "fire", stage: 0,
    image: cardAssetUrl("dotember"), originalHp: 50,
    originalWeakness: { type: "Water", multiplier: 2 },
    originalResistance: { type: "Grass", reduction: 20 }, originalRetreatCost: 1,
    originalAbility: { name: "Heat Node", text: "As long as this Pokémon is in the Active Spot, your basic Fire Pokémon’s attacks do +10 damage." },
    originalAttack: { name: "Ember Blink", text: "Flip a coin. If heads, prevent all damage done to this Pokémon next turn." },
    description: "A tiny living spark, it flickers excitedly, scattering warm pixel embers.",
  },
  {
    id: "dotflare", name: "Dotflare", family: "fire", stage: 1,
    image: cardAssetUrl("dotflare"), originalHp: 90,
    originalWeakness: { type: "Water", multiplier: 2 },
    originalResistance: { type: "Metal", reduction: 20 }, originalRetreatCost: 2,
    originalAbility: { name: "Radiant Shell", text: "Reduce damage from attacks to this Pokémon by 20." },
    originalAttack: { name: "Inferno Star", text: "Discard 1 Fire Energy. This attack also burns the opponent’s active Pokémon." },
    description: "Its molten core pulses with intense heat, flaring brighter around strong energies.",
  },
  {
    id: "dotwrath", name: "Dotwrath", family: "fire", stage: 2,
    image: cardAssetUrl("dotwrath"), originalHp: 160,
    originalWeakness: { type: "Water", multiplier: 2 },
    originalResistance: { type: "Darkness", reduction: 20 }, originalRetreatCost: 3,
    originalAbility: { name: "Fighting Spirit Core", text: "If this Pokémon has any Fighting Energy attached, it takes 30 less damage from attacks." },
    originalAttack: { name: "Codeburst Impact", text: "If this Pokémon has 3 or more Fire Energy attached, this attack does +40 damage." },
    description: "Forged from living flame, it channels burning fury into explosive power.",
  },
  {
    id: "dotdrop", name: "Dotdrop", family: "water", stage: 0,
    image: cardAssetUrl("dotdrop"), originalHp: 50,
    originalWeakness: { type: "Lightning", multiplier: 2 },
    originalResistance: { type: "Fire", reduction: 20 }, originalRetreatCost: 1,
    originalAbility: { name: "Ripple Guard", text: "If this Pokémon is on your bench, your active Water Pokémon takes 10 less damage from attacks." },
    originalAttack: { name: "Aqua Tap", text: "Search your deck for a Water Energy and attach it to this Pokémon. Then shuffle your deck." },
    description: "Its soft ripples convey emotion; it chatters in tiny wave pulses.",
  },
  {
    id: "dotcurrent", name: "Dotcurrent", family: "water", stage: 1,
    image: cardAssetUrl("dotcurrent"), originalHp: 100,
    originalWeakness: { type: "Lightning", multiplier: 2 },
    originalResistance: { type: "Metal", reduction: 20 }, originalRetreatCost: 2,
    originalAbility: { name: "Stream Charge", text: "When you attach a Water Energy from your hand to this Pokémon, attach one additional Water Energy from your discard pile (once per turn)." },
    originalAttack: { name: "Tidal Circuit", text: "If the opponent is Confused or Paralyzed, this attack does +40 damage." },
    description: "Its body conducts swift currents of energy, glowing as it surges forward.",
  },
  {
    id: "dotmare", name: "Dotmare", family: "water", stage: 2,
    image: cardAssetUrl("dotmare"), originalHp: 170,
    originalWeakness: { type: "Grass", multiplier: 2 },
    originalResistance: { type: "Fire", reduction: 30 }, originalRetreatCost: 3,
    originalAbility: { name: "Mindflow Surge", text: "Once during your turn, you may move 1 Energy from one of your Pokémon to another of your Pokémon." },
    originalAttack: { name: "Oceanic Bind", text: "The opponent’s Active Pokémon can’t retreat during their next turn." },
    description: "It shapes tides with serene psychic waves; calm seas follow its presence.",
  },
  {
    id: "dotling", name: "Dotling", family: "electric", stage: 0,
    image: cardAssetUrl("dotling"), originalHp: 40,
    originalWeakness: { type: "Fighting", multiplier: 2 },
    originalResistance: { type: "Metal", reduction: 30 }, originalRetreatCost: 1,
    originalAbility: { name: "Static", text: "Whenever your opponent’s active Pokémon attacks Dotling, flip a coin. If heads, the attacking Pokémon is now paralyzed." },
    originalAttack: { name: "Spark Bounce", text: "Flip a coin. If heads, switch Dotling with 1 of your benched Pokémon." },
    description: "It stores static in its tiny core and bounces around leaving small sparks behind.",
  },
  {
    id: "dotmeteor", name: "Dotmeteor", family: "electric", stage: 1,
    image: cardAssetUrl("dotmeteor"), originalHp: 90,
    originalWeakness: { type: "Fighting", multiplier: 2 },
    originalResistance: { type: "Psychic", reduction: 30 }, originalRetreatCost: 2,
    originalAbility: { name: "Magnet Pull", text: "Your opponent’s active Metal or Electric Pokémon can’t retreat on their next turn." },
    originalAttack: { name: "Orbital Burst", text: "This attack does 10 damage to one of your opponent’s benched Pokémon." },
    description: "It condenses power into a dense electric core and fires magnetic plasma bursts.",
  },
  {
    id: "dotterault", name: "Dotterault", family: "electric", stage: 2,
    image: cardAssetUrl("dotterault"), originalHp: 160,
    originalWeakness: { type: "Fairy", multiplier: 2 },
    originalResistance: { type: "Metal", reduction: 20 }, originalRetreatCost: 3,
    originalAbility: { name: "Storm Engine", text: "If Electric Terrain is in play, Dotterault’s attacks cost 1 Colorless less, and it can’t be affected by special conditions." },
    originalAttack: { name: "Plasma Vector", text: "This attack never misses and ignores all effects on the opponent’s active Pokémon." },
    description: "A storm-shaping dragon said to be born from a single spark.",
  },
];

export const CARD_BY_ID = Object.fromEntries(
  CARD_CATALOG.map((card) => [card.id, card]),
) as Record<CardId, CardDefinition>;

export function getFamilyCard(family: CardFamily, stage: number): CardDefinition {
  const evolution = Math.max(0, Math.min(2, Math.floor(stage)));
  return CARD_CATALOG.find((card) => card.family === family && card.stage === evolution)!;
}
