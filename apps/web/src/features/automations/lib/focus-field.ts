const CONTROL =
  "input:not([tabindex='-1']), textarea, [role=radio], button:not([tabindex='-1']), a[href]";

export function focusField(id: string): void {
  const field = document.getElementById(id);
  const control =
    field?.matches("input, textarea, button") === true
      ? field
      : field?.querySelector<HTMLElement>(CONTROL);
  control?.focus();
  control?.closest("[data-slot=field]")?.scrollIntoView?.({ block: "nearest" });
}
