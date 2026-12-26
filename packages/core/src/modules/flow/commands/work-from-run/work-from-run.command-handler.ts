import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { WorkFromRunCommand } from "@repo/core/modules/flow/commands/work-from-run/work-from-run.command";
import { FlowRunReturnService } from "@repo/core/modules/flow/services/flow-run-return/flow-run-return.service";

@CommandHandler(WorkFromRunCommand)
@Injectable()
export class WorkFromRunCommandHandler implements ICommandHandler<WorkFromRunCommand> {
  public constructor(private readonly returns: FlowRunReturnService) {}

  public execute({ props }: WorkFromRunCommand): Promise<string | null> {
    return this.returns.workFrom(props);
  }
}
