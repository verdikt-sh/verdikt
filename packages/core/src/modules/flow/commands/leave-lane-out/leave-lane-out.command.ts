import { Command } from "@nestjs/cqrs";

export interface LeaveLaneOutProps {
  runId: string;
  seq: number;
  lane: string;
}

export class LeaveLaneOutCommand extends Command<boolean> {
  public constructor(public readonly props: LeaveLaneOutProps) {
    super();
  }
}
