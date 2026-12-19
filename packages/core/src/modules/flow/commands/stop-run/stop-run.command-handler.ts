import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { StopRunCommand } from "@repo/core/modules/flow/commands/stop-run/stop-run.command";
import { FlowRunControlService } from "@repo/core/modules/flow/services/flow-run-control/flow-run-control.service";

@CommandHandler(StopRunCommand)
@Injectable()
export class StopRunCommandHandler implements ICommandHandler<StopRunCommand> {
  public constructor(private readonly control: FlowRunControlService) {}

  public execute(command: StopRunCommand): Promise<boolean> {
    return this.control.stop(command.props.runId);
  }
}
