import { Query } from "@nestjs/cqrs";
import type { DiagnosticsRequest } from "@repo/core/modules/problem-report/problem-report.service";
import type { GatherDiagnosticsResponseDto } from "@repo/core/modules/problem-report/queries/gather-diagnostics/gather-diagnostics.response.dto";

export class GatherDiagnosticsQuery extends Query<GatherDiagnosticsResponseDto> {
  public constructor(public readonly request: DiagnosticsRequest) {
    super();
  }
}
