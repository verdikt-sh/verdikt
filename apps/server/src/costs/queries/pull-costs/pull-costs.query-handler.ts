import { Inject, Injectable } from "@nestjs/common";
import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";

import { AccountsService } from "~/accounts/accounts.service";
import {
  COST_REPOSITORY,
  type CostRepositoryPort,
} from "~/costs/database/cost.repository.port";
import { PullCostsQuery } from "~/costs/queries/pull-costs/pull-costs.query";
import type { PullCostsResponseDto } from "~/costs/queries/pull-costs/pull-costs.response.dto";

@QueryHandler(PullCostsQuery)
@Injectable()
export class PullCostsQueryHandler implements IQueryHandler<PullCostsQuery> {
  public constructor(
    @Inject(COST_REPOSITORY) private readonly costs: CostRepositoryPort,
    private readonly accounts: AccountsService,
  ) {}

  public execute({ props }: PullCostsQuery): Promise<PullCostsResponseDto> {
    return this.costs.after({
      ...props,
      organizationId: this.accounts.organizationId(),
    });
  }
}
