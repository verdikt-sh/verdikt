import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { EnterStepOutputCommand } from "@repo/core/modules/flow/commands/enter-step-output/enter-step-output.command";
import { FlowService } from "@repo/core/modules/flow/flow.service";

@CommandHandler(EnterStepOutputCommand)
@Injectable()
export class EnterStepOutputCommandHandler implements ICommandHandler<EnterStepOutputCommand> {
  public constructor(private readonly flows: FlowService) {}

  public execute(command: EnterStepOutputCommand): Promise<boolean> {
    return this.flows.enterOutput(command.props);
  }
}
