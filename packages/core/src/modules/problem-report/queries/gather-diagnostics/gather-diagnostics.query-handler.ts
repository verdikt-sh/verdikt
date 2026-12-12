import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ProblemReportService } from "@repo/core/modules/problem-report/problem-report.service";
import { GatherDiagnosticsQuery } from "@repo/core/modules/problem-report/queries/gather-diagnostics/gather-diagnostics.query";
import type { GatherDiagnosticsResponseDto } from "@repo/core/modules/problem-report/queries/gather-diagnostics/gather-diagnostics.response.dto";

@QueryHandler(GatherDiagnosticsQuery)
@Injectable()
export class GatherDiagnosticsQueryHandler implements IQueryHandler<GatherDiagnosticsQuery> {
  public constructor(private readonly reports: ProblemReportService) {}

  public execute({
    request,
  }: GatherDiagnosticsQuery): Promise<GatherDiagnosticsResponseDto> {
    return this.reports.gatherDiagnostics(request);
  }
}
