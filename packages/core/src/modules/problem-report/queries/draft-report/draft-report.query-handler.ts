import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ProblemReportService } from "@repo/core/modules/problem-report/problem-report.service";
import { DraftReportQuery } from "@repo/core/modules/problem-report/queries/draft-report/draft-report.query";
import type { DraftReportResponseDto } from "@repo/core/modules/problem-report/queries/draft-report/draft-report.response.dto";

@QueryHandler(DraftReportQuery)
@Injectable()
export class DraftReportQueryHandler implements IQueryHandler<DraftReportQuery> {
  public constructor(private readonly reports: ProblemReportService) {}

  public execute({
    sources,
  }: DraftReportQuery): Promise<DraftReportResponseDto> {
    return this.reports.draft(sources);
  }
}
