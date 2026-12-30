import { Injectable, type OnModuleDestroy } from "@nestjs/common";
import { type AccountConversations } from "@repo/core/modules/agent-account/adapters/account-provider/account-provider.port";
import { ownAccountIdOf } from "@repo/core/modules/agent-account/domain/agent-account.catalog";
import type { AgentName } from "@repo/core/modules/agent-account/domain/agent-account.catalog";
import type {
  ListedAccount,
  StartingSession,
  StartWait,
} from "@repo/core/modules/agent-account/domain/agent-account.types";
import {
  type AccountsKnown,
  AccountResolutionDomainService,
} from "@repo/core/modules/agent-account/domain/services/account-resolution/account-resolution.domain-service";
import { AccountChangesService } from "@repo/core/modules/agent-account/services/account-changes/account-changes.service";
import {
  AccountListService,
  ownAccountOf,
} from "@repo/core/modules/agent-account/services/account-list/account-list.service";
import { AccountProvidersService } from "@repo/core/modules/agent-account/services/account-providers/account-providers.service";
import { AccountStateService } from "@repo/core/modules/agent-account/services/account-state/account-state.service";
import { RunningSessionsService } from "@repo/core/modules/agent-account/services/running-sessions/running-sessions.service";
import { SessionChoicesService } from "@repo/core/modules/agent-account/services/session-choices/session-choices.service";
import { SpaceAccountsService } from "@repo/core/modules/agent-account/services/space-accounts/space-accounts.service";

export interface AccountOfStart {
  accountId: string;
  env: Record<string, string>;
  conversations: AccountConversations;
}

export interface WaitOptions {
  signal: AbortSignal | null;
}

export interface WaitingSession extends StartingSession {
  reason: StartWait;
}

interface UsableAccount {
  account: ListedAccount;
  env: Record<string, string>;
}

interface Wait {
  session: WaitingSession | null;
  givenUp: PromiseWithResolvers<void>;
  isGivenUp: boolean;
}

const LOOK_AGAIN_MS = 5000;

export function knownOf(
  agent: AgentName,
  {
    accounts,
    spaces,
  }: { accounts: readonly ListedAccount[]; spaces: AccountsKnown["spaces"] },
): AccountsKnown {
  return {
    ownId: ownAccountIdOf(agent),
    accountIds: accounts.map(({ id }) => id),
    spaces,
  };
}

async function wokenWithin(woken: Promise<void>, ms: number): Promise<void> {
  const { promise: late, resolve } = Promise.withResolvers<void>();
  const timer = setTimeout(resolve, ms);
  try {
    await Promise.race([woken, late]);
  } finally {
    clearTimeout(timer);
  }
}

@Injectable()
export class StartAccountService implements OnModuleDestroy {
  private readonly waits = new Map<string, Wait>();

  public constructor(
    private readonly providers: AccountProvidersService,
    private readonly resolution: AccountResolutionDomainService,
    private readonly list: AccountListService,
    private readonly spaces: SpaceAccountsService,
    private readonly choices: SessionChoicesService,
    private readonly states: AccountStateService,
    private readonly running: RunningSessionsService,
    private readonly changes: AccountChangesService,
  ) {}

  public onModuleDestroy(): void {
    for (const sessionId of this.waits.keys()) {
      this.giveUp(sessionId);
    }
  }

  public waiting(): WaitingSession[] {
    return [...this.waits.values()].flatMap(({ session }) =>
      session === null ? [] : [session],
    );
  }

  public async known(agent: AgentName): Promise<AccountsKnown> {
    const [accounts, spaces] = await Promise.all([
      this.list.listed(agent),
      this.spaces.chosen(agent),
    ]);
    return knownOf(agent, { accounts, spaces });
  }

  public async take(
    session: StartingSession,
    { signal }: WaitOptions,
  ): Promise<AccountOfStart | null> {
    const { sessionId } = session;
    const wait: Wait = {
      session: null,
      givenUp: Promise.withResolvers<void>(),
      isGivenUp: false,
    };
    const giveUp = (): void => {
      wait.isGivenUp = true;
      wait.givenUp.resolve();
    };
    signal?.addEventListener("abort", giveUp, { once: true });
    this.waits.set(sessionId, wait);
    try {
      const taken = await this.taken(session, wait);
      if (signal?.aborted === true) {
        this.running.ended(sessionId);
        signal.throwIfAborted();
      }
      return taken;
    } finally {
      signal?.removeEventListener("abort", giveUp);
      if (this.waits.get(sessionId) === wait) {
        this.waits.delete(sessionId);
      }
      if (wait.session !== null) {
        this.changes.changed();
      }
    }
  }

