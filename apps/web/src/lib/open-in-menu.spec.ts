import type { CustomCommandItem, OpenInAppItem } from "@repo/sdk";
import { describe, expect, it } from "vitest";

import { describeMenu, shownItems } from "~/lib/open-in-menu";

const ZED: OpenInAppItem = {
  id: "zed",
  kind: "editor",
  name: "Zed",
  hidden: false,
};
const FINDER: OpenInAppItem = {
  id: "finder",
  kind: "finder",
  name: "Finder",
  hidden: false,
};
const TERMINAL: OpenInAppItem = {
  id: "terminal",
  kind: "terminal",
  name: "Terminal",
  hidden: false,
};
const TMUX: CustomCommandItem = {
  id: "c1",
  kind: "command",
  name: "tmux window",
  command: "tmux new-window -c {path}",
};

describe("shownItems", () => {
  it("keeps the items that are not hidden, custom commands always, in their order", () => {
    expect(
      shownItems([{ ...ZED, hidden: true }, TMUX, FINDER, TERMINAL]),
    ).toEqual([TMUX, FINDER, TERMINAL]);
  });
});

describe("describeMenu", () => {
  it("gives ⌘ O to the first shown item, ⇧ ⌘ O to Finder, and names the first editor", () => {
    expect(describeMenu([ZED, FINDER, TERMINAL])).toEqual({
      editorShortcutId: "zed",
      editorShortcutName: "Zed",
      editorShortcutKind: "editor",
      finderShortcutId: "finder",
      fileManagerName: "Finder",
      defaultEditorId: "zed",
      defaultEditorName: "Zed",
    });
  });

  it("skips hidden items, and makes a custom command the default editor", () => {
    expect(
      describeMenu([{ ...ZED, hidden: true }, TERMINAL, TMUX, FINDER]),
    ).toEqual({
      editorShortcutId: "terminal",
      editorShortcutName: "Terminal",
      editorShortcutKind: "terminal",
      finderShortcutId: "finder",
      fileManagerName: "Finder",
      defaultEditorId: "c1",
      defaultEditorName: "tmux window",
    });
  });

  it("gives Finder ⌘ O alone when it comes first, and names Finder when no editor is shown", () => {
    expect(describeMenu([FINDER, TERMINAL])).toEqual({
      editorShortcutId: "finder",
      editorShortcutName: "Finder",
      editorShortcutKind: "finder",
      finderShortcutId: null,
      fileManagerName: "Finder",
      defaultEditorId: null,
      defaultEditorName: "Finder",
    });
  });

  it("gives no ⌘ O item, name nor kind when nothing is shown", () => {
    expect(describeMenu([{ ...ZED, hidden: true }])).toMatchObject({
      editorShortcutId: null,
      editorShortcutName: null,
      editorShortcutKind: null,
    });
  });

  it("gives Finder no shortcut once it is hidden", () => {
    expect(describeMenu([ZED, { ...FINDER, hidden: true }])).toMatchObject({
      finderShortcutId: null,
    });
  });

  it("names the file manager after the host's item, Files on Linux", () => {
    const files = { ...FINDER, name: "Files" };

    expect(describeMenu([TERMINAL, files])).toMatchObject({
      fileManagerName: "Files",
      defaultEditorName: "Files",
    });
  });
});
