import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ProblemReportService } from "@repo/core/modules/problem-report/problem-report.service";
import { ReadTrackerQuery } from "@repo/core/modules/problem-report/queries/read-tracker/read-tracker.query";
import type { ReadTrackerResponseDto } from "@repo/core/modules/problem-report/queries/read-tracker/read-tracker.response.dto";

@QueryHandler(ReadTrackerQuery)
@Injectable()
export class ReadTrackerQueryHandler implements IQueryHandler<ReadTrackerQuery> {
  public constructor(private readonly reports: ProblemReportService) {}

  public async execute(
    _query: ReadTrackerQuery,
  ): Promise<ReadTrackerResponseDto> {
    return { signedIn: await this.reports.signedIn() };
  }
}
