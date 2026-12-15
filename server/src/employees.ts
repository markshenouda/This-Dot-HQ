import type { AvatarAppearance } from "../../shared/avatar";

export interface EmployeeProfile {
  id: string;
  name: string;
  firstName: string;
  /** Day of the month only; null means the supplied calendar has no birthday. */
  birthdayDay: string | null;
  appearance: AvatarAppearance;
  previousAppearance?: Partial<AvatarAppearance>;
}

// Server-only event roster. Do not import this module into the client bundle.
// Includes only employees with photos in the supplied dots archive (December 2026).
// Names and birthday days come from that archive, with organizer corrections noted below.
// Looks are editable approximations of the supplied photos, not exact portraits.
// Unseen trousers and shoes use consistent defaults instead of invented details.
const BASE_APPEARANCE: AvatarAppearance = {
  bodyShape: "a",
  skin: "beige",
  hairColor: "brown",
  hairStyle: "short",
  outfit: "teal",
  glasses: false,
  outfitStyle: "tee",
  bottoms: "trousers",
  bottomColor: "charcoal",
  shoes: "black",
  accessory: "none",
  accessoryColor: "black",
  earrings: false,
  mustache: false,
  facialHair: "none",
};

function employee(
  id: string,
  name: string,
  birthdayDay: string | null,
  appearance: Partial<AvatarAppearance>,
  previousAppearance?: Partial<AvatarAppearance>,
): EmployeeProfile {
  return {
    id,
    name,
    firstName: name,
    birthdayDay,
    appearance: { ...BASE_APPEARANCE, ...appearance },
    previousAppearance,
  };
}

