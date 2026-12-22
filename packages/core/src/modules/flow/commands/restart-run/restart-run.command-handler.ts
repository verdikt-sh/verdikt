import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { RestartRunCommand } from "@repo/core/modules/flow/commands/restart-run/restart-run.command";
import type { StepTarget } from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowRunControlService } from "@repo/core/modules/flow/services/flow-run-control/flow-run-control.service";

@CommandHandler(RestartRunCommand)
@Injectable()
export class RestartRunCommandHandler implements ICommandHandler<RestartRunCommand> {
  public constructor(private readonly control: FlowRunControlService) {}

  public execute(command: RestartRunCommand): Promise<StepTarget | null> {
    return this.control.restart(command.props);
  }
}
