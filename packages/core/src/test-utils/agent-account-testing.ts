import type { INestApplicationContext } from "@nestjs/common";
import { CqrsModule } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import {
  ACCOUNT_PROVIDER_PORT,
  type AccountProviderPort,
} from "@repo/core/modules/agent-account/adapters/account-provider/account-provider.port";
import { FakeAccountProviderAdapter } from "@repo/core/modules/agent-account/adapters/account-provider/fake-account-provider.adapter";
import { CoreAgentAccountModule } from "@repo/core/modules/agent-account/agent-account.module";
import { AgentAccountService } from "@repo/core/modules/agent-account/agent-account.service";
import type { SessionWork } from "@repo/core/modules/agent-account/agent-account.service";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/in-memory-database-dialect.adapter";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { CoreProcessModule } from "@repo/core/modules/process/process.module";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import type { FakeClockAdapter } from "@repo/core/test-utils/fake-adapters";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";

export const ACCOUNT_ORG = "0197a6f0-0000-7000-8000-000000000001";
export const OTHER_ORG = "0197a6f0-0000-7000-8000-000000000002";

export interface AgentAccountBed {
  module: TestingModule;
  accounts: AgentAccountService;
  provider: FakeAccountProviderAdapter;
  clock: FakeClockAdapter;
  tasks: Map<string, string>;
  work: Map<string, SessionWork>;
  restarted: string[];
  turnedOff: string[];
  join(orgId: string): Promise<void>;
  leave(orgId: string): Promise<void>;
  addAccount(email: string): Promise<string>;
}

export function fakeAccountProviderOf(
  app: Pick<INestApplicationContext, "get">,
): FakeAccountProviderAdapter {
  const provider = app.get<symbol, AccountProviderPort>(ACCOUNT_PROVIDER_PORT, {
    strict: false,
  });
  if (!(provider instanceof FakeAccountProviderAdapter)) {
    throw new TypeError("the accounts of this app are not the fake ones");
  }
  return provider;
}

export async function addSignedInAccount(
  { accounts, provider }: Pick<AgentAccountBed, "accounts" | "provider">,
  email: string,
): Promise<string> {
  provider.signsInAs({ email, code: "code" });
  const { accountId } = await accounts.add({ provider: "claude" });
  const changes = accounts.watchSignIn({ accountId }, {});
  await accounts.enterCode({ accountId, code: "code" });
  for await (const change of changes) {
    if (change.kind === "failed") {
      throw new Error(change.reason);
    }
  }
  return accountId;
}

export async function bootAgentAccounts(
  dialect = new InMemoryDatabaseDialectAdapter(),
): Promise<AgentAccountBed> {
  const provider = new FakeAccountProviderAdapter();
  const { module, clock } = await createCoreTestingModule({
    dialect,
    migrations: sqliteMigrations,
    env: { VERDIKT_HOST_ADAPTERS: "fake", VERDIKT_SHELL_ENV: "skip" },
    imports: [
      CqrsModule.forRoot(),
      CoreProcessModule.forRoot({ watchdogArgs: [] }),
      CoreAgentAccountModule,
    ],
    overrides: [{ provide: ACCOUNT_PROVIDER_PORT, useValue: provider }],
  });
  await module.init();
  const accounts = module.get(AgentAccountService);
  const preferences = module.get(PreferenceService);
  const tasks = new Map<string, string>();
  const work = new Map<string, SessionWork>();
  const restarted: string[] = [];
  const turnedOff: string[] = [];
  accounts.spacesWith({
    spacesOf: () => Promise.resolve(tasks),
  });
  accounts.programsWith({
    worksOf: () => Promise.resolve(work),
    restart: ({ sessionId }) => {
      restarted.push(sessionId);
      return Promise.resolve();
    },
    turnOff: (sessionId) => {
      turnedOff.push(sessionId);
      accounts.ended(sessionId);
      return Promise.resolve();
    },
  });
  return {
    module,
    accounts,
    provider,
    clock,
    tasks,
    work,
    restarted,
    turnedOff,
    join: (orgId) =>
      preferences.attachOrganisation({
        orgId,
        owner: "0197a6f0-0000-7000-8000-0000000000aa",
      }),
    leave: (orgId) => preferences.detachOrganisation(orgId),
    addAccount: (email) => addSignedInAccount({ accounts, provider }, email),
  };
}
