import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import type { AccountConversations } from "@repo/core/modules/agent-account/adapters/account-provider/account-provider.port";
import { ACCOUNT_AGENT } from "@repo/core/modules/agent-account/domain/agent-account.catalog";
import { AgentAccountNotOfferedException } from "@repo/core/modules/agent-account/domain/agent-account.exceptions";
import type {
  AddAgentAccountInput,
  AddedAgentAccount,
  AgentAccountInput,
  AgentAccountOverviewInput,
  AgentAccountOverviewSnapshot,
  ChangeSpaceAccountInput,
  ChooseSessionAccountInput,
  EnterSignInCodeInput,
  SessionPlace,
  SignInChange,
  SpaceChangeFacts,
  SpaceChangeInput,
} from "@repo/core/modules/agent-account/domain/agent-account.types";
import { AccountChangesService } from "@repo/core/modules/agent-account/services/account-changes/account-changes.service";
import { AccountMembershipService } from "@repo/core/modules/agent-account/services/account-membership/account-membership.service";
import { AccountOverviewService } from "@repo/core/modules/agent-account/services/account-overview/account-overview.service";
import {
  AccountSignInService,
  type WatchSignInOptions,
} from "@repo/core/modules/agent-account/services/account-sign-in/account-sign-in.service";
import {
  RunningSessionsService,
  type SessionPrograms,
  type SessionWork,
} from "@repo/core/modules/agent-account/services/running-sessions/running-sessions.service";
import { SessionChoicesService } from "@repo/core/modules/agent-account/services/session-choices/session-choices.service";
import {
  SpaceAccountsService,
  type TaskSpaces,
} from "@repo/core/modules/agent-account/services/space-accounts/space-accounts.service";
import { SpaceChangeService } from "@repo/core/modules/agent-account/services/space-change/space-change.service";
import {
  type AccountOfStart,
  StartAccountService,
  type WaitOptions,
} from "@repo/core/modules/agent-account/services/start-account/start-account.service";
import { PreferenceChangedEvent } from "@repo/core/modules/preference/domain/preference/preference-changed.event";

export type {
  AccountConversations,
  AccountOfStart,
  SessionPlace,
  SessionPrograms,
  SessionWork,
  TaskSpaces,
};

@EventsHandler(PreferenceChangedEvent)
@Injectable()
export class AgentAccountService implements IEventHandler<PreferenceChangedEvent> {
  public constructor(
    private readonly membership: AccountMembershipService,
    private readonly signIns: AccountSignInService,
    private readonly overviews: AccountOverviewService,
    private readonly spaces: SpaceAccountsService,
    private readonly choices: SessionChoicesService,
    private readonly spaceChanges: SpaceChangeService,
    private readonly starts: StartAccountService,
    private readonly running: RunningSessionsService,
    private readonly changes: AccountChangesService,
  ) {}

  public async handle({ name }: PreferenceChangedEvent): Promise<void> {
    if (name === "organisationIdentities") {
      await this.choices.forgetSpaces(await this.spaces.forgetLeft());
      this.changes.changed();
    }
  }

  public spacesWith(tasks: TaskSpaces): void {
    this.spaces.spacesWith(tasks);
  }

  public programsWith(programs: SessionPrograms): void {
    this.running.programsWith(programs);
  }

  public overview(
    input: AgentAccountOverviewInput,
  ): Promise<AgentAccountOverviewSnapshot> {
    return this.overviews.shown(input);
  }

  public watchOverview(
    { after }: { after: number },
    { signal }: WatchSignInOptions,
  ): AsyncGenerator<AgentAccountOverviewSnapshot> {
    return this.overviews.watch({ after, signal });
  }

  public async add({
    provider,
  }: AddAgentAccountInput): Promise<AddedAgentAccount> {
    if (provider !== ACCOUNT_AGENT) {
      throw new AgentAccountNotOfferedException(
        "Verdikt keeps no account of this agent",
        { metadata: { agent: provider } },
      );
    }
    return this.membership.add();
  }

  public signIn({ accountId }: AgentAccountInput): Promise<void> {
    return this.membership.signIn(accountId);
  }

  public watchSignIn(
    { accountId }: AgentAccountInput,
    options: WatchSignInOptions,
  ): AsyncGenerator<SignInChange> {
    return this.signIns.watch(accountId, options);
  }

  public async enterCode({
    accountId,
    code,
  }: EnterSignInCodeInput): Promise<void> {
    await Promise.resolve();
    this.signIns.enterCode(accountId, code);
  }

  public cancelSignIn({ accountId }: AgentAccountInput): Promise<void> {
    return this.signIns.cancel(accountId);
  }

  public remove({ accountId }: AgentAccountInput): Promise<void> {
    return this.membership.remove(accountId);
  }

  public changeFacts(input: SpaceChangeInput): Promise<SpaceChangeFacts> {
    return this.spaceChanges.factsOf(input);
  }

  public changeSpaceAccount(input: ChangeSpaceAccountInput): Promise<void> {
    return this.spaceChanges.change(input);
  }

  public chooseForSession(input: ChooseSessionAccountInput): Promise<void> {
    return this.spaceChanges.choose(input);
  }

  public take(
    session: SessionPlace,
    options: WaitOptions,
  ): Promise<AccountOfStart | null> {
    return this.starts.take(session, options);
  }

  public settles(session: SessionPlace, accountId: string): Promise<boolean> {
    return this.starts.settles(session, accountId);
  }

  public giveUp(sessionId: string): void {
    this.starts.giveUp(sessionId);
  }

  public ended(sessionId: string): void {
    this.running.ended(sessionId);
  }

  public everyConversations(): Promise<AccountConversations[]> {
    return this.starts.everyConversations();
  }

  public moved(): void {
    this.changes.changed();
  }

  public async environmentOfTask(
    taskId: string,
  ): Promise<Record<string, string> | null> {
    return this.starts.ofSpace(await this.spaces.spaceOf(taskId));
  }

  public async environmentShown(): Promise<Record<string, string> | null> {
    return this.starts.ofSpace(await this.spaces.shown());
  }
}
