import { Command } from "@nestjs/cqrs";

export interface DisconnectProps {
  orgId: string;
}

export class DisconnectCommand extends Command<void> {
  public constructor(public readonly props: DisconnectProps) {
    super();
  }
}
