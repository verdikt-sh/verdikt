import type { FileSources } from "@repo/core/modules/account-folder/account-folder.service";
import { GROK_FOLDER_LAYOUT } from "@repo/core/modules/grok-account/domain/grok-folder/grok-folder.catalog";
import { describe, expect, it } from "vitest";

function written(name: string, sources: Partial<FileSources>): string | null {
  const file = GROK_FOLDER_LAYOUT.written.find((one) => one.name === name);
  if (file === undefined) {
    throw new Error("no such written file");
  }
  return file.textOf({ own: null, here: null, ownFolder: null, ...sources });
}

interface Decided {
  trusted: boolean;
  at: number;
}

const decided = (folder: string, { trusted, at }: Decided): string =>
  `[folders."${folder}"]\ntrusted = ${String(trusted)}\ndecided_at = ${String(at)}\n`;

describe("GROK_FOLDER_LAYOUT", () => {
  it("never shares the sign-in between two accounts, and links nothing Grok's sandbox refuses as a link", () => {
    const { links, copies } = GROK_FOLDER_LAYOUT;
    expect([...links, ...copies]).not.toContain("auth.json");
    for (const refused of [
      "config.toml",
      "trusted_folders.toml",
      "sandbox.toml",
      "hooks",
      "hooks-paths",
      "bundled",
      "bundles",
      "disabled-hooks",
    ]) {
      expect(links).not.toContain(refused);
    }
  });

  describe("the trusted folders", () => {
    it("takes what the person decided, and keeps what was decided on the account", () => {
      expect(
        written("trusted_folders.toml", {
          own: decided("/one", { trusted: true, at: 5 }),
          here: decided("/two", { trusted: true, at: 6 }),
        }),
      ).toBe(
        `${decided("/two", { trusted: true, at: 6 })}\n${decided("/one", { trusted: true, at: 5 })}`,
      );
    });

    it("lets the latest decision win, a refusal included", () => {
      expect(
        written("trusted_folders.toml", {
          own: decided("/one", { trusted: false, at: 9 }),
          here: decided("/one", { trusted: true, at: 5 }),
        }),
      ).toBe(decided("/one", { trusted: false, at: 9 }));
      expect(
        written("trusted_folders.toml", {
          own: decided("/one", { trusted: true, at: 5 }),
          here: decided("/one", { trusted: false, at: 9 }),
        }),
      ).toBeNull();
    });

    it("writes nothing when the person decided nothing", () => {
      expect(written("trusted_folders.toml", {})).toBeNull();
    });
  });

  describe("the folders of hooks", () => {
    it("name the person's own folder of hooks and the ones they listed, once each", () => {
      expect(
        written("hooks-paths", {
          own: "/shared\n\n/home/.grok/hooks\n",
          ownFolder: "/home/.grok/hooks",
        }),
      ).toBe("/home/.grok/hooks\n/shared\n");
    });

    it("are emptied once the person has none, and never made for nothing", () => {
      expect(written("hooks-paths", { here: "/shared\n" })).toBe("");
      expect(written("hooks-paths", {})).toBeNull();
    });
  });
});
