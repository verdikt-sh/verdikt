export function searchFieldIn(content: Element | null): HTMLElement | null {
  const field = content?.querySelector('[role="combobox"]') ?? null;
  return field instanceof HTMLElement ? field : null;
}
