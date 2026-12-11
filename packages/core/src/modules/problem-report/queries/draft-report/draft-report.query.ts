import { Query } from "@nestjs/cqrs";
import type { DraftSources } from "@repo/core/modules/problem-report/problem-report.service";
import type { DraftReportResponseDto } from "@repo/core/modules/problem-report/queries/draft-report/draft-report.response.dto";

export class DraftReportQuery extends Query<DraftReportResponseDto> {
  public constructor(public readonly sources: DraftSources) {
    super();
  }
}
