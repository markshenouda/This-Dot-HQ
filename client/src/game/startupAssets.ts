import { PRESETS } from "@shared/constants";
import { loadOfficeMaterials } from "./three/officeAssets";

export interface StartupProgress {
  completed: number;
  total: number;
  label: string;
}

// Four textures, portraits, the avatar studio, the starting floor, and the first frame.
export const STARTUP_STEPS = 4 + PRESETS.length + 3;

async function loadPortrait(preset: string): Promise<void> {
  const image = new Image();
  image.src = `/assets/portraits/player-${preset}.webp`;
  await image.decode();
}

export async function loadStartupAssets(complete: (label: string) => void) {
  const [materials, ...resources] = await Promise.allSettled([
    loadOfficeMaterials(() => complete("Loading office textures…")),
    ...PRESETS.map(({ id }) => loadPortrait(id).then(() => complete("Loading portraits…"))),
    import("../ui/AvatarPreview").then(() => complete("Preparing the avatar studio…")),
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
