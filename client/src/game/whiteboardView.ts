/** Pixels on the wall shared by the camera, painted notes and writing controls. */
export function whiteboardView(viewWidth: number, viewHeight: number, aspect: number) {
  // In portrait, fill the middle of the board instead of shrinking all six notes.
  const height = Math.min(viewHeight * 0.8, Math.max(viewWidth * 0.88 / aspect, viewHeight * 0.65));
  const fullWidth = height * aspect;
  const width = Math.min(viewWidth, fullWidth);
  const columns = Math.min(3, Math.max(1, Math.floor(width / 280)));
  const rows = height >= 435 ? 2 : 1;
  return {
    width, height, fullWidth, columns, rows, page: 0, ready: false,
    header: Math.max(52, height * 0.15),
    footer: Math.max(width < 540 ? 94 : 80, height * 0.18),
  };
}

export type WhiteboardView = ReturnType<typeof whiteboardView>;
