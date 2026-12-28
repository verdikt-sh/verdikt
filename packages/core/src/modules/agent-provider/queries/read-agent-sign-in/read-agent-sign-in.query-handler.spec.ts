import { QueryBus } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { ReadAgentSignInQuery } from "@repo/core/modules/agent-provider/queries/read-agent-sign-in/read-agent-sign-in.query";
import {
  FakeClaudeCodeAdapter,
  bootAgentProviders,
} from "@repo/core/test-utils/agent-provider-testing";
import { afterEach, describe, expect, it } from "vitest";

describe("ReadAgentSignInQueryHandler", () => {
  let module: TestingModule;

  async function boot(claudeCode: FakeClaudeCodeAdapter): Promise<void> {
    module = await bootAgentProviders(claudeCode);
  }

  afterEach(async () => {
    await module.close();
  });

  it("knows no sign-in of an agent that does not tell it", async () => {
    await boot(new FakeClaudeCodeAdapter());

    await expect(
      module
        .get(QueryBus)
        .execute(new ReadAgentSignInQuery({ agent: "claude" })),
    ).resolves.toEqual({ state: "unknown", command: null });
  });

  it("gives the command that signs in to an agent that tells it", async () => {
    await boot(new FakeClaudeCodeAdapter());

    await expect(
      module
        .get(QueryBus)
        .execute(new ReadAgentSignInQuery({ agent: "codex" })),
    ).resolves.toMatchObject({ command: "codex login" });
  });

  it("refuses an agent this app does not have", async () => {
    await boot(new FakeClaudeCodeAdapter());

    await expect(
      module
        .get(QueryBus)
        .execute(new ReadAgentSignInQuery({ agent: "gemini" })),
    ).rejects.toMatchObject({ code: "AGENT.NOT_SET_UP" });
  });
});
