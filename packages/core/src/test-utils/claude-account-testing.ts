import { CqrsModule } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { ACCOUNT_FOLDER_PORT } from "@repo/core/modules/claude-account/adapters/account-folder/account-folder.port";
import { InMemoryAccountFolderAdapter } from "@repo/core/modules/claude-account/adapters/account-folder/in-memory-account-folder.adapter";
import { CLAUDE_AUTH_PORT } from "@repo/core/modules/claude-account/adapters/claude-auth/claude-auth.port";
import {
  FAKE_SIGN_IN_CODE,
  FakeClaudeAuthAdapter,
} from "@repo/core/modules/claude-account/adapters/claude-auth/fake-claude-auth.adapter";
import { CoreClaudeAccountModule } from "@repo/core/modules/claude-account/claude-account.module";
import type { AccountChoice } from "@repo/core/modules/claude-account/domain/claude-account.types";
import {
  ACCOUNT_CHOICE_SOURCES,
  type AccountChoiceSource,
  type AccountLevel,
  type AccountStart,
  DEFAULT_CHOICE_SOURCE,
} from "@repo/core/modules/claude-account/services/account-resolver/account-choice-source.port";
import { CLAUDE_CODE_PORT } from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.port";
import {
  FAKE_CLAUDE_CODE,
  FakeClaudeCodeAdapter,
} from "@repo/core/modules/claude-code/adapters/claude-code/fake-claude-code.adapter";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/in-memory-database-dialect.adapter";
import type { FakeLoggerAdapter } from "@repo/core/modules/logging/adapters/logger/fake-logger.adapter";
import type { LoggingService } from "@repo/core/modules/logging/logging.service";
import { CoreProcessModule } from "@repo/core/modules/process/process.module";
import { FakeShellEnvironmentAdapter } from "@repo/core/modules/shell-environment/adapters/shell-environment/fake-shell-environment.adapter";
import { SHELL_ENVIRONMENT_PORT } from "@repo/core/modules/shell-environment/adapters/shell-environment/shell-environment.port";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import type { FakeClockAdapter } from "@repo/core/test-utils/fake-adapters";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";

export const SIGN_IN_CODE = FAKE_SIGN_IN_CODE;

export const CLAUDE_CODE_NOT_EXECUTABLE = {
  ...FAKE_CLAUDE_CODE,
  executable: false,
};

export const CLAUDE_ACCOUNT_ROOT = "/verdikt/claude-accounts";

export const CLAUDE_ACCOUNT_HOME = "/home/test";

export interface ShellAtHome {
  home: string;
  logging: LoggingService;
}

export function shellEnvironmentAt({
  home,
  logging,
}: ShellAtHome): ShellEnvironmentService {
  const shell = new FakeShellEnvironmentAdapter();
  shell.launchEnv = { PATH: "/usr/bin", HOME: home };
  return new ShellEnvironmentService(
    shell,
    new CoreConfigService({ VERDIKT_SHELL_ENV: "skip" }),
    logging,
  );
}

export class FakeChoiceSource implements AccountChoiceSource {
  public readonly asked: AccountStart[] = [];

  public constructor(
    public readonly level: AccountLevel,
    private choice: AccountChoice | null = null,
  ) {}

  public answer(choice: AccountChoice | null): void {
    this.choice = choice;
  }

  public choose(start: AccountStart): Promise<AccountChoice | null> {
    this.asked.push(start);
    return Promise.resolve(this.choice);
  }
}

export function choiceSource(
  level: AccountLevel,
  choice: AccountChoice | null = null,
): FakeChoiceSource {
  return new FakeChoiceSource(level, choice);
}

export function choiceSources(sources: readonly AccountChoiceSource[]): {
  provide: symbol;
  useValue: AccountChoiceSource[];
} {
  return {
    provide: ACCOUNT_CHOICE_SOURCES,
    useValue: [...sources, DEFAULT_CHOICE_SOURCE],
  };
}

export interface ClaudeAccountFakes {
  auth: FakeClaudeAuthAdapter;
  folders: InMemoryAccountFolderAdapter;
  overrides: { provide: symbol; useValue: unknown }[];
}

export function claudeAccountFakes(
  sources: readonly AccountChoiceSource[],
): ClaudeAccountFakes {
  const auth = new FakeClaudeAuthAdapter();
  const folders = new InMemoryAccountFolderAdapter({
    root: CLAUDE_ACCOUNT_ROOT,
  });
  return {
    auth,
    folders,
    overrides: [
      choiceSources(sources),
      { provide: CLAUDE_AUTH_PORT, useValue: auth },
      { provide: ACCOUNT_FOLDER_PORT, useValue: folders },
    ],
  };
}

export interface ClaudeAccountBed {
  module: TestingModule;
  folders: InMemoryAccountFolderAdapter;
  auth: FakeClaudeAuthAdapter;
  clock: FakeClockAdapter;
  logger: FakeLoggerAdapter;
  claudeCode: FakeClaudeCodeAdapter;
}

export interface ClaudeAccountBedOptions {
  launchEnv?: Record<string, string>;
  claudeInstalled?: boolean;
  sources?: AccountChoiceSource[];
}

export async function bootClaudeAccounts(
  options: ClaudeAccountBedOptions = {},
): Promise<ClaudeAccountBed> {
  const folders = new InMemoryAccountFolderAdapter({
    root: CLAUDE_ACCOUNT_ROOT,
  });
  const auth = new FakeClaudeAuthAdapter();
  const claudeCode = new FakeClaudeCodeAdapter(
    options.claudeInstalled === false ? [] : [FAKE_CLAUDE_CODE],
  );
  const shell = new FakeShellEnvironmentAdapter();
  shell.launchEnv = {
    PATH: "/usr/bin",
    HOME: CLAUDE_ACCOUNT_HOME,
    ...options.launchEnv,
  };
  const { module, clock, logger } = await createCoreTestingModule({
    dialect: new InMemoryDatabaseDialectAdapter(),
    migrations: sqliteMigrations,
    env: { VERDIKT_HOST_ADAPTERS: "fake", VERDIKT_SHELL_ENV: "skip" },
    imports: [
      CqrsModule.forRoot(),
      CoreProcessModule.forRoot({ watchdogArgs: [] }),
      CoreClaudeAccountModule,
    ],
    overrides: [
      { provide: SHELL_ENVIRONMENT_PORT, useValue: shell },
      { provide: ACCOUNT_FOLDER_PORT, useValue: folders },
      { provide: CLAUDE_AUTH_PORT, useValue: auth },
      { provide: CLAUDE_CODE_PORT, useValue: claudeCode },
      choiceSources(options.sources ?? []),
    ],
  });
  await module.init();
  return { module, folders, auth, clock, logger, claudeCode };
}
