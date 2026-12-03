export const CRT_WIDTH = 0.344;
export const CRT_HEIGHT = 0.228;

const monitorViewport = window.matchMedia("(min-width: 700px) and (min-height: 520px) and (min-aspect-ratio: 1/1)");
const widthRatio = 0.8;
const heightRatio = 1.03;
const preferredWidth = 920;
const tallViewportRatio = 0.9;

export const monitorLayoutWidth = `min(${widthRatio * 100}vw, ${heightRatio * 100}dvh, max(${preferredWidth}px, ${tallViewportRatio * 100}dvh))`;

export function monitorWidthInPixels(width: number, height: number): number {
  return Math.min(width * widthRatio, height * heightRatio, Math.max(preferredWidth, height * tallViewportRatio));
}

export function canAlignMonitor(): boolean {
  return monitorViewport.matches;
}

export function subscribeMonitorViewport(onChange: () => void): () => void {
  monitorViewport.addEventListener("change", onChange);
  return () => monitorViewport.removeEventListener("change", onChange);
}
