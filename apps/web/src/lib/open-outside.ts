const OUTSIDE = /^(?:https?:|mailto:)/i;

export function isOutsideLink(href: string): boolean {
  return OUTSIDE.test(href);
}

export function openOutside(url: string): void {
  window.open(url, "_blank", "noopener");
}
