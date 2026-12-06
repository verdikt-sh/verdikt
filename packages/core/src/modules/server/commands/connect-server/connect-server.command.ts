import { Command } from "@nestjs/cqrs";
import type { ConnectServerResponseDto } from "@repo/core/modules/server/commands/connect-server/connect-server.response.dto";

export interface ConnectServerProps {
  server: string;
  email: string;
  password: string;
}

export class ConnectServerCommand extends Command<ConnectServerResponseDto> {
  public constructor(public readonly props: ConnectServerProps) {
    super();
  }
}
