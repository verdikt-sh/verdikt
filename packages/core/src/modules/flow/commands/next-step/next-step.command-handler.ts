import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { NextStepCommand } from "@repo/core/modules/flow/commands/next-step/next-step.command";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import type { FlowRunResponseDto } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.response.dto";

@CommandHandler(NextStepCommand)
@Injectable()
export class NextStepCommandHandler implements ICommandHandler<NextStepCommand> {
  public constructor(private readonly flows: FlowService) {}

  public execute(command: NextStepCommand): Promise<FlowRunResponseDto> {
    return this.flows.next(command.props);
  }
}
