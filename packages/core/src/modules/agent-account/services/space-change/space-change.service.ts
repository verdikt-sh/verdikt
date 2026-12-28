import { Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import type { AgentName } from "@repo/core/modules/agent-account/domain/agent-account.catalog";
import type {
  ChangeSpaceAccountInput,
  ChooseSessionAccountInput,
  ListedAccount,
  SpaceChangeFacts,
  SpaceChangeInput,
} from "@repo/core/modules/agent-account/domain/agent-account.types";
import { AccountResolutionDomainService } from "@repo/core/modules/agent-account/domain/services/account-resolution/account-resolution.domain-service";
import { AccountChangesService } from "@repo/core/modules/agent-account/services/account-changes/account-changes.service";
import { AccountListService } from "@repo/core/modules/agent-account/services/account-list/account-list.service";
import {
  type RunningSession,
  RunningSessionsService,
  type SessionWork,
} from "@repo/core/modules/agent-account/services/running-sessions/running-sessions.service";
import { SessionChoicesService } from "@repo/core/modules/agent-account/services/session-choices/session-choices.service";
import { SpaceAccountsService } from "@repo/core/modules/agent-account/services/space-accounts/space-accounts.service";
import { StartAccountService } from "@repo/core/modules/agent-account/services/start-account/start-account.service";

interface Affected extends RunningSession, SessionWork {}

@Injectable()
export class SpaceChangeService {
  public constructor(
    private readonly resolution: AccountResolutionDomainService,
    private readonly list: AccountListService,
    private readonly spaces: SpaceAccountsService,
    private readonly choices: SessionChoicesService,
    private readonly starts: StartAccountService,
    private readonly running: RunningSessionsService,
    private readonly changes: AccountChangesService,
  ) {}

  public async factsOf(input: SpaceChangeInput): Promise<SpaceChangeFacts> {
    const account = await this.requireKnown(input);
    const affected = await this.affectedBy(input.spaceId, account);
    return {
      running: affected.length,
      interrupted: affected.filter((one) => one.isBusy && !one.playsStep)
        .length,
      inFlowRuns: affected.filter((one) => one.playsStep).length,
    };
  }

  public async change({
    running,
    ...input
  }: ChangeSpaceAccountInput): Promise<void> {
    const account = await this.requireKnown(input);
    const { spaceId, accountId } = input;
    await this.spaces.choose([spaceId], account);
    await this.choices.forgetPending(
      spaceId,
      await this.idsOf(account.provider),
    );
    await this.choices.forgetAccount(accountId, spaceId);
    this.changes.changed();
    const affected = await this.affectedBy(spaceId, account);
    const free = affected.filter((one) => !one.playsStep);
    await this.choices.forget(affected.map(({ sessionId }) => sessionId));
    if (running === "each") {
      await this.choices.save(
        free.map(({ sessionId, taskId, accountId: from }) => ({
          sessionId,
          taskId,
          spaceId,
          accountId: from,
          state: "pending",
        })),
      );
    }
    this.changes.changed();
    if (running === "restart") {
      this.running.restart(free);
    }
  }

  public async choose({
    sessionId,
    accountId,
  }: ChooseSessionAccountInput): Promise<void> {
    const choice = await this.choices.of(sessionId);
    if (choice === null) {
      throw new ArgumentInvalidException(
        "no account is left to choose for this session",
      );
    }
    if (accountId === choice.accountId) {
      await this.choices.save([{ ...choice, state: "kept" }]);
      this.changes.changed();
      return;
    }
    const { provider } = await this.list.get(choice.accountId);
    const known = await this.starts.known(provider);
    if (accountId !== this.resolution.ofSpace(choice.spaceId, known)) {
      throw new ArgumentInvalidException(
        "this account is not one of the two this session can take",
      );
    }
    await this.choices.forget([sessionId]);
    this.changes.changed();
    const running = this.running.settledOf(sessionId);
    if (running !== null && running.accountId !== accountId) {
      this.running.restart([running]);
    }
  }

  private async affectedBy(
    spaceId: string,
    account: ListedAccount,
  ): Promise<Affected[]> {
    const ids = await this.idsOf(account.provider);
    const others = this.running
      .allSettled()
      .filter(
        ({ accountId }) => accountId !== account.id && ids.includes(accountId),
      );
    const spaces = await this.spaces.spacesOf(
      others.map(({ taskId }) => taskId),
    );
    return this.running.workingOf(
      others.filter(({ taskId }) => spaces.get(taskId) === spaceId),
    );
  }

  private async idsOf(provider: AgentName): Promise<string[]> {
    return (await this.list.listed(provider)).map(({ id }) => id);
  }

  private async requireKnown({
    spaceId,
    accountId,
  }: SpaceChangeInput): Promise<ListedAccount> {
    const account = await this.list.get(accountId);
    if (!(await this.spaces.known()).includes(spaceId)) {
      throw new ArgumentInvalidException("no connected space has this id");
    }
    return account;
  }
}
