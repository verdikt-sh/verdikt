import type { Locator, Page } from "@playwright/test";

const WAITING = String.raw`, \d.*`;

function escaped(text: string): string {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);
}

export function onOrOff(title: string): RegExp {
  return new RegExp(`^${escaped(title)}(?:, off)?(?:${WAITING})?$`, "u");
}

export function withoutWaiting(name: string): string {
  return name.replace(new RegExp(`${WAITING}$`, "u"), "");
}

export function sidebarTaskRow(page: Page, title: string): Locator {
  return page
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { level: 1, name: onOrOff(title) });
}

export function taskRows(page: Page): Locator {
  return page
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { level: 1 })
    .and(page.locator("[aria-posinset]"));
}
