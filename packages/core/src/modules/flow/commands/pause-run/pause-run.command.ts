import { Command } from "@nestjs/cqrs";

export interface PauseRunProps {
  runId: string;
}

export class PauseRunCommand extends Command<boolean> {
  public constructor(public readonly props: PauseRunProps) {
    super();
  }
}
