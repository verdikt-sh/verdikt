import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { SkipStepCommand } from "@repo/core/modules/flow/commands/skip-step/skip-step.command";
import type { StepTarget } from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowRunControlService } from "@repo/core/modules/flow/services/flow-run-control/flow-run-control.service";

@CommandHandler(SkipStepCommand)
@Injectable()
export class SkipStepCommandHandler implements ICommandHandler<SkipStepCommand> {
  public constructor(private readonly control: FlowRunControlService) {}

  public execute(command: SkipStepCommand): Promise<StepTarget | null> {
    return this.control.skip(command.props);
  }
}
