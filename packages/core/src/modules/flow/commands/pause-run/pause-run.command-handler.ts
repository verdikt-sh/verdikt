import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { PauseRunCommand } from "@repo/core/modules/flow/commands/pause-run/pause-run.command";
import { FlowRunControlService } from "@repo/core/modules/flow/services/flow-run-control/flow-run-control.service";

@CommandHandler(PauseRunCommand)
@Injectable()
export class PauseRunCommandHandler implements ICommandHandler<PauseRunCommand> {
  public constructor(private readonly control: FlowRunControlService) {}

  public execute(command: PauseRunCommand): Promise<boolean> {
    return this.control.pause(command.props.runId);
  }
}
