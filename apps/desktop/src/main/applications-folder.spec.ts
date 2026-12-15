import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";

import {
  ApplicationsFolderMove,
  type ApplicationsFolderApp,
  bundleIdOf,
  bundlePathOf,
  isTranslocated,
  type MoveConflict,
} from "./applications-folder.js";

const BETA_ID = "sh.verdikt.desktop.beta";
const STABLE_ID = "sh.verdikt.desktop";
const TRANSLOCATED =
  "/private/var/folders/xy/T/AppTranslocation/4F2A/d/Verdikt Beta.app/Contents/MacOS/Verdikt Beta";

function plist(bundleId: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>Verdikt</string>
  <key>CFBundleIdentifier</key>
  <string>${bundleId}</string>
</dict>
</plist>`;
}

describe("isTranslocated", () => {
  it.each([
    [TRANSLOCATED, true],
    ["/Applications/Verdikt Beta.app/Contents/MacOS/Verdikt Beta", false],
    ["/Users/me/Downloads/Verdikt.app/Contents/MacOS/Verdikt", false],
  ])("%s: %s", (execPath, translocated) => {
    expect(isTranslocated(execPath)).toBe(translocated);
  });
});

describe("bundleIdOf", () => {
  it("reads the bundle identifier of an XML Info.plist", () => {
    expect(bundleIdOf(plist(BETA_ID))).toBe(BETA_ID);
  });

  it("reads none from a binary plist or another file", () => {
    expect(bundleIdOf("bplist00\u0000\u0001")).toBeNull();
  });
});

describe("bundlePathOf", () => {
  it("climbs from the executable to the app bundle", () => {
    expect(bundlePathOf(TRANSLOCATED)).toBe(
      "/private/var/folders/xy/T/AppTranslocation/4F2A/d/Verdikt Beta.app",
    );
  });
});

describe("ApplicationsFolderMove", () => {
  let conflicts: MoveConflict[];
  let moveToApplicationsFolder: Mock<
    ApplicationsFolderApp["moveToApplicationsFolder"]
  >;
  let answers: boolean[];
  let installed: Map<string, string>;
  let warn: Mock<(message: string) => void>;
  let error: Mock<(message: string) => void>;
  let resolutions: boolean[];

  function mover(appId: string | null = BETA_ID): ApplicationsFolderMove {
    return new ApplicationsFolderMove({
      logger: { info: vi.fn(), warn, error },
      appId,
      execPath: TRANSLOCATED,
      app: { moveToApplicationsFolder },
      ask: () => Promise.resolve(answers.shift() ?? false),
      readFile: async (path) => {
        const found = installed.get(path);
        if (found === undefined) {
          throw new Error(`ENOENT: ${path}`);
        }
        return found;
      },
    });
  }

  beforeEach(() => {
    conflicts = [];
    resolutions = [];
    answers = [];
    installed = new Map();
    warn = vi.fn();
    error = vi.fn();
    moveToApplicationsFolder = vi.fn((options) => {
      for (const conflict of conflicts) {
        resolutions.push(options.conflictHandler(conflict));
      }
      return true;
    });
  });

  it("moves the app once the user accepts", async () => {
    answers = [true];

    await mover().offer();

    expect(moveToApplicationsFolder).toHaveBeenCalledOnce();
  });

  it("asks no more in this run once the user says not now", async () => {
    answers = [false, true];
    const moves = mover();

    await moves.offer();
    await moves.offer();

    expect(moveToApplicationsFolder).not.toHaveBeenCalled();
  });

  it("replaces a copy of its own channel's app that the Applications folder holds", async () => {
    installed.set(
      "/Applications/Verdikt Beta.app/Contents/Info.plist",
      plist(BETA_ID),
    );
    conflicts = ["exists"];

    await mover().move();

    expect(resolutions).toEqual([true]);
  });

  it.each<MoveConflict>(["exists", "existsAndRunning"])(
    "never replaces the other channel's app under the same name (%s)",
    async (conflict) => {
      installed.set(
        "/Applications/Verdikt Beta.app/Contents/Info.plist",
        plist(STABLE_ID),
      );
      conflicts = [conflict];

      await mover().move();

      expect(resolutions).toEqual([false]);
      expect(warn).toHaveBeenCalled();
    },
  );

  it("never replaces an app it cannot identify", async () => {
    conflicts = ["exists"];

    await mover().move();

    expect(resolutions).toEqual([false]);
  });

  it("logs a move that fails instead of throwing", async () => {
    moveToApplicationsFolder.mockImplementationOnce(() => {
      throw new Error("copy failed");
    });

    await expect(mover().move()).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledWith(
      "moving the app to the Applications folder failed",
      expect.objectContaining({ err: new Error("copy failed") }),
    );
  });
});
