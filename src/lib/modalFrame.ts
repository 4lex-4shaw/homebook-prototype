/** Phones get a bottom sheet fitted to the visible screen. Wider windows get a centered dialog. */
export const MODAL_DESKTOP_MIN = 700;

export function modalFrame(input: {
  width: number;
  visualHeight: number;
  visualOffsetTop: number;
}): { layout: 'sheet' | 'dialog'; top: number; height: number } {
  if (input.width >= MODAL_DESKTOP_MIN) return { layout: 'dialog', top: 0, height: 0 };
  return {
    layout: 'sheet',
    top: Math.max(0, input.visualOffsetTop),
    height: Math.max(0, input.visualHeight),
  };
}
