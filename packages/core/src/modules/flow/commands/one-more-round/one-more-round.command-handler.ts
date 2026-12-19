import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { OneMoreRoundCommand } from "@repo/core/modules/flow/commands/one-more-round/one-more-round.command";
import type { StepTarget } from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowService } from "@repo/core/modules/flow/flow.service";

@CommandHandler(OneMoreRoundCommand)
@Injectable()
export class OneMoreRoundCommandHandler implements ICommandHandler<OneMoreRoundCommand> {
  public constructor(private readonly flows: FlowService) {}

  public execute(command: OneMoreRoundCommand): Promise<StepTarget | null> {
    return this.flows.oneMoreRound(command.props);
  }
}
