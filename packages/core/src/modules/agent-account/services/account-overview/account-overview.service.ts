import { Injectable, type OnModuleInit } from "@nestjs/common";
import { CoalescedRun } from "@repo/core/libs/async/coalesced-run";
import {
  type VersionedChangesOptions,
  VersionedStream,
} from "@repo/core/libs/async/versioned-stream";
import { PERSONAL_SPACE_ID } from "@repo/core/modules/agent-account/domain/agent-account.catalog";
import type { AgentName } from "@repo/core/modules/agent-account/domain/agent-account.catalog";
import type {
  AgentAccountOverview,
  AgentAccountOverviewInput,
  AgentAccountOverviewSnapshot,
  ListedAccount,
  SessionAccountView,
  SessionPlace,
} from "@repo/core/modules/agent-account/domain/agent-account.types";
import {
  type AccountsKnown,
  AccountResolutionDomainService,
} from "@repo/core/modules/agent-account/domain/services/account-resolution/account-resolution.domain-service";
import { AccountChangesService } from "@repo/core/modules/agent-account/services/account-changes/account-changes.service";
import { AccountListService } from "@repo/core/modules/agent-account/services/account-list/account-list.service";
import { AccountSignInService } from "@repo/core/modules/agent-account/services/account-sign-in/account-sign-in.service";
import { AccountStateService } from "@repo/core/modules/agent-account/services/account-state/account-state.service";
import { RunningSessionsService } from "@repo/core/modules/agent-account/services/running-sessions/running-sessions.service";
import { SessionChoicesService } from "@repo/core/modules/agent-account/services/session-choices/session-choices.service";
import { SpaceAccountsService } from "@repo/core/modules/agent-account/services/space-accounts/space-accounts.service";
import {
  knownOf,
  StartAccountService,
} from "@repo/core/modules/agent-account/services/start-account/start-account.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

interface ProviderListed {
  provider: AgentName;
  accounts: readonly ListedAccount[];
  known: AccountsKnown;
}

@Injectable()
export class AccountOverviewService implements OnModuleInit {
  private readonly stream = new VersionedStream<AgentAccountOverview>({
    same: (shown, value) => JSON.stringify(shown) === JSON.stringify(value),
  });
  private readonly rounds = new CoalescedRun(async () => {
    this.stream.publish(await this.built());
  });

  public constructor(
    private readonly resolution: AccountResolutionDomainService,
    private readonly list: AccountListService,
    private readonly spaces: SpaceAccountsService,
    private readonly choices: SessionChoicesService,
    private readonly states: AccountStateService,
    private readonly signIns: AccountSignInService,
    private readonly starts: StartAccountService,
    private readonly running: RunningSessionsService,
    private readonly changes: AccountChangesService,
    private readonly logger: LoggingService,
  ) {}

  public onModuleInit(): void {
    this.changes.listen(() => {
      if (this.stream.latest !== null) {
        this.publish();
      }
    });
  }

  public async shown({
    readsSignIns,
  }: AgentAccountOverviewInput): Promise<AgentAccountOverviewSnapshot> {
    const byAgent = [...(await this.list.byAgent()).values()];
    await Promise.all(
      byAgent
        .filter((accounts) => readsSignIns || accounts.length > 1)
        .flat()
        .map((account) => this.states.read(account)),
    );
    await this.rounds.run();
    const latest = this.stream.latest;
    return latest === null
      ? { overview: await this.built(), next: 0 }
      : { overview: latest.value, next: latest.next };
  }

  public async *watch(
    options: VersionedChangesOptions,
  ): AsyncGenerator<AgentAccountOverviewSnapshot> {
    this.publish();
    for await (const { value, next } of this.stream.changes(options)) {
      yield { overview: value, next };
    }
  }

  private publish(): void {
    this.rounds.run().catch((error: unknown) => {
      this.logger.error("the agent accounts could not be shown", {
        err: error,
      });
    });
  }

  private async built(): Promise<AgentAccountOverview> {
    const [spaceIds, byAgent, chosen] = await Promise.all([
      this.spaces.known(),
      this.list.byAgent(),
      this.spaces.chosenByAgent(),
    ]);
    const listed = [...byAgent].map(([provider, accounts]): ProviderListed => ({
      provider,
      accounts,
      known: knownOf(provider, {
        accounts,
        spaces: chosen.get(provider) ?? new Map(),
      }),
    }));
    const accounts = listed.flatMap((one) => one.accounts);
    return {
      accounts: accounts.map(({ id, provider, own, email, plan }) => {
        const read = this.states.last(id);
        return {
          id,
          provider,
          own,
          email: read.email ?? email,
          plan: read.plan ?? plan,
          state: read.state,
          signingIn: this.signIns.isLive(id),
        };
      }),
      adding: this.signIns
        .live()
        .filter(
          ({ accountId }) => !accounts.some(({ id }) => id === accountId),
        ),
      spaces: listed.flatMap(({ provider, known }) =>
        spaceIds.map((spaceId) => ({
          spaceId,
          provider,
          accountId: this.resolution.ofSpace(spaceId, known),
        })),
      ),
      sessions: await this.sessionsShown(
        listed.filter((one) => one.accounts.length > 1),
      ),
    };
  }

  private async sessionsShown(
    listed: readonly ProviderListed[],
  ): Promise<SessionAccountView[]> {
    if (listed.length === 0) {
      return [];
    }
    const choices = await this.choices.all();
    const waiting = new Map(
      this.starts.waiting().map((session) => [session.sessionId, session]),
    );
    const knownWith = (accountId: string): AccountsKnown | null =>
      listed.find(({ known }) => known.accountIds.includes(accountId))?.known ??
      null;
    const places = new Map<string, SessionPlace & { known: AccountsKnown }>();
    for (const { sessionId, taskId, accountId } of [
      ...choices.values(),
      ...this.running.all(),
    ]) {
      const known = knownWith(accountId);
      if (known !== null) {
        places.set(sessionId, { sessionId, taskId, known });
      }
    }
    for (const { sessionId, taskId, agent } of waiting.values()) {
      const known = listed.find(({ provider }) => provider === agent)?.known;
      if (known !== undefined) {
        places.set(sessionId, { sessionId, taskId, known });
      }
    }
    const spaces = await this.spaces.spacesOf(
      [...places.values()].map(({ taskId }) => taskId),
    );
    return [...places.values()]
      .map(({ sessionId, taskId, known }) => {
        const spaceId = spaces.get(taskId) ?? PERSONAL_SPACE_ID;
        const choice = choices.get(sessionId) ?? null;
        const ofSpace = this.resolution.ofSpace(spaceId, known);
        const isAsked =
          choice?.state === "pending" &&
          ofSpace !== null &&
          this.resolution.isStanding(choice, { spaceId, known });
        return {
          sessionId,
          accountId: this.running.of(sessionId)?.accountId ?? null,
          nextAccountId: this.resolution.ofSession({ spaceId, choice }, known),
          waiting: waiting.get(sessionId)?.reason ?? null,
          choice: isAsked
            ? { fromAccountId: choice.accountId, toAccountId: ofSpace }
            : null,
        };
      })
      .toSorted((one, other) => one.sessionId.localeCompare(other.sessionId));
  }
}
