import { OFFICE_FLOOR_IDS, PRESETS } from "@shared/constants";
import { loadOfficeMaterials } from "./three/officeAssets";
import { loadRcCar } from "./three/rcCar";
import { CARD_BACK_URL } from "@shared/cardCatalog";

export interface StartupProgress {
  completed: number;
  total: number;
  label: string;
}

// Four textures, the car, card art, portraits, two interface modules, four
// procedural floors, and the first rendered frame. There are no audio files.
export const STARTUP_STEPS = 4 + 1 + 1 + PRESETS.length + 2 + OFFICE_FLOOR_IDS.length + 1;

async function loadPortrait(preset: string): Promise<void> {
  const image = new Image();
  image.src = `/assets/portraits/player-${preset}.webp`;
  await image.decode();
}

async function loadCardBack(): Promise<void> {
  const image = new Image();
  image.src = CARD_BACK_URL;
  await image.decode();
}

export async function loadStartupAssets(complete: (label: string) => void) {
  const [materials, ...resources] = await Promise.allSettled([
    loadOfficeMaterials(() => complete("Loading office textures…")),
    loadRcCar().then(() => complete("Loading 3D models…")),
    loadCardBack().then(() => complete("Loading activity artwork…")),
    ...PRESETS.map(({ id }) => loadPortrait(id).then(() => complete("Loading portraits…"))),
    import("../ui/AvatarPreview").then(() => complete("Preparing the avatar studio…")),
    import("../ui/solo/SoloGameHud").then(() => complete("Preparing office activities…")),
  ]);
  const failed = [materials, ...resources].find((resource) => resource.status === "rejected");
  if (failed) {
    if (materials.status === "fulfilled") {
      for (const texture of materials.value.allTextures) texture.dispose();
      for (const material of materials.value.allMaterials) material.dispose();
    }
    throw failed.reason;
  }
  if (materials.status !== "fulfilled") throw new Error("Office materials unavailable");
  return materials.value;
}
