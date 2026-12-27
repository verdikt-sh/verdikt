import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { StopToolCallCommand } from "@repo/core/modules/tool/commands/stop-tool-call/stop-tool-call.command";
import { ToolService } from "@repo/core/modules/tool/tool.service";

@CommandHandler(StopToolCallCommand)
@Injectable()
export class StopToolCallCommandHandler implements ICommandHandler<StopToolCallCommand> {
  public constructor(private readonly tools: ToolService) {}

  public execute({ props }: StopToolCallCommand): Promise<void> {
    return this.tools.stop(props.callId);
  }
}
