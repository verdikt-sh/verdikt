const shown = new Map<string, () => void>();

export function focusTerminalOf(place: string): boolean {
  const focus = shown.get(place);
  focus?.();
  return focus !== undefined;
}

export function showTerminalOf(place: string, focus: () => void): () => void {
  shown.set(place, focus);
  return () => {
    if (shown.get(place) === focus) {
      shown.delete(place);
    }
  };
}

export function terminalHasFocus(): boolean {
  const active = document.activeElement;
  return Boolean(active?.closest("[data-terminal-view]"));
}