  public async settles(
    session: StartingSession,
    accountId: string,
  ): Promise<boolean> {
    const { sessionId } = session;
    let seen: number;
    let now: string | null;
    do {
      seen = this.changes.count;
      now = await this.accountNow(session);
    } while (seen !== this.changes.count);
    if (now !== accountId || this.list.isLeaving(accountId)) {
      this.running.ended(sessionId);
      return false;
    }
    this.running.settles({ sessionId, taskId: session.taskId, accountId });
    return true;
  }

  public everyConversations(agent: AgentName): Promise<AccountConversations[]> {
    return this.providers.of(agent).everyConversations();
  }

  public giveUp(sessionId: string): void {
    const wait = this.waits.get(sessionId) ?? null;
    if (wait !== null) {
      wait.isGivenUp = true;
      wait.givenUp.resolve();
    }
  }

  public async ofSpace(
    spaceId: string,
    agent: AgentName,
  ): Promise<Record<string, string> | null> {
    const accounts = await this.list.listed(agent);
    if (accounts.length === 1) {
      return {};
    }
    const id = this.resolution.ofSpace(spaceId, await this.known(agent));
    const found = await this.usableAccount(id, accounts);
    return typeof found === "string" ? null : found.env;
  }

  private async taken(
    session: StartingSession,
    wait: Wait,
  ): Promise<AccountOfStart | null> {
    while (!wait.isGivenUp) {
      const changed = this.changes.next();
      const found = await this.usable(session);
      if (typeof found !== "string") {
        if ((await this.accountNow(session)) !== found.accountId) {
          continue;
        }
        const { sessionId, taskId } = session;
        this.running.took({ sessionId, taskId, accountId: found.accountId });
        return found;
      }
      this.tell(wait, { ...session, reason: found });
      const woken = Promise.race([changed, wait.givenUp.promise]);
      await (found === "signed-out"
        ? wokenWithin(woken, LOOK_AGAIN_MS)
        : woken);
    }
    return null;
  }

  private async usable(
    session: StartingSession,
  ): Promise<AccountOfStart | StartWait> {
    const accounts = await this.list.listed(session.agent);
    if (accounts.length === 1) {
      return this.startOn(ownAccountOf(session.agent), {});
    }
    const found = await this.usableAccount(
      await this.accountNow(session),
      accounts,
    );
    return typeof found === "string"
      ? found
      : this.startOn(found.account, found.env);
  }

  private async accountNow({
    sessionId,
    taskId,
    agent,
  }: StartingSession): Promise<string | null> {
    const known = await this.known(agent);
    if (known.accountIds.length === 1) {
      return known.ownId;
    }
    const [spaceId, choice] = await Promise.all([
      this.spaces.spaceOf(taskId),
      this.choices.of(sessionId),
    ]);
    return this.resolution.ofSession({ spaceId, choice }, known);
  }

  private async usableAccount(
    id: string | null,
    accounts: readonly ListedAccount[],
  ): Promise<UsableAccount | StartWait> {
    const account = accounts.find((listed) => listed.id === id) ?? null;
    if (account === null) {
      return "not-chosen";
    }
    if (this.list.isLeaving(account.id)) {
      return "signed-out";
    }
    if ((await this.states.current(account)).state === "signed-out") {
      this.states.signedOut(account);
      return "signed-out";
    }
    const env = await this.providers
      .of(account.provider)
      .environmentOf(account);
    return env === null ? "signed-out" : { account, env };
  }

  private async startOn(
    account: ListedAccount,
    env: Record<string, string>,
  ): Promise<AccountOfStart> {
    return {
      accountId: account.id,
      env,
      conversations: await this.providers
        .of(account.provider)
        .conversationsOf(account),
    };
  }

  private tell(wait: Wait, session: WaitingSession): void {
    if (wait.session?.reason !== session.reason) {
      wait.session = session;
      this.changes.changed();
    }
  }
}
