import { keymapOf, listedOn } from "@repo/sdk/electron-bridge";
import { describe, expect, it } from "vitest";

import { shortcutMatches } from "~/features/settings/lib/shortcut-matches";

function found(query: string, platform = "darwin"): string[] {
  const keymap = keymapOf(platform, {});
  return listedOn(platform)
    .filter((shortcut) => shortcutMatches(shortcut, { query, keymap }))
    .map(({ id }) => id);
}

describe("shortcutMatches", () => {
  it("finds a shortcut by its name", () => {
    expect(found("sideb")).toEqual(["toggle-sidebar"]);
    expect(found("")).toHaveLength(listedOn("darwin").length);
    expect(found("rockets")).toEqual([]);
    expect(found("+")).toEqual([]);
  });

  it("finds a shortcut by its keys, as symbols or as words", () => {
    expect(found("⌘K")).toEqual(["command-menu"]);
    expect(found("cmd k")).toEqual(["command-menu"]);
    expect(found("Ctrl+Shift+K", "linux")).toEqual(["command-menu"]);
  });

  it("finds a shortcut by its modifiers in any order", () => {
    for (const query of ["⇧⌘C", "⌘⇧C", "cmd shift c", "Shift+Cmd+C"]) {
      expect(found(query)).toEqual(["copy-contents"]);
    }
    expect(found("shift ctrl k", "linux")).toEqual(["command-menu"]);
    expect(found("⌘⌥")).toContain("copy-path");
    expect(found("⌘⌥")).toEqual(found("⌥⌘"));
  });

  it("finds a run of digits by any digit it holds", () => {
    expect(found("⌘5")).toEqual(["go-to-task"]);
  });
});
