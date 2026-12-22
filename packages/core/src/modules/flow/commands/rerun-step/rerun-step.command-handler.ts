import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { RerunStepCommand } from "@repo/core/modules/flow/commands/rerun-step/rerun-step.command";
import type { StepTarget } from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowService } from "@repo/core/modules/flow/flow.service";

@CommandHandler(RerunStepCommand)
@Injectable()
export class RerunStepCommandHandler implements ICommandHandler<RerunStepCommand> {
  public constructor(private readonly flows: FlowService) {}

  public execute(command: RerunStepCommand): Promise<StepTarget | null> {
    return this.flows.rerunStep(command.props);
  }
}
