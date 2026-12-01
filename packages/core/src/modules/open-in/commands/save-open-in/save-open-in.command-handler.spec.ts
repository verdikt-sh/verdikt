import { CommandBus } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { SaveOpenInCommand } from "@repo/core/modules/open-in/commands/save-open-in/save-open-in.command";
import type {
  CustomCommandItem,
  OpenInAppItem,
  OpenInItem,
} from "@repo/core/modules/open-in/domain/open-in/open-in.types";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { bootOpenIn } from "@repo/core/test-utils/open-in-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TMUX: CustomCommandItem = {
  id: "8b0f6e8e-1d1a-4c51-9f6e-2b1d8a1f0c11",
  kind: "command",
  name: "tmux window",
  command: "tmux new-window -c {path}",
};

const FINDER: OpenInAppItem = {
  id: "finder",
  kind: "finder",
  name: "Finder",
  hidden: true,
};

describe("SaveOpenInCommandHandler", () => {
  let module: TestingModule;

  function save(items: OpenInItem[]): Promise<void> {
    return module.get(CommandBus).execute(new SaveOpenInCommand({ items }));
  }

  beforeEach(async () => {
    ({ module } = await bootOpenIn());
  });

  afterEach(async () => {
    await module.close();
  });

  it("stores the list as the Open in preference", async () => {
    await save([TMUX, FINDER]);

    await expect(module.get(PreferenceService).get("openIn")).resolves.toEqual([
      {
        kind: "command",
        id: TMUX.id,
        name: "tmux window",
        command: "tmux new-window -c {path}",
      },
      { kind: "app", id: "finder", hidden: true },
    ]);
  });

  it("keeps a stored app this device no longer shows", async () => {
    await module
      .get(PreferenceService)
      .set("openIn", [{ kind: "app", id: "zed", hidden: false }]);

    await save([FINDER]);

    await expect(module.get(PreferenceService).get("openIn")).resolves.toEqual([
      { kind: "app", id: "zed", hidden: false },
      { kind: "app", id: "finder", hidden: true },
    ]);
  });

  it.each([
    ["an id twice", [TMUX, TMUX]],
    ["an app outside the catalog", [{ ...FINDER, id: "sublime" }]],
    ["an app under another kind", [{ ...FINDER, kind: "editor" as const }]],
    ["a custom command with the id of an app", [{ ...TMUX, id: "zed" }]],
  ])(
    "refuses a list with %s, and keeps what was stored",
    async (_case, items) => {
      await save([FINDER]);

      await expect(save(items)).rejects.toBeInstanceOf(
        ArgumentInvalidException,
      );
      await expect(
        module.get(PreferenceService).get("openIn"),
      ).resolves.toEqual([{ kind: "app", id: "finder", hidden: true }]);
    },
  );
});
