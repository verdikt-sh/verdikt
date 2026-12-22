import { Command } from "@nestjs/cqrs";

export interface StopRunProps {
  runId: string;
}

export class StopRunCommand extends Command<boolean> {
  public constructor(public readonly props: StopRunProps) {
    super();
  }
}
