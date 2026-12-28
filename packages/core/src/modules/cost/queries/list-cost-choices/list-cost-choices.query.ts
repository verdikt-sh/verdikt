import { Query } from "@nestjs/cqrs";
import type { CostScope } from "@repo/core/modules/cost/domain/cost-report/cost-report.types";
import type { ListCostChoicesResponseDto } from "@repo/core/modules/cost/queries/list-cost-choices/list-cost-choices.response.dto";

export class ListCostChoicesQuery extends Query<ListCostChoicesResponseDto> {
  public constructor(public readonly props: CostScope) {
    super();
  }
}
