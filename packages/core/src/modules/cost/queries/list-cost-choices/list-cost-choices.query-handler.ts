import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ListCostChoicesQuery } from "@repo/core/modules/cost/queries/list-cost-choices/list-cost-choices.query";
import type { ListCostChoicesResponseDto } from "@repo/core/modules/cost/queries/list-cost-choices/list-cost-choices.response.dto";
import { CostReportService } from "@repo/core/modules/cost/services/cost-report/cost-report.service";

@QueryHandler(ListCostChoicesQuery)
@Injectable()
export class ListCostChoicesQueryHandler implements IQueryHandler<ListCostChoicesQuery> {
  public constructor(private readonly reports: CostReportService) {}

  public execute({
    props,
  }: ListCostChoicesQuery): Promise<ListCostChoicesResponseDto> {
    return this.reports.choices(props);
  }
}
