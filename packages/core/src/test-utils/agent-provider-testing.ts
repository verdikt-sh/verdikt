import type { DynamicModule, Type } from "@nestjs/common";
import { CqrsModule } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { CoreAgentProviderModule } from "@repo/core/modules/agent-provider/agent-provider.module";
import { CLAUDE_CODE_PORT } from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.port";
import { FakeClaudeCodeAdapter } from "@repo/core/modules/claude-code/adapters/claude-code/fake-claude-code.adapter";
import { CoreProcessModule } from "@repo/core/modules/process/process.module";
import { CoreShellEnvironmentModule } from "@repo/core/modules/shell-environment/shell-environment.module";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/test-utils/fake-adapters";
import { soloServerModules } from "@repo/core/test-utils/server-testing";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";

export {
  FAKE_CLAUDE_CODE,
  FakeClaudeCodeAdapter,
} from "@repo/core/modules/claude-code/adapters/claude-code/fake-claude-code.adapter";

export function agentProviderImports(): (DynamicModule | Type)[] {
  return [
    CqrsModule.forRoot(),
    CoreShellEnvironmentModule,
    CoreProcessModule.forRoot({ watchdogArgs: [] }),
    ...soloServerModules(),
    CoreAgentProviderModule,
  ];
}

export async function bootAgentProviders(
  claudeCode: FakeClaudeCodeAdapter = new FakeClaudeCodeAdapter(),
): Promise<TestingModule> {
  const { module } = await createCoreTestingModule({
    dialect: new InMemoryDatabaseDialectAdapter(),
    migrations: sqliteMigrations,
    env: { VERDIKT_HOST_ADAPTERS: "fake" },
    imports: agentProviderImports(),
    overrides: [{ provide: CLAUDE_CODE_PORT, useValue: claudeCode }],
  });
  await module.init();
  return module;
}
