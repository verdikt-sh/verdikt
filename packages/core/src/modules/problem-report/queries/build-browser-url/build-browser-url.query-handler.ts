import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ProblemReportService } from "@repo/core/modules/problem-report/problem-report.service";
import { BuildBrowserUrlQuery } from "@repo/core/modules/problem-report/queries/build-browser-url/build-browser-url.query";
import type { BuildBrowserUrlResponseDto } from "@repo/core/modules/problem-report/queries/build-browser-url/build-browser-url.response.dto";

@QueryHandler(BuildBrowserUrlQuery)
@Injectable()
export class BuildBrowserUrlQueryHandler implements IQueryHandler<BuildBrowserUrlQuery> {
  public constructor(private readonly reports: ProblemReportService) {}

  public execute({
    report,
  }: BuildBrowserUrlQuery): Promise<BuildBrowserUrlResponseDto> {
    return Promise.resolve(this.reports.formLink(report));
  }
}
