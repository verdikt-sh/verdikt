import { Injectable, type OnApplicationBootstrap } from "@nestjs/common";
import { type SignInRead } from "@repo/core/modules/agent-account/adapters/account-provider/account-provider.port";
import { ACCOUNT_AGENTS } from "@repo/core/modules/agent-account/domain/agent-account.catalog";
import type { AgentName } from "@repo/core/modules/agent-account/domain/agent-account.catalog";
import {
  AgentAccountOwnException,
  AgentAccountPlaysFlowStepException,
  AgentAccountSignOutFailedException,
} from "@repo/core/modules/agent-account/domain/agent-account.exceptions";
import type {
  AddedAgentAccount,
  ListedAccount,
  SignInChange,
} from "@repo/core/modules/agent-account/domain/agent-account.types";
import { AccountChangesService } from "@repo/core/modules/agent-account/services/account-changes/account-changes.service";
import {
  AccountListService,
  ownAccountOf,
  type UnsignedAccount,
} from "@repo/core/modules/agent-account/services/account-list/account-list.service";
import { AccountProvidersService } from "@repo/core/modules/agent-account/services/account-providers/account-providers.service";
import { AccountSignInService } from "@repo/core/modules/agent-account/services/account-sign-in/account-sign-in.service";
import {
  AccountStateService,
  isSameEmail,
} from "@repo/core/modules/agent-account/services/account-state/account-state.service";
import { RunningSessionsService } from "@repo/core/modules/agent-account/services/running-sessions/running-sessions.service";
import { SessionChoicesService } from "@repo/core/modules/agent-account/services/session-choices/session-choices.service";
import { SpaceAccountsService } from "@repo/core/modules/agent-account/services/space-accounts/space-accounts.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

const NOT_SIGNED_IN: SignInChange = {
  kind: "failed",
  reason: "not-signed-in",
  email: null,
};

const STATUS_READS = 3;

@Injectable()
export class AccountMembershipService implements OnApplicationBootstrap {
  public constructor(
    private readonly providers: AccountProvidersService,
    private readonly list: AccountListService,
    private readonly spaces: SpaceAccountsService,
    private readonly choices: SessionChoicesService,
    private readonly states: AccountStateService,
    private readonly signIns: AccountSignInService,
    private readonly running: RunningSessionsService,
    private readonly changes: AccountChangesService,
    private readonly logger: LoggingService,
  ) {}

  public async onApplicationBootstrap(): Promise<void> {
    try {
      void this.dropAll(await this.list.unsigned());
      await this.warm();
    } catch (error) {
      this.logger.error("the agent accounts could not be tidied up", {
        err: error,
      });
    }
  }

  public async add(provider: AgentName): Promise<AddedAgentAccount> {
    this.providers.of(provider);
    const id = await this.list.addUnsigned(provider);
    const account = { id, provider };
    await this.signIns.start(
      { ...account, own: false },
      {
        settle: () => this.settledFirst(account),
        dropped: () => this.drop(account),
      },
    );
    return { accountId: id };
  }

  public async signIn(accountId: string): Promise<void> {
    const account = await this.list.get(accountId);
    await this.signIns.start(account, {
      settle: () => this.settledAgain(account),
      dropped: () => Promise.resolve(),
    });
  }

  public async remove(accountId: string): Promise<void> {
    const account = await this.list.get(accountId);
    if (account.own) {
      throw new AgentAccountOwnException(
        "the account the terminal uses is not removed from here",
      );
    }
    try {
      await this.list.whileLeaving(accountId, () => this.leave(account));
    } finally {
      this.changes.changed();
    }
  }

  private async leave(account: ListedAccount): Promise<void> {
    const accountId = account.id;
    const provider = this.providers.of(account.provider);
    await this.refuseIfStepRuns(accountId);
    await this.signIns.cancel(accountId);
    if (!(await provider.signOut(account))) {
      throw new AgentAccountSignOutFailedException(
        "the agent account could not be signed out, so it was not removed",
        { metadata: { accountId } },
      );
    }
    await this.running.turnOffOn(accountId);
    await provider.remove(account);
    await this.spaces.toChooseAgain(accountId);
    await this.choices.forgetAccount(accountId);
    await this.list.forget(accountId);
    this.states.removed(accountId);
  }

