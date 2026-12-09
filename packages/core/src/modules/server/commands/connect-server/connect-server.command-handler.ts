import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ConnectServerCommand } from "@repo/core/modules/server/commands/connect-server/connect-server.command";
import type { ConnectServerResponseDto } from "@repo/core/modules/server/commands/connect-server/connect-server.response.dto";
import { ServerService } from "@repo/core/modules/server/server.service";

@CommandHandler(ConnectServerCommand)
@Injectable()
export class ConnectServerCommandHandler implements ICommandHandler<ConnectServerCommand> {
  public constructor(private readonly server: ServerService) {}

  public execute({
    props,
  }: ConnectServerCommand): Promise<ConnectServerResponseDto> {
    return this.server.connect(props);
  }
}
