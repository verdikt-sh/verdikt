import { type RefObject, useEffectEvent, useLayoutEffect } from "react";

const FIRST_CONTROL =
  "input:not([tabindex='-1']), textarea, [role=radio], button:not([tabindex='-1'])";

function firstControlIn(
  area: HTMLElement | null,
): HTMLElement | null | undefined {
  const first = area?.querySelector<HTMLElement>(FIRST_CONTROL);
  return (
    first
      ?.closest("[role=radiogroup]")
      ?.querySelector<HTMLElement>("[role=radio][aria-checked=true]") ?? first
  );
}

function putCaretAtEnd(field: HTMLElement | null | undefined): void {
  if (
    (field instanceof HTMLInputElement ||
      field instanceof HTMLTextAreaElement) &&
    field.selectionEnd !== null
  ) {
    field.setSelectionRange(field.value.length, field.value.length);
  }
}

export function focusField(id: string): void {
  const field = document.getElementById(id);
  (field?.matches("input, textarea, button") === true
    ? field
    : firstControlIn(field)
  )?.focus();
  putCaretAtEnd(field);
  requestAnimationFrame(() => {
    field?.closest("[data-slot=field]")?.scrollIntoView({ block: "nearest" });
  });
}

export function useFirstFocus(
  {
    known,
    read,
    first: asked,
    idOf,
  }: {
    known: boolean;
    read: boolean;
    first: string | null;
    idOf: (input: string) => string;
  },
  {
    fields,
    launch,
  }: {
    fields: RefObject<HTMLDivElement | null>;
    launch: RefObject<HTMLButtonElement | null>;
  },
): void {
  const focusFirst = useEffectEvent(() => {
    if (asked !== null) {
      focusField(idOf(asked));
      return;
    }
    const first = firstControlIn(fields.current) ?? launch.current;
    first?.focus();
    putCaretAtEnd(first);
  });
  useLayoutEffect(() => {
    if (known) {
      focusFirst();
    }
  }, [known]);
  useLayoutEffect(() => {
    if (read && document.activeElement === document.body) {
      focusFirst();
    }
  }, [read]);
}
