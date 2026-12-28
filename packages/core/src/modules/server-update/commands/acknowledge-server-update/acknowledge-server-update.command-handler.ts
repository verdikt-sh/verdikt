import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { AcknowledgeServerUpdateCommand } from "@repo/core/modules/server-update/commands/acknowledge-server-update/acknowledge-server-update.command";
import { ServerUpdateService } from "@repo/core/modules/server-update/server-update.service";

@CommandHandler(AcknowledgeServerUpdateCommand)
@Injectable()
export class AcknowledgeServerUpdateCommandHandler implements ICommandHandler<AcknowledgeServerUpdateCommand> {
  public constructor(private readonly updates: ServerUpdateService) {}

  public execute({ props }: AcknowledgeServerUpdateCommand): Promise<void> {
    return this.updates.acknowledge(props.orgId);
  }
}
