import { Command } from "@nestjs/cqrs";
import type { CreateIssueResponseDto } from "@repo/core/modules/problem-report/commands/create-issue/create-issue.response.dto";
import type { ProblemReportFields } from "@repo/core/modules/problem-report/problem-report.service";

export class CreateIssueCommand extends Command<CreateIssueResponseDto> {
  public constructor(public readonly report: ProblemReportFields) {
    super();
  }
}
