import { SHORTCUTS } from "@repo/sdk/electron-bridge";
import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { ShortcutsTable } from "~/features/settings/components/shortcuts-table";

function rows(): HTMLElement[] {
  return within(screen.getByRole("list", { name: "Shortcuts" })).getAllByRole(
    "listitem",
  );
}

function row(label: string): HTMLElement {
  const found = rows().find((item) => item.textContent.startsWith(label));
  if (found === undefined) throw new Error(`no row for ${label}`);
  return found;
}

function keysOn(label: string): string[] {
  return within(row(label))
    .getAllByText(/./, { selector: "kbd[data-slot=kbd]" })
    .map((key) => key.textContent);
}

it("lists every shortcut of the registry, in its order", () => {
  render(<ShortcutsTable shortcuts={SHORTCUTS} platform="darwin" />);

  expect(rows()).toHaveLength(18);
  expect(rows()[0]).toHaveTextContent(/^Command menu/);
  expect(rows()[17]).toHaveTextContent(/^Mark as unread/);
});

it("shows each chord one key per key cap, and a run of digits as a range", () => {
  render(<ShortcutsTable shortcuts={SHORTCUTS} platform="darwin" />);

  expect(keysOn("Show or hide the right panel")).toEqual(["⌥", "⌘", "B"]);
  expect(keysOn("Go to task 1 to 9")).toEqual(["⌘", "1–9"]);
  expect(keysOn("Close, or go back")).toEqual(["Esc"]);
  expect(keysOn("Copy the contents of the open file")).toEqual(["⇧", "⌘", "C"]);
  expect(keysOn("Copy the path of the open file")).toEqual(["⌥", "⌘", "C"]);
});

it("shows no keys where the platform is not known", () => {
  render(<ShortcutsTable shortcuts={SHORTCUTS} platform={null} />);

  expect(rows()).toHaveLength(SHORTCUTS.length);
  expect(screen.queryByText("⌘")).not.toBeInTheDocument();
});

it("lists on Linux the terminal's copy and paste, which macOS leaves to its Edit menu", () => {
  render(<ShortcutsTable shortcuts={SHORTCUTS} platform="linux" />);

  expect(rows()).toHaveLength(SHORTCUTS.length);
  expect(keysOn("Command menu")).toEqual(["Ctrl", "Shift", "K"]);
  expect(keysOn("Copy the selection in the terminal")).toEqual([
    "Ctrl",
    "Shift",
    "C",
  ]);
  expect(keysOn("Paste in the terminal")).toEqual(["Ctrl", "Shift", "V"]);
});
