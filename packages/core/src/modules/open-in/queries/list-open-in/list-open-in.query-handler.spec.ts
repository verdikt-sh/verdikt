import { CommandBus, QueryBus } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { SaveOpenInCommand } from "@repo/core/modules/open-in/commands/save-open-in/save-open-in.command";
import { ListOpenInQuery } from "@repo/core/modules/open-in/queries/list-open-in/list-open-in.query";
import { bootOpenIn } from "@repo/core/test-utils/open-in-testing";
import { afterEach, describe, expect, it } from "vitest";

const TMUX = {
  id: "8b0f6e8e-1d1a-4c51-9f6e-2b1d8a1f0c11",
  kind: "command" as const,
  name: "tmux window",
  command: "tmux new-window -c {path}",
};

describe("ListOpenInQueryHandler", () => {
  let module: TestingModule;

  async function boot(present: readonly string[] | null): Promise<void> {
    ({ module } = await bootOpenIn({ detected: present }));
  }

  async function names(): Promise<string[]> {
    const { items } = await module.get(QueryBus).execute(new ListOpenInQuery());
    return items.map((item) => item.name);
  }

  afterEach(async () => {
    await module.close();
  });

  it("lists the apps this device has, editors first, while the user changed nothing", async () => {
    await boot(["com.apple.Terminal", "com.apple.finder", "dev.zed.Zed"]);

    await expect(names()).resolves.toEqual(["Zed", "Finder", "Terminal"]);
  });

  it("lists what was saved, in its order", async () => {
    await boot(["com.apple.finder", "dev.zed.Zed"]);
    const { items } = await module.get(QueryBus).execute(new ListOpenInQuery());

    await module
      .get(CommandBus)
      .execute(new SaveOpenInCommand({ items: [TMUX, ...items].toReversed() }));

    await expect(names()).resolves.toEqual(["Finder", "Zed", "tmux window"]);
  });

  it("says the apps were detected when the detection answers", async () => {
    await boot(["com.apple.finder"]);

    await expect(
      module.get(QueryBus).execute(new ListOpenInQuery()),
    ).resolves.toMatchObject({ detected: true });
  });

  it("lists what was saved, plus Finder, and says nothing was detected, when the detection fails", async () => {
    await boot(null);
    await module
      .get(CommandBus)
      .execute(new SaveOpenInCommand({ items: [TMUX] }));

    await expect(names()).resolves.toEqual(["tmux window", "Finder"]);
    await expect(
      module.get(QueryBus).execute(new ListOpenInQuery()),
    ).resolves.toMatchObject({ detected: false });
  });
});
