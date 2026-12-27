import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";

import { AccountsService } from "~/accounts/accounts.service";
import { ForgetCostsCommand } from "~/costs/commands/forget-costs/forget-costs.command";
import type { ForgetCostsResponseDto } from "~/costs/commands/forget-costs/forget-costs.response.dto";
import { CostRepository } from "~/costs/database/cost.repository";

@CommandHandler(ForgetCostsCommand)
@Injectable()
export class ForgetCostsCommandHandler implements ICommandHandler<ForgetCostsCommand> {
  public constructor(
    private readonly costs: CostRepository,
    private readonly accounts: AccountsService,
    private readonly clock: ClockService,
  ) {}

  public execute({
    props,
  }: ForgetCostsCommand): Promise<ForgetCostsResponseDto> {
    return this.costs.forget({
      ...props,
      organizationId: this.accounts.organizationId(),
      at: this.clock.now(),
    });
  }
}
