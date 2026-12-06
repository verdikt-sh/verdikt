import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { CheckServerCommand } from "@repo/core/modules/server/commands/check-server/check-server.command";
import { ServerService } from "@repo/core/modules/server/server.service";

@CommandHandler(CheckServerCommand)
@Injectable()
export class CheckServerCommandHandler implements ICommandHandler<CheckServerCommand> {
  public constructor(private readonly server: ServerService) {}

  public async execute({ props }: CheckServerCommand): Promise<void> {
    await this.server.check(props.orgId);
  }
}
