import { Command } from "@nestjs/cqrs";

export interface StartSessionProps {
  sessionId: string;
  kept: boolean;
}

export class StartSessionCommand extends Command<void> {
  public constructor(public readonly props: StartSessionProps) {
    super();
  }
}
