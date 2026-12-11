import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { CreateIssueCommand } from "@repo/core/modules/problem-report/commands/create-issue/create-issue.command";
import type { CreateIssueResponseDto } from "@repo/core/modules/problem-report/commands/create-issue/create-issue.response.dto";
import { ProblemReportService } from "@repo/core/modules/problem-report/problem-report.service";

@CommandHandler(CreateIssueCommand)
@Injectable()
export class CreateIssueCommandHandler implements ICommandHandler<CreateIssueCommand> {
  public constructor(private readonly reports: ProblemReportService) {}

  public execute({
    report,
  }: CreateIssueCommand): Promise<CreateIssueResponseDto> {
    return this.reports.createIssue(report);
  }
}
