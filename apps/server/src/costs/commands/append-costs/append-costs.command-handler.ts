import { Inject, Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";

import { AccountsService } from "~/accounts/accounts.service";
import { AppendCostsCommand } from "~/costs/commands/append-costs/append-costs.command";
import type { AppendCostsResponseDto } from "~/costs/commands/append-costs/append-costs.response.dto";
import {
  COST_REPOSITORY,
  type CostRepositoryPort,
} from "~/costs/database/cost.repository.port";

@CommandHandler(AppendCostsCommand)
@Injectable()
export class AppendCostsCommandHandler implements ICommandHandler<AppendCostsCommand> {
  public constructor(
    @Inject(COST_REPOSITORY) private readonly costs: CostRepositoryPort,
    private readonly accounts: AccountsService,
    private readonly clock: ClockService,
  ) {}

  public execute({
    props,
  }: AppendCostsCommand): Promise<AppendCostsResponseDto> {
    return this.costs.keep({
      ...props,
      organizationId: this.accounts.organizationId(),
      at: this.clock.now(),
    });
  }
}
