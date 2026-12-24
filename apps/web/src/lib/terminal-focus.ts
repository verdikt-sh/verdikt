type Asked = { place: string; left: boolean };

const shown = new Map<string, () => void>();

let asked: Asked | null = null;

export function askTerminalOf(place: string): void {
  asked = { place, left: false };
}

export function askTerminalAgain(place: string): void {
  if (asked?.place === place) {
    askTerminalOf(place);
  }
}

export function awaitTerminalOf(place: string): () => void {
  if (asked?.place !== place) {
    askTerminalOf(place);
  }
  return () => {
    if (asked?.place === place) {
      asked = null;
    }
  };
}

export function noteUserAt(where: "terminal" | "elsewhere"): void {
  if (asked !== null) {
    asked = { ...asked, left: where === "elsewhere" };
  }
}

export function userLeftTerminalOf(place: string): boolean {
  return asked?.place === place && asked.left;
}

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