export const EMPLOYEES: readonly EmployeeProfile[] = [
  employee("jan", "Jan", "11", {
    skin: "ivory", hairColor: "darkBrown", hairStyle: "side", outfit: "navy", facialHair: "beard",
  }),
  employee("simone", "Simone", "16", {
    skin: "olive", hairColor: "darkBrown", hairStyle: "quiff", outfit: "black", facialHair: "stubble",
    outfitStyle: "graphicTee", detailColor: "coral",
  }, { hairStyle: "short", outfitStyle: "tee", detailColor: "cream" }),
  employee("dane", "Dane", "11", {
    skin: "fair", hairColor: "lightBrown", hairStyle: "quiff", outfit: "burgundy",
    outfitStyle: "sweater", facialHair: "stubble", bottoms: "jeans", bottomColor: "denim",
  }, { hairStyle: "wavy", outfit: "plum", bottoms: "trousers", bottomColor: "charcoal" }),
  employee("mark", "Mark", "17", {
    skin: "olive", hairColor: "black", hairStyle: "quiff", outfit: "blue", glasses: true,
    outfitStyle: "graphicTee", detailColor: "navy",
  }, { outfit: "gray", outfitStyle: "tee", detailColor: "cream" }),
  // Calendar entry: "LadyLeet Birthday". Tracy's public alias is confirmed at https://ladyleet.com/.
  employee("tracy", "Tracy", "23", {
    skin: "beige", hairColor: "black", hairStyle: "longStraight", outfit: "navy",
    bodyShape: "b", outfitStyle: "polo", detailColor: "navy", bottoms: "skirt",
  }, { bodyShape: "a", outfitStyle: "tee", detailColor: "cream", bottoms: "trousers" }),
  employee("jamie", "Jamie", "16", {
    skin: "fair", hairColor: "lightBrown", hairStyle: "longStraight", outfit: "gray",
    bodyShape: "b", outfitStyle: "sweater", glasses: true, accessory: "headphones",
  }, { bodyShape: "a" }),
  employee("ignacio", "Ignacio", "09", {
    skin: "olive", hairColor: "darkBrown", hairStyle: "curlyLong", outfit: "gray",
    outfitStyle: "overshirt", detailColor: "black", facialHair: "beard",
  }, { outfitStyle: "jacket", detailColor: "cream" }),
  employee("rob", "Rob", "15", {
    skin: "ivory", hairColor: "lightBrown", hairStyle: "crewCut", outfit: "gray",
    outfitStyle: "polo", detailColor: "gray",
  }, { hairStyle: "receding", outfitStyle: "tee", detailColor: "cream" }),
  employee("jesus", "Jesus", "12", {
    skin: "beige", hairColor: "darkBrown", hairStyle: "curlyShort", outfit: "navy",
    glasses: true, accessory: "cap", accessoryColor: "navy",
  }),
  employee("victor", "Victor", "15", {
    skin: "warmBrown", hairColor: "black", hairStyle: "quiff", outfit: "blue", outfitStyle: "buttonDown", detailColor: "white",
  }, { hairStyle: "short", outfitStyle: "sweater", detailColor: "cream" }),
  employee("elliott", "Elliott", "02", {
    skin: "fair", hairColor: "brown", hairStyle: "quiff", outfit: "blue",
    bodyShape: "c", outfitStyle: "buttonDown", detailColor: "white", facialHair: "beard",
  }, { bodyShape: "a", hairStyle: "short", outfitStyle: "sweater", detailColor: "cream" }),
  employee("william", "William", "09", {
    skin: "beige", hairColor: "black", hairStyle: "quiff", outfit: "coral",
    outfitStyle: "graphicTee", detailColor: "white",
  }, { hairStyle: "short", outfitStyle: "tee", detailColor: "cream" }),
  employee("linda", "Linda", "16", {
    skin: "fair", hairColor: "darkBrown", hairStyle: "longStraight", outfit: "white", glasses: true,
    bodyShape: "b", outfitStyle: "graphicTee", detailColor: "plum",
  }, { bodyShape: "a", outfitStyle: "tee", detailColor: "cream" }),
  employee("eva", "Eva", "04", {
    skin: "fair", hairColor: "lightBrown", hairStyle: "longStraight", outfit: "burgundy", glasses: true,
    bodyShape: "b", bottoms: "skirt",
  }, { bodyShape: "a", outfit: "coral", bottoms: "trousers" }),
  employee("luke", "Luke", "05", {
    skin: "fair", hairColor: "brown", hairStyle: "longStraight", outfit: "cream",
    outfitStyle: "overshirt", detailColor: "black", facialHair: "stubble", accessory: "cap", accessoryColor: "black",
  }, { outfitStyle: "jacket", detailColor: "cream" }),
  employee("tyrel", "Tyrel", "09", {
    skin: "fair", hairColor: "auburn", hairStyle: "short", outfit: "olive",
    facialHair: "beard", accessory: "cap", accessoryColor: "coral",
    outfitStyle: "graphicTee", detailColor: "coral",
  }, { outfitStyle: "tee", detailColor: "cream" }),
  employee("brandon", "Brandon", "01", {
    skin: "fair", hairColor: "brown", hairStyle: "quiff", outfit: "black",
    glasses: true, facialHair: "beard",
    bodyShape: "c", outfitStyle: "polo", detailColor: "black",
  }, { bodyShape: "a", hairStyle: "side", outfitStyle: "tee", detailColor: "cream" }),
  employee("coston", "Coston", "09", {
    skin: "ivory", hairColor: "darkBrown", hairStyle: "quiff", outfit: "white",
    outfitStyle: "stripedTee", detailColor: "black",
  }, { outfitStyle: "tee", detailColor: "cream" }),
  employee("jonathan", "Jonathan", "13", {
    skin: "tan", hairColor: "darkBrown", hairStyle: "slickedBack", outfit: "gray",
    glasses: true, facialHair: "longBeard",
  }, { hairStyle: "side" }),
  employee("joaquin", "Joaquin", "17", {
    skin: "olive", hairColor: "black", hairStyle: "quiff", outfit: "black",
    glasses: true, facialHair: "stubble",
    outfitStyle: "graphicTee", detailColor: "white",
  }, { outfitStyle: "tee", detailColor: "cream" }),
  // Daniel's birthday day was supplied directly by the event organizer.
  employee("daniel", "Daniel", "25", {
    skin: "tan", hairColor: "black", hairStyle: "closeShave", outfit: "gray",
    bodyShape: "c", outfitStyle: "jacket", detailColor: "black", facialHair: "goatee",
  }, { bodyShape: "a", hairStyle: "buzz", detailColor: "cream" }),
];
