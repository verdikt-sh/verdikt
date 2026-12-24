import { useEffect, useEffectEvent } from "react";

import { hostPlatform } from "~/lib/host";
import { pressesShortcut } from "~/lib/shortcut-keys";

type Layer = "page" | "dialog";

type Press = { confirm: () => boolean; layer: Layer };

const OPEN_DIALOG = "[data-slot=dialog-content][data-state=open]";

const SWALLOWS_ENTER =
  "[role=menu], [role=listbox], [role=radio], button[role=combobox], button[aria-haspopup]";

const dialogs: symbol[] = [];

function mayAct(layer: Layer, own: symbol): boolean {
  return layer === "dialog"
    ? dialogs.at(-1) === own
    : document.querySelector(OPEN_DIALOG) === null;
}

function swallowsEnter(event: Event): boolean {
  return (
    event.target instanceof Element &&
    event.target.closest(SWALLOWS_ENTER) !== null
  );
}

function listen({ confirm, layer }: Press): (() => void) | undefined {
  if (hostPlatform === null) {
    return undefined;
  }
  const platform = hostPlatform;
  const own = Symbol(layer);
  if (layer === "dialog") {
    dialogs.push(own);
  }
  const act = (event: KeyboardEvent): void => {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      !pressesShortcut(event, { id: "confirm", platform }) ||
      !mayAct(layer, own)
    ) {
      return;
    }
    if (event.repeat || confirm()) {
      event.preventDefault();
    }
  };
  const beforeControl = (event: KeyboardEvent): void => {
    if (swallowsEnter(event)) {
      act(event);
    }
  };
  window.addEventListener("keydown", beforeControl, { capture: true });
  window.addEventListener("keydown", act);
  return () => {
    window.removeEventListener("keydown", beforeControl, { capture: true });
    window.removeEventListener("keydown", act);
    if (layer === "dialog") {
      dialogs.splice(dialogs.indexOf(own), 1);
    }
  };
}

function useConfirmOn(
  layer: Layer,
  { onConfirm, active }: { onConfirm: () => void; active: boolean },
): void {
  const confirm = useEffectEvent(() => {
    if (active) {
      onConfirm();
    }
    return active;
  });
  useEffect(() => listen({ confirm: () => confirm(), layer }), [layer]);
}

export function useConfirm(onConfirm: () => void, active: boolean): void {
  useConfirmOn("page", { onConfirm, active });
}

export function useConfirmDialog(onConfirm: () => void, active: boolean): void {
  useConfirmOn("dialog", { onConfirm, active });
}
