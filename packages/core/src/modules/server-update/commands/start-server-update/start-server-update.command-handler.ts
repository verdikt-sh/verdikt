import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { StartServerUpdateCommand } from "@repo/core/modules/server-update/commands/start-server-update/start-server-update.command";
import { ServerUpdateService } from "@repo/core/modules/server-update/server-update.service";

@CommandHandler(StartServerUpdateCommand)
@Injectable()
export class StartServerUpdateCommandHandler implements ICommandHandler<StartServerUpdateCommand> {
  public constructor(private readonly updates: ServerUpdateService) {}

  public execute({ props }: StartServerUpdateCommand): Promise<void> {
    return this.updates.start(props.orgId, props.version);
  }
}
