import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ContinueStepCommand } from "@repo/core/modules/flow/commands/continue-step/continue-step.command";
import type { StepTarget } from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowRunControlService } from "@repo/core/modules/flow/services/flow-run-control/flow-run-control.service";

@CommandHandler(ContinueStepCommand)
@Injectable()
export class ContinueStepCommandHandler implements ICommandHandler<ContinueStepCommand> {
  public constructor(private readonly control: FlowRunControlService) {}

  public execute(command: ContinueStepCommand): Promise<StepTarget | null> {
    return this.control.continue(command.props);
  }
}
