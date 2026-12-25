import { expect, it } from "vitest";

import {
  searchableSettings,
  settingsMatching,
} from "~/features/settings/lib/settings-search";

const SETTINGS = searchableSettings("darwin");

function titles(query: string): string[] {
  return settingsMatching(SETTINGS, query).map(({ title }) => title);
}

it.each([
  ["sound", "Play a sound"],
  ["effort", "Default effort"],
  ["version", "Updates"],
  ["bug claude", "Who writes the issue"],
  ["new task", "New task"],
  ["theme", "Appearance"],
  ["default editor", "Open in"],
  ["invite", "Organization"],
])("finds %s as %s first", (query, title) => {
  expect(titles(query)[0]).toBe(title);
});

it("puts a title that matches before a setting that only means the same", () => {
  const found = titles("claude");

  expect(found[0]).toBe("Claude Code");
  expect(found).toContain("Agents");
});

it("finds nothing for what no setting is about", () => {
  expect(titles("zzgl")).toEqual([]);
});

function shortcutsOn(platform: string) {
  return searchableSettings(platform).filter(
    ({ section, id }) => section === "shortcuts" && id !== "page-shortcuts",
  );
}

it("leaves out the shortcuts the platform does not have", () => {
  expect(shortcutsOn("darwin")).toHaveLength(26);
  expect(shortcutsOn("linux")).toHaveLength(28);
});
