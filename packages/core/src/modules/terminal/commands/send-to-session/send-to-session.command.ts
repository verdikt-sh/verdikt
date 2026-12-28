import { Command } from "@nestjs/cqrs";

export interface SendToSessionProps {
  sessionId: string;
  text: string;
}

export class SendToSessionCommand extends Command<void> {
  public constructor(public readonly props: SendToSessionProps) {
    super();
  }
}
