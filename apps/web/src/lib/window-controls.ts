export const WINDOW_CONTROLS_WIDTH = 84;

export function headerInset(window: {
  platform: string | null;
  fullScreen: boolean;
}): number {
  return window.platform === "darwin" && !window.fullScreen
    ? WINDOW_CONTROLS_WIDTH
    : 0;
}
