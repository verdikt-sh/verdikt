import type { TestingModule } from "@nestjs/testing";
import { ACCOUNT_PROVIDER_PORT } from "@repo/core/modules/agent-account/adapters/account-provider/account-provider.port";
import { FakeAccountProviderAdapter } from "@repo/core/modules/agent-account/adapters/account-provider/fake-account-provider.adapter";
import { AgentAccountService } from "@repo/core/modules/agent-account/agent-account.service";
import { CONVERSATION_STORE_PORT } from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import { InMemoryConversationStoreAdapter } from "@repo/core/modules/session/adapters/conversation-store/in-memory-conversation-store.adapter";
import { addSignedInAccount } from "@repo/core/test-utils/agent-account-testing";
import {
  bootStepTerminals,
  type StepTerminalBed,
} from "@repo/core/test-utils/step-terminal-testing";
import {
  bootTaskCreation,
  type TaskCreationBed,
  type TaskCreationBedOptions,
} from "@repo/core/test-utils/task-creation-testing";

interface AccountControls {
  accounts: AgentAccountService;
  provider: FakeAccountProviderAdapter;
  addAccount(email: string): Promise<string>;
  personalUses(accountId: string): Promise<void>;
}

export interface SessionAccountBed extends TaskCreationBed, AccountControls {
  store: InMemoryConversationStoreAdapter;
}

export type TerminalAccountBed = StepTerminalBed & AccountControls;

function controlsOf(
  module: TestingModule,
  provider: FakeAccountProviderAdapter,
): AccountControls {
  const accounts = module.get(AgentAccountService, { strict: false });
  provider.signedInAs("own", "me@example.com");
  return {
    accounts,
    provider,
    addAccount: (email) => addSignedInAccount({ accounts, provider }, email),
    personalUses: (accountId) =>
      accounts.changeSpaceAccount({
        spaceId: "personal",
        accountId,
        running: "keep",
      }),
  };
}

export async function bootSessionAccounts({
  overrides = [],
  ...options
}: TaskCreationBedOptions = {}): Promise<SessionAccountBed> {
  const provider = new FakeAccountProviderAdapter();
  const store = new InMemoryConversationStoreAdapter();
  const bed = await bootTaskCreation({
    ...options,
    overrides: [
      { provide: ACCOUNT_PROVIDER_PORT, useValue: provider },
      { provide: CONVERSATION_STORE_PORT, useValue: store },
      ...overrides,
    ],
  });
  return { ...bed, ...controlsOf(bed.module, provider), store };
}

export async function bootTerminalAccounts(timings: {
  graceMs: number;
  idleMs: number;
}): Promise<TerminalAccountBed> {
  const provider = new FakeAccountProviderAdapter();
  const bed = await bootStepTerminals({
    ...timings,
    overrides: [{ provide: ACCOUNT_PROVIDER_PORT, useValue: provider }],
  });
  return { ...bed, ...controlsOf(bed.module, provider) };
}
