import { Inject, Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";

import { AccountsService } from "~/accounts/accounts.service";
import { ReportFrictionsCommand } from "~/frictions/commands/report-frictions/report-frictions.command";
import type { ReportFrictionsResponseDto } from "~/frictions/commands/report-frictions/report-frictions.response.dto";
import {
  FRICTIONS_DB,
  type FrictionsDb,
} from "~/frictions/database/frictions.tables";

@CommandHandler(ReportFrictionsCommand)
@Injectable()
export class ReportFrictionsCommandHandler implements ICommandHandler<ReportFrictionsCommand> {
  public constructor(
    @Inject(FRICTIONS_DB) private readonly db: FrictionsDb,
    private readonly accounts: AccountsService,
    private readonly clock: ClockService,
  ) {}

  public async execute({
    props,
  }: ReportFrictionsCommand): Promise<ReportFrictionsResponseDto> {
    const orgId = this.accounts.organizationId();
    const receivedAt = this.clock.now();
    const stored = await this.db
      .insertInto("friction")
      .values(
        props.frictions.map((friction) => ({
          member_id: props.memberId,
          id: friction.id,
          org_id: orgId,
          task_id: friction.taskId,
          session_id: friction.sessionId,
          repo_name: friction.repoName,
          repo_remote: friction.repoRemote,
          sentence: friction.sentence,
          model: friction.model,
          claude_code_version: friction.claudeCodeVersion,
          reported_at: friction.reportedAt,
          received_at: receivedAt,
        })),
      )
      .onConflict((conflict) =>
        conflict.columns(["member_id", "id"]).doNothing(),
      )
      .returning("id")
      .execute();
    return { stored: stored.length };
  }
}
