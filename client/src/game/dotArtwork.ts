import type { DotId } from "@shared/dots";

export function dotArtwork(id: DotId): string {
  return `${import.meta.env.BASE_URL}dots/${id}.png`;
}
