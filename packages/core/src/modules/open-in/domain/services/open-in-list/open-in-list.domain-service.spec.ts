import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import {
  LINUX_CATALOG,
  MACOS_CATALOG,
} from "@repo/core/modules/open-in/domain/open-in/open-in.catalog";
import type {
  OpenInAppItem,
  OpenInAppKind,
  OpenInEntry,
  OpenInItem,
} from "@repo/core/modules/open-in/domain/open-in/open-in.types";
import { OpenInListDomainService } from "@repo/core/modules/open-in/domain/services/open-in-list/open-in-list.domain-service";
import { describe, expect, it } from "vitest";

const ZED = "zed";
const CURSOR = "cursor";
const FINDER = "finder";
const TERMINAL = "terminal";

const TMUX: OpenInEntry = {
  kind: "command",
  id: "c1",
  name: "tmux window",
  command: "tmux new-window -c {path}",
};

function app([id, name, kind]: [string, string, OpenInAppKind]): OpenInAppItem {
  return { id, kind, name, hidden: false };
}

const TMUX_ITEM: OpenInItem = {
  id: "c1",
  kind: "command",
  name: "tmux window",
  command: "tmux new-window -c {path}",
};

describe("OpenInListDomainService", () => {
  const list = new OpenInListDomainService(MACOS_CATALOG);

  describe("merge", () => {
    it("lists the detected apps in the default order while nothing is stored: editors, Finder, terminals", () => {
      expect(list.merge([], [TERMINAL, FINDER, CURSOR, ZED])).toEqual([
        app(["zed", "Zed", "editor"]),
        app(["cursor", "Cursor", "editor"]),
        app(["finder", "Finder", "finder"]),
        app(["terminal", "Terminal", "terminal"]),
      ]);
    });

    it("keeps the stored order and choices, then adds the detected apps it lacks", () => {
      const stored: OpenInEntry[] = [
        TMUX,
        { kind: "app", id: "finder", hidden: true },
        { kind: "app", id: "zed", hidden: false },
      ];

      expect(list.merge(stored, [ZED, FINDER, TERMINAL, CURSOR])).toEqual([
        TMUX_ITEM,
        { ...app(["finder", "Finder", "finder"]), hidden: true },
        app(["zed", "Zed", "editor"]),
        app(["cursor", "Cursor", "editor"]),
        app(["terminal", "Terminal", "terminal"]),
      ]);
    });

    it("leaves out a stored app this device no longer has, and an app outside the catalog", () => {
      const stored: OpenInEntry[] = [
        { kind: "app", id: "zed", hidden: false },
        { kind: "app", id: "sublime", hidden: false },
        { kind: "app", id: "finder", hidden: false },
      ];

      expect(list.merge(stored, [FINDER])).toEqual([
        app(["finder", "Finder", "finder"]),
      ]);
    });

    it("shows what is stored, plus Finder, when the detection failed", () => {
      const stored: OpenInEntry[] = [
        { kind: "app", id: "zed", hidden: false },
        TMUX,
      ];

      expect(list.merge(stored, null)).toEqual([
        app(["zed", "Zed", "editor"]),
        TMUX_ITEM,
        app(["finder", "Finder", "finder"]),
      ]);
    });
  });

  describe("toStored", () => {
    it("keeps the order, the hidden apps and the commands", () => {
      const items: OpenInItem[] = [
        TMUX_ITEM,
        { ...app(["finder", "Finder", "finder"]), hidden: true },
      ];

      expect(list.toStored(items, [])).toEqual([
        TMUX,
        { kind: "app", id: "finder", hidden: true },
      ]);
    });

    it("takes the name and the kind of an app from the catalog", () => {
      expect(list.toStored([app(["zed", "Renamed", "editor"])], [])).toEqual([
        { kind: "app", id: "zed", hidden: false },
      ]);
    });

    it("keeps the stored apps this device no longer has, where they were", () => {
      const stored: OpenInEntry[] = [
        { kind: "app", id: "vscode", hidden: false },
        { kind: "app", id: "finder", hidden: false },
        { kind: "app", id: "ghostty", hidden: true },
      ];

      expect(
        list.toStored([TMUX_ITEM, app(["finder", "Finder", "finder"])], stored),
      ).toEqual([
        { kind: "app", id: "vscode", hidden: false },
        TMUX,
        { kind: "app", id: "ghostty", hidden: true },
        { kind: "app", id: "finder", hidden: false },
      ]);
    });

    it.each([
      ["an id twice", [TMUX_ITEM, TMUX_ITEM]],
      ["an app outside the catalog", [app(["sublime", "Sublime", "editor"])]],
      ["an app under another kind", [app(["finder", "Finder", "editor"])]],
      ["a command named after an app", [{ ...TMUX_ITEM, id: "zed" }]],
    ])("refuses %s", (_case, items) => {
      expect(() => list.toStored(items, [])).toThrow(ArgumentInvalidException);
    });
  });

  describe("targetOf", () => {
    it("finds an app of the catalog by its id, hidden or not, without asking what this device has", () => {
      expect(
        list.targetOf([{ kind: "app", id: "zed", hidden: true }], "zed"),
      ).toEqual({
        id: "zed",
        name: "Zed",
        kind: "editor",
        bundleId: "dev.zed.Zed",
        command: null,
      });
      expect(list.targetOf([], "terminal")).toMatchObject({
        bundleId: "com.apple.Terminal",
      });
    });

    it("finds a custom command in the stored list", () => {
      expect(list.targetOf([TMUX], "c1")).toEqual(TMUX_ITEM);
    });

    it("finds nothing for an id that is neither", () => {
      expect(list.targetOf([TMUX], "sublime")).toBeNull();
    });
  });

  describe("defaultEditor", () => {
    it("is the first editor or custom command that is not hidden", () => {
      expect(
        list.defaultEditor([
          app(["terminal", "Terminal", "terminal"]),
          { ...app(["zed", "Zed", "editor"]), hidden: true },
          app(["finder", "Finder", "finder"]),
          TMUX_ITEM,
          app(["cursor", "Cursor", "editor"]),
        ]),
      ).toEqual(TMUX_ITEM);
      expect(
        list.defaultEditor([app(["cursor", "Cursor", "editor"]), TMUX_ITEM]),
      ).toMatchObject({
        id: "cursor",
        bundleId: "com.todesktop.230313mzl4w4u92",
      });
    });

    it("is Finder when the list has no visible editor", () => {
      expect(
        list.defaultEditor([
          app(["terminal", "Terminal", "terminal"]),
          { ...app(["zed", "Zed", "editor"]), hidden: true },
        ]),
      ).toMatchObject({ id: "finder", bundleId: "com.apple.finder" });
    });
  });
});

describe("OpenInListDomainService on Linux", () => {
  const list = new OpenInListDomainService(LINUX_CATALOG);

  it("lists the detected apps of the Linux catalog, with Files for the file manager", () => {
    expect(list.merge([], ["terminal", "finder", "vscode"])).toEqual([
      app(["vscode", "Visual Studio Code", "editor"]),
      app(["finder", "Files", "finder"]),
      app(["terminal", "Terminal", "terminal"]),
    ]);
  });

  it("falls back on Files when the list has no visible editor", () => {
    expect(list.defaultEditor([])).toMatchObject({
      id: "finder",
      name: "Files",
      command: null,
    });
  });
});
