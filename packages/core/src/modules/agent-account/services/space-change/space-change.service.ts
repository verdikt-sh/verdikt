import { Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import type {
  ChangeSpaceAccountInput,
  ChooseSessionAccountInput,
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
    await this.requireKnown(input);
    const affected = await this.affectedBy(input);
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
    await this.requireKnown(input);
    const { spaceId, accountId } = input;
    const affected = await this.affectedBy(input);
    const free = affected.filter((one) => !one.playsStep);
    await this.spaces.choose(spaceId, accountId);
    await this.choices.forgetAccount(accountId, spaceId);
    await this.choices.forget(affected.map(({ sessionId }) => sessionId));
    if (running === "each") {
      for (const { sessionId, taskId, accountId: from } of free) {
        await this.choices.save({
          sessionId,
          taskId,
          spaceId,
          accountId: from,
          state: "pending",
        });
      }
    }
    this.changes.changed();
    if (running === "restart") {
      this.running.restart(free.map(({ sessionId }) => sessionId));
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
      await this.choices.save({ ...choice, state: "kept" });
      this.changes.changed();
      return;
    }
    const known = await this.starts.known();
    if (accountId !== this.resolution.ofSpace(choice.spaceId, known)) {
      throw new ArgumentInvalidException(
        "this account is not one of the two this session can take",
      );
    }
    await this.choices.forget([sessionId]);
    this.changes.changed();
    const running = this.running.of(sessionId);
    if (
      running !== null &&
      running.accountId !== accountId &&
      !(await this.running.workOf(running)).playsStep
    ) {
      this.running.restart([sessionId]);
    }
  }

  private async affectedBy({
    spaceId,
    accountId,
  }: SpaceChangeInput): Promise<Affected[]> {
    const affected = await Promise.all(
      this.running.all().map(async (session) => {
        if (
          session.accountId === accountId ||
          (await this.spaces.spaceOf(session.taskId)) !== spaceId
        ) {
          return null;
        }
        return { ...session, ...(await this.running.workOf(session)) };
      }),
    );
    return affected.filter((session) => session !== null);
  }

  private async requireKnown({
    spaceId,
    accountId,
  }: SpaceChangeInput): Promise<void> {
    await this.list.get(accountId);
    if (!(await this.spaces.known()).includes(spaceId)) {
      throw new ArgumentInvalidException("no connected space has this id");
    }
  }
}
