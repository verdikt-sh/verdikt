import { Query } from "@nestjs/cqrs";
import type { ProblemReportFields } from "@repo/core/modules/problem-report/problem-report.service";
import type { BuildBrowserUrlResponseDto } from "@repo/core/modules/problem-report/queries/build-browser-url/build-browser-url.response.dto";

export class BuildBrowserUrlQuery extends Query<BuildBrowserUrlResponseDto> {
  public constructor(public readonly report: ProblemReportFields) {
    super();
  }
}
