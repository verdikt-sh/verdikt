import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { LeaveLaneOutCommand } from "@repo/core/modules/flow/commands/leave-lane-out/leave-lane-out.command";
import { FlowRunControlService } from "@repo/core/modules/flow/services/flow-run-control/flow-run-control.service";

@CommandHandler(LeaveLaneOutCommand)
@Injectable()
export class LeaveLaneOutCommandHandler implements ICommandHandler<LeaveLaneOutCommand> {
  public constructor(private readonly control: FlowRunControlService) {}

  public execute(command: LeaveLaneOutCommand): Promise<boolean> {
    return this.control.leaveLaneOut(command.props);
  }
}
