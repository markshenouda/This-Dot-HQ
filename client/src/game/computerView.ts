import { EQUIPMENT, type Device } from "@shared/serverRoom";

const monitorViewport = window.matchMedia("(min-width: 700px) and (min-height: 520px) and (min-aspect-ratio: 1/1)");
const widthRatio = 0.8;
const preferredWidth = 920;
const tallViewportRatio = 0.9;

// The camera and the interactive surface must use the same physical glass and framing.
function monitor(width: number, height: number, heightRatio: number) {
  return {
    width, height,
    layout: {
      width: `min(${widthRatio * 100}vw, ${heightRatio * 100}dvh, max(${preferredWidth}px, ${tallViewportRatio * 100}dvh))`,
      aspectRatio: width / height,
    },
    widthInPixels(viewWidth: number, viewHeight: number) {
      return Math.min(viewWidth * widthRatio, viewHeight * heightRatio, Math.max(preferredWidth, viewHeight * tallViewportRatio));
    },
  };
}

export const OFFICE_CRT = monitor(0.344, 0.228, 1.03);
export const DOT9_CRT = monitor(0.892, 0.65, 0.93);

// On a narrow phone, frame the top and bottom of the CRT and reflow the
// controls within the visible portion of the glass instead of shrinking them.
const compactHeight = 0.84;
export const COMPACT_DOT9 = {
  ...DOT9_CRT,
  layout: {
    width: `min(100vw, ${compactHeight * 100 * DOT9_CRT.width / DOT9_CRT.height}dvh)`,
    height: `${compactHeight * 100}dvh`,
  },
  widthInPixels(_width: number, height: number) {
    return height * compactHeight * DOT9_CRT.width / DOT9_CRT.height;
  },
};

export function canAlignMonitor(): boolean {
  return monitorViewport.matches;
}

export function subscribeMonitorViewport(onChange: () => void): () => void {
  monitorViewport.addEventListener("change", onChange);
  return () => monitorViewport.removeEventListener("change", onChange);
}

// The interaction surface is the cabinet's existing front display. See ServerRoomScene.
export function fasciaSize(zone: Device["zone"]) {
  if (zone === "core") return { width: 1.036, height: 0.332 };
  if (zone === "power" || zone === "cooling") return { width: 0.931, height: 0.317 };
  return { width: 1.02, height: 0.326 };
}

export const RACK_OFFSET = 0.25;
export function rackView(id: string) {
  const { width, height } = fasciaSize(EQUIPMENT.find(d => d.id === id)!.zone);
  // Frame a portion of the real display on narrow screens, as on the operator desks.
  const size = "min(740px, max(550px, 76dvh), 126dvh)";
  return {
    width, height,
    layout: {
      width: `min(100vw, ${size})`,
      height: `calc(${size} * ${height / width})`,
      transform: `translateY(-${RACK_OFFSET * 100}dvh)`,
    },
    widthInPixels(_w: number, h: number) {
      return Math.min(740, Math.max(550, h * 0.76), h * 1.26);
    },
    offset: RACK_OFFSET,
  };
}

export type MonitorFrame = typeof OFFICE_CRT | typeof COMPACT_DOT9 | ReturnType<typeof rackView>;
