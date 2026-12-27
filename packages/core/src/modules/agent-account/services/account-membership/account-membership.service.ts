import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import {
  ACCOUNT_PROVIDER_PORT,
  type AccountProviderPort,
  type ProviderAccount,
  type SignInRead,
} from "@repo/core/modules/agent-account/adapters/account-provider/account-provider.port";
import { OWN_ACCOUNT_ID } from "@repo/core/modules/agent-account/domain/agent-account.catalog";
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
  OWN_ACCOUNT,
} from "@repo/core/modules/agent-account/services/account-list/account-list.service";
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
    @Inject(ACCOUNT_PROVIDER_PORT)
    private readonly provider: AccountProviderPort,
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
      void this.dropAll(await this.list.unsignedIds());
      await this.warm();
    } catch (error) {
      this.logger.error("the agent accounts could not be tidied up", {
        err: error,
      });
    }
  }

  public async add(): Promise<AddedAgentAccount> {
    const id = await this.list.addUnsigned();
    await this.signIns.start(
      { id, own: false },
      { settle: () => this.settledFirst(id), dropped: () => this.drop(id) },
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
    if (accountId === OWN_ACCOUNT_ID) {
      throw new AgentAccountOwnException(
        "the account the terminal uses is not removed from here",
      );
    }
    const account = await this.list.get(accountId);
    try {
      await this.list.whileLeaving(accountId, () => this.leave(account));
    } finally {
      this.changes.changed();
    }
  }

  private async leave(account: ListedAccount): Promise<void> {
    const accountId = account.id;
    await this.refuseIfStepRuns(accountId);
    await this.signIns.cancel(accountId);
    if (!(await this.provider.signOut(account))) {
      throw new AgentAccountSignOutFailedException(
        "the agent account could not be signed out, so it was not removed",
        { metadata: { accountId } },
      );
    }
    await this.running.turnOffOn(accountId);
    await this.provider.remove(account);
    await this.spaces.toChooseAgain(accountId);
    await this.choices.forgetAccount(accountId);
    await this.list.forget(accountId);
    this.states.forget(accountId);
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
    const accounts = await this.list.listed();
    if (accounts.length > 1) {
      void Promise.all(
        accounts.map((account) => this.states.read(account)),
      ).catch(() => null);
    }
  }

  private async settledFirst(id: string): Promise<SignInChange> {
    const read = await this.readOf({ id, own: false });
    if (read.kind !== "read" || !read.signedIn || read.email === null) {
      return NOT_SIGNED_IN;
    }
    const { email, plan } = read;
    const others = await this.emailsListed();
    if (others.some((other) => isSameEmail(other, email))) {
      return { kind: "failed", reason: "already-listed", email };
    }
    await this.spacesStay();
    await this.list.signedIn(id, { email, plan });
    await this.states.read({ id, own: false, email, plan });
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
        await this.provider.signOut(account);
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

  private async emailsListed(): Promise<string[]> {
    const own = await this.states.read(OWN_ACCOUNT);
    const listed = (await this.list.listed()).map(({ email }) => email);
    return [own.email, ...listed].filter((email) => email !== null);
  }

  private async spacesStay(): Promise<void> {
    if ((await this.list.listed()).length > 1) {
      return;
    }
    await this.spaces.choose(await this.spaces.known(), OWN_ACCOUNT_ID);
  }

  private async readOf(account: ProviderAccount): Promise<SignInRead> {
    for (let left = STATUS_READS; left > 1; left -= 1) {
      const read = await this.provider.read(account);
      if (read.kind === "read") {
        return read;
      }
    }
    return this.provider.read(account);
  }

  private async dropAll(ids: readonly string[]): Promise<void> {
    for (const id of ids) {
      await this.drop(id).catch((error: unknown) => {
        this.logger.warn("an unfinished agent account could not be dropped", {
          accountId: id,
          err: error,
        });
      });
    }
  }

  private async drop(id: string): Promise<void> {
    if (!(await this.provider.signOut({ id, own: false }))) {
      this.logger.warn(
        "an unfinished agent account could not be signed out, so its folder stays until the next launch",
        { accountId: id },
      );
      return;
    }
    await this.provider.remove({ id, own: false });
    await this.list.forget(id);
    this.states.forget(id);
  }
}
