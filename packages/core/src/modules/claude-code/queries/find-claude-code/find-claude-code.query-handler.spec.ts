import { CqrsModule, QueryBus } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { CLAUDE_CODE_PORT } from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.port";
import { FakeClaudeCodeAdapter } from "@repo/core/modules/claude-code/adapters/claude-code/fake-claude-code.adapter";
import { CoreClaudeCodeModule } from "@repo/core/modules/claude-code/claude-code.module";
import { FindClaudeCodeQuery } from "@repo/core/modules/claude-code/queries/find-claude-code/find-claude-code.query";
import { CoreShellEnvironmentModule } from "@repo/core/modules/shell-environment/shell-environment.module";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/test-utils/fake-adapters";
import { afterEach, describe, expect, it } from "vitest";

describe("FindClaudeCodeQueryHandler", () => {
  let module: TestingModule;

  async function boot(claudeCode: FakeClaudeCodeAdapter): Promise<void> {
    ({ module } = await createCoreTestingModule({
      dialect: new InMemoryDatabaseDialectAdapter(),
      env: { VERDIKT_HOST_ADAPTERS: "fake" },
      imports: [
        CqrsModule.forRoot(),
        CoreShellEnvironmentModule,
        CoreClaudeCodeModule,
      ],
      overrides: [{ provide: CLAUDE_CODE_PORT, useValue: claudeCode }],
    }));
    await module.init();
  }

  afterEach(async () => {
    await module.close();
  });

  it("answers the installation it finds", async () => {
    await boot(new FakeClaudeCodeAdapter());

    await expect(
      module.get(QueryBus).execute(new FindClaudeCodeQuery()),
    ).resolves.toEqual({
      installation: {
        agent: "Claude",
        path: "/usr/bin/claude",
        version: "2.4.1",
      },
    });
  });

  it("answers no installation when Claude Code is not on this device", async () => {
    await boot(new FakeClaudeCodeAdapter([]));

    await expect(
      module.get(QueryBus).execute(new FindClaudeCodeQuery()),
    ).resolves.toEqual({ installation: null });
  });
});
