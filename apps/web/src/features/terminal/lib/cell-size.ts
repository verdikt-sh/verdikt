import type { Terminal } from "@xterm/xterm";

type CellSize = { width: number; height: number };

export function screenOf(term: Terminal): HTMLElement | undefined {
  return term.element?.querySelector<HTMLElement>(".xterm-screen") ?? undefined;
}

export function cellSizeOf(term: Terminal): CellSize {
  const screen = screenOf(term);
  return {
    width: (screen?.offsetWidth ?? 0) / term.cols,
    height: (screen?.offsetHeight ?? 0) / term.rows,
  };
}
