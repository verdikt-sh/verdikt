import { Command } from "@nestjs/cqrs";

export interface StopToolCallProps {
  callId: string;
}

export class StopToolCallCommand extends Command<void> {
  public constructor(public readonly props: StopToolCallProps) {
    super();
  }
}
