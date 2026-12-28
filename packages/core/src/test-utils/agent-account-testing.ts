import type { INestApplicationContext } from "@nestjs/common";
import { CqrsModule } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import {
  ACCOUNT_PROVIDERS,
  type AccountProviders,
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
  providers: FakeAccountProviders;
  clock: FakeClockAdapter;
  tasks: Map<string, string>;
  work: Map<string, SessionWork>;
  restarted: string[];
  turnedOff: string[];
  join(orgId: string): Promise<void>;
  leave(orgId: string): Promise<void>;
  addAccount(email: string, agent?: string): Promise<string>;
}

export type FakeAccountProviders = ReadonlyMap<
  string,
  FakeAccountProviderAdapter
>;

export function fakeAccountProviders(
  claude = new FakeAccountProviderAdapter(),
  ownFolders: Readonly<Record<string, string>> = {},
): FakeAccountProviders {
  return new Map([
    ["claude", claude],
    ...["codex", "grok"].map((agent): [string, FakeAccountProviderAdapter] => {
      const folder = ownFolders[agent] ?? `/own/${agent}`;
      return [
        agent,
        new FakeAccountProviderAdapter({
          agent,
          own: () => Promise.resolve({ folder, seenAs: folder }),
        }),
      ];
    }),
  ]);
}

export function ownConversationsIn(folders: Readonly<Record<string, string>>): {
  provide: symbol;
  useValue: FakeAccountProviders;
} {
  return {
    provide: ACCOUNT_PROVIDERS,
    useValue: fakeAccountProviders(undefined, folders),
  };
}

export function fakeAccountProviderOf(
  app: Pick<INestApplicationContext, "get">,
  agent = "claude",
): FakeAccountProviderAdapter {
  const provider = app
    .get<symbol, AccountProviders>(ACCOUNT_PROVIDERS, { strict: false })
    .get(agent);
  if (!(provider instanceof FakeAccountProviderAdapter)) {
    throw new TypeError("the accounts of this app are not the fake ones");
  }
  return provider;
}

export async function addSignedInAccount(
  { accounts, provider }: Pick<AgentAccountBed, "accounts" | "provider">,
  { email, agent = "claude" }: { email: string; agent?: string },
): Promise<string> {
  provider.signsInAs({ email, code: "code" });
  const { accountId } = await accounts.add({ provider: agent });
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
  const providers = fakeAccountProviders(provider);
  const { module, clock } = await createCoreTestingModule({
    dialect,
    migrations: sqliteMigrations,
    env: { VERDIKT_HOST_ADAPTERS: "fake", VERDIKT_SHELL_ENV: "skip" },
    imports: [
      CqrsModule.forRoot(),
      CoreProcessModule.forRoot({ watchdogArgs: [] }),
      CoreAgentAccountModule,
    ],
    overrides: [{ provide: ACCOUNT_PROVIDERS, useValue: providers }],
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
    providers,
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
    addAccount: (email, agent = "claude") =>
      addSignedInAccount(
        { accounts, provider: providers.get(agent) ?? provider },
        { email, agent },
      ),
  };
}