  private async refuseIfStepRuns(accountId: string): Promise<void> {
    const working = await this.running.workingOf(
      this.running
        .allSettled()
        .filter((session) => session.accountId === accountId),
    );
    if (working.some(({ playsStep }) => playsStep)) {
      throw new AgentAccountPlaysFlowStepException(
        "a flow step is running on this agent account",
        { metadata: { accountId } },
      );
    }
  }

  private async warm(): Promise<void> {
    for (const agent of ACCOUNT_AGENTS) {
      const accounts = await this.list.listed(agent);
      if (accounts.length > 1) {
        void Promise.all(
          accounts.map((account) => this.states.read(account)),
        ).catch(() => null);
      }
    }
  }

  private async settledFirst({
    id,
    provider,
  }: UnsignedAccount): Promise<SignInChange> {
    const read = await this.readOf({ id, provider, own: false });
    if (read.kind !== "read" || !read.signedIn || read.email === null) {
      return NOT_SIGNED_IN;
    }
    const { email, plan } = read;
    const others = await this.emailsListed(provider);
    if (others.some((other) => isSameEmail(other, email))) {
      return { kind: "failed", reason: "already-listed", email };
    }
    await this.spacesStay(provider);
    await this.list.signedIn(id, { email, plan });
    await this.states.read({ id, provider, own: false, email, plan });
    return { kind: "signed-in", accountId: id, email };
  }

  private async settledAgain(account: ListedAccount): Promise<SignInChange> {
    const { id, own } = account;
    const read = await this.readOf(account);
    if (read.kind !== "read" || !read.signedIn) {
      return NOT_SIGNED_IN;
    }
    const { email } = read;
    if (!own && email !== null && account.email !== null) {
      if (!isSameEmail(email, account.email)) {
        await this.providers.of(account.provider).signOut(account);
        this.states.forget(id);
        await this.states.read(account);
        return { kind: "failed", reason: "other-account", email };
      }
      await this.list.signedIn(id, { email, plan: read.plan });
    }
    this.states.forget(id);
    await this.states.read(account);
    return { kind: "signed-in", accountId: id, email };
  }

  private async emailsListed(provider: AgentName): Promise<string[]> {
    const own = await this.states.read(ownAccountOf(provider));
    const listed = (await this.list.listed(provider)).map(({ email }) => email);
    return [own.email, ...listed].filter((email) => email !== null);
  }

  private async spacesStay(provider: AgentName): Promise<void> {
    if ((await this.list.listed(provider)).length > 1) {
      return;
    }
    await this.spaces.choose(await this.spaces.known(), ownAccountOf(provider));
  }

  private async readOf(
    account: Pick<ListedAccount, "id" | "own" | "provider">,
  ): Promise<SignInRead> {
    const provider = this.providers.of(account.provider);
    for (let left = STATUS_READS; left > 1; left -= 1) {
      const read = await provider.read(account);
      if (read.kind === "read") {
        return read;
      }
    }
    return provider.read(account);
  }

  private async dropAll(accounts: readonly UnsignedAccount[]): Promise<void> {
    for (const account of accounts) {
      await this.drop(account).catch((error: unknown) => {
        this.logger.warn("an unfinished agent account could not be dropped", {
          accountId: account.id,
          err: error,
        });
      });
    }
  }

  private async drop({ id, provider: agent }: UnsignedAccount): Promise<void> {
    const provider = this.providers.of(agent);
    if (!(await provider.signOut({ id, own: false }))) {
      this.logger.warn(
        "an unfinished agent account could not be signed out, so its folder stays until the next launch",
        { accountId: id },
      );
      return;
    }
    await provider.remove({ id, own: false });
    await this.list.forget(id);
    this.states.forget(id);
  }
}
