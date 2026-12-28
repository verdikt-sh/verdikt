import { Command } from "@nestjs/cqrs";

export interface MarkSessionReadProps {
  sessionId: string;
}

export class MarkSessionReadCommand extends Command<void> {
  public constructor(public readonly props: MarkSessionReadProps) {
    super();
  }
}
