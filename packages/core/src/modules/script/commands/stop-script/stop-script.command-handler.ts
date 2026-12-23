import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { StopScriptCommand } from "@repo/core/modules/script/commands/stop-script/stop-script.command";
import type { StopScriptResponseDto } from "@repo/core/modules/script/commands/stop-script/stop-script.response.dto";
import { ScriptService } from "@repo/core/modules/script/script.service";

@CommandHandler(StopScriptCommand)
@Injectable()
export class StopScriptCommandHandler implements ICommandHandler<StopScriptCommand> {
  public constructor(private readonly scripts: ScriptService) {}

  public execute({ props }: StopScriptCommand): Promise<StopScriptResponseDto> {
    return this.scripts.stopped(props);
  }
}
