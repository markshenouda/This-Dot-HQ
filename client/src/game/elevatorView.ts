// The HTML controls sit on the front-facing panel in the 3D cabin. Keep the
// camera and control layout together so they stay aligned when resizing.
export const ELEVATOR_PANEL = { x: 1.12, y: 1.5, z: 0.16, width: 0.8, height: 1.6 };
export const ELEVATOR_VIEW_FOV = 42;

export function elevatorViewLayout(width: number, height: number) {
  const panelHeight = Math.min(720, height * 0.84,
    Math.max(1, width - 32) * ELEVATOR_PANEL.height / ELEVATOR_PANEL.width);
  const scale = panelHeight / ELEVATOR_PANEL.height;
  const visibleWidth = width / scale;
  const cameraX = Math.max(0, ELEVATOR_PANEL.x + ELEVATOR_PANEL.width / 2 + 0.08 - visibleWidth / 2);
  return {
    left: width / 2 + (ELEVATOR_PANEL.x - ELEVATOR_PANEL.width / 2 - cameraX) * scale,
    top: (height - panelHeight) / 2,
    width: ELEVATOR_PANEL.width * scale,
    height: panelHeight,
    cameraX,
    cameraZ: ELEVATOR_PANEL.z + height / (2 * Math.tan(ELEVATOR_VIEW_FOV * Math.PI / 360) * scale),
  };
}
