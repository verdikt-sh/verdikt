import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetCostReportQuery } from "@repo/core/modules/cost/queries/get-cost-report/get-cost-report.query";
import type { GetCostReportResponseDto } from "@repo/core/modules/cost/queries/get-cost-report/get-cost-report.response.dto";
import { CostReportService } from "@repo/core/modules/cost/services/cost-report/cost-report.service";

@QueryHandler(GetCostReportQuery)
@Injectable()
export class GetCostReportQueryHandler implements IQueryHandler<GetCostReportQuery> {
  public constructor(private readonly reports: CostReportService) {}

  public execute({
    props,
  }: GetCostReportQuery): Promise<GetCostReportResponseDto> {
    return this.reports.report(props);
  }
}
