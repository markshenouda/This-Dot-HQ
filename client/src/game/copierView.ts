export const COPIER_SCREEN_WIDTH = 0.365;
export const COPIER_SCREEN_HEIGHT = 0.19;

const copierViewport = window.matchMedia("(min-width: 700px) and (min-height: 520px) and (min-aspect-ratio: 1/1)");
const widthRatio = 0.7;
const maxWidth = 1280;

export const copierLayoutWidth = `min(${widthRatio * 100}vw, ${maxWidth}px)`;

export function copierWidthInPixels(width: number): number {
  return Math.min(width * widthRatio, maxWidth);
}

export function canAlignCopier(): boolean {
  return copierViewport.matches;
}

export function subscribeCopierViewport(onChange: () => void): () => void {
  copierViewport.addEventListener("change", onChange);
  return () => copierViewport.removeEventListener("change", onChange);
}
