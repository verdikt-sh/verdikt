import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { RemoveToolCommand } from "@repo/core/modules/tool/commands/remove-tool/remove-tool.command";
import { ToolService } from "@repo/core/modules/tool/tool.service";

@CommandHandler(RemoveToolCommand)
@Injectable()
export class RemoveToolCommandHandler implements ICommandHandler<RemoveToolCommand> {
  public constructor(private readonly tools: ToolService) {}

  public execute({ props }: RemoveToolCommand): Promise<void> {
    return this.tools.remove(props);
  }
}
