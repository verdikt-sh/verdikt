import { QueryBus } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { FindAgentQuery } from "@repo/core/modules/agent-provider/queries/find-agent/find-agent.query";
import {
  FakeClaudeCodeAdapter,
  bootAgentProviders,
} from "@repo/core/test-utils/agent-provider-testing";
import { afterEach, describe, expect, it, vi } from "vitest";

describe("FindAgentQueryHandler", () => {
  let module: TestingModule;

  async function boot(claudeCode: FakeClaudeCodeAdapter): Promise<void> {
    module = await bootAgentProviders(claudeCode);
  }

  afterEach(async () => {
    await module.close();
  });

  it("answers the installation it finds", async () => {
    await boot(new FakeClaudeCodeAdapter());

    await expect(
      module.get(QueryBus).execute(new FindAgentQuery({ agent: "claude" })),
    ).resolves.toEqual({
      installation: { path: "/usr/bin/claude", version: "2.4.1" },
    });
  });

  it("answers no installation when Claude Code is not on this device", async () => {
    await boot(new FakeClaudeCodeAdapter([]));

    await expect(
      module.get(QueryBus).execute(new FindAgentQuery({ agent: "claude" })),
    ).resolves.toEqual({ installation: null });
  });

  it("answers for one agent while the program of another still hangs", async () => {
    const hanging = new FakeClaudeCodeAdapter();
    vi.spyOn(hanging, "locate").mockReturnValue(new Promise(() => undefined));
    await boot(hanging);

    await expect(
      module.get(QueryBus).execute(new FindAgentQuery({ agent: "codex" })),
    ).resolves.toEqual({ installation: null });
  });

  it("refuses an agent this app does not have", async () => {
    await boot(new FakeClaudeCodeAdapter());

    await expect(
      module.get(QueryBus).execute(new FindAgentQuery({ agent: "gemini" })),
    ).rejects.toMatchObject({ code: "AGENT.NOT_SET_UP" });
  });
});
