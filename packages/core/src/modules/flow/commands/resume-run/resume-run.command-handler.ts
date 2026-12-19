import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ResumeRunCommand } from "@repo/core/modules/flow/commands/resume-run/resume-run.command";
import type { StepTarget } from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowRunControlService } from "@repo/core/modules/flow/services/flow-run-control/flow-run-control.service";

@CommandHandler(ResumeRunCommand)
@Injectable()
export class ResumeRunCommandHandler implements ICommandHandler<ResumeRunCommand> {
  public constructor(private readonly control: FlowRunControlService) {}

  public execute(command: ResumeRunCommand): Promise<StepTarget | null> {
    return this.control.resume(command.props.runId);
  }
}
