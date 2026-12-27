import { Query } from "@nestjs/cqrs";
import type { CostReportAsk } from "@repo/core/modules/cost/domain/cost-report/cost-report.types";
import type { GetCostReportResponseDto } from "@repo/core/modules/cost/queries/get-cost-report/get-cost-report.response.dto";

export class GetCostReportQuery extends Query<GetCostReportResponseDto> {
  public constructor(public readonly props: CostReportAsk) {
    super();
  }
}
