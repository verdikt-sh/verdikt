import {
  LINUX_CATALOG,
  MACOS_CATALOG,
} from "@repo/core/modules/open-in/domain/open-in/open-in.catalog";
import { describe, expect, it } from "vitest";

describe("MACOS_CATALOG", () => {
  it("lists the nine apps of the step, each once, with its bundle identifier", () => {
    expect(MACOS_CATALOG.apps.map((app) => [app.name, app.bundleId])).toEqual([
      ["Zed", "dev.zed.Zed"],
      ["Cursor", "com.todesktop.230313mzl4w4u92"],
      ["Visual Studio Code", "com.microsoft.VSCode"],
      ["IntelliJ IDEA", "com.jetbrains.intellij"],
      ["WebStorm", "com.jetbrains.WebStorm"],
      ["Finder", "com.apple.finder"],
      ["Terminal", "com.apple.Terminal"],
      ["iTerm2", "com.googlecode.iterm2"],
      ["Ghostty", "com.mitchellh.ghostty"],
    ]);
    expect(new Set(MACOS_CATALOG.apps.map((app) => app.id)).size).toBe(9);
    expect(MACOS_CATALOG.fileManager.name).toBe("Finder");
  });
});

describe("LINUX_CATALOG", () => {
  it("opens every app but the file manager by a command on the worktree, and no app by a bundle", () => {
    const apps = LINUX_CATALOG.apps.filter((app) => app.kind !== "finder");

    expect(LINUX_CATALOG.apps.map((app) => app.bundleId)).toEqual(
      LINUX_CATALOG.apps.map(() => null),
    );
    expect(apps.map((app) => app.command?.includes("{path}"))).toEqual(
      apps.map(() => true),
    );
    expect(LINUX_CATALOG.fileManager.command).toBeNull();
    expect(new Set(LINUX_CATALOG.apps.map((app) => app.id)).size).toBe(
      LINUX_CATALOG.apps.length,
    );
    expect(LINUX_CATALOG.fileManager.name).toBe("Files");
  });

  it("keeps the ids of the macOS catalog for the apps both have, so a saved list means the same app", () => {
    const linux = new Set(LINUX_CATALOG.apps.map((app) => app.id));
    for (const id of [
      "zed",
      "cursor",
      "vscode",
      "intellij",
      "webstorm",
      "finder",
      "terminal",
      "ghostty",
    ]) {
      expect(linux.has(id)).toBe(true);
    }
  });
});
