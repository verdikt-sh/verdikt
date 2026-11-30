export function keepsFocusOutside(container: HTMLElement): boolean {
  const active = container.ownerDocument.activeElement;
  if (!(active instanceof HTMLElement) || container.contains(active)) {
    return false;
  }
  if (active.closest('[role="menu"]') !== null) {
    return true;
  }
  return (
    (active instanceof HTMLInputElement ||
      active instanceof HTMLTextAreaElement) &&
    active.closest(".xterm") === null
  );
}
