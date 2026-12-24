import { useEffect } from "react";

import { noteUserAt } from "~/lib/terminal-focus";

const BESIDE_THE_PAGE = "aside";

const OVER_THE_PAGE = '[role="dialog"], [role="alertdialog"], [role="menu"]';

const MOVING_KEYS = new Set([
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "End",
  "Home",
  "PageDown",
  "PageUp",
  "Tab",
]);

function noteFrom({ target }: Event): void {
  if (
    !(target instanceof Element) ||
    target === document.body ||
    target.closest(OVER_THE_PAGE) !== null
  ) {
    return;
  }
  noteUserAt(
    target.closest(BESIDE_THE_PAGE) === null ? "terminal" : "elsewhere",
  );
}

function noteKey(event: KeyboardEvent): void {
  if (MOVING_KEYS.has(event.key)) {
    noteFrom(event);
  }
}

function noteFrame(): void {
  const active = document.activeElement;
  if (active instanceof HTMLIFrameElement && active.closest(BESIDE_THE_PAGE)) {
    noteUserAt("elsewhere");
  }
}

export function useUserPlace(): void {
  useEffect(() => {
    const listening = new AbortController();
    const { signal } = listening;
    document.addEventListener("pointerdown", noteFrom, {
      capture: true,
      signal,
    });
    document.addEventListener("keydown", noteKey, { capture: true, signal });
    window.addEventListener("blur", noteFrame, { signal });
    return () => {
      listening.abort();
    };
  }, []);
}
