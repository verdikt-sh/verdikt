import { Command } from "@nestjs/cqrs";

export interface RejectStepProps {
  runId: string;
  seq: number;
}

export class RejectStepCommand extends Command<boolean> {
  public constructor(public readonly props: RejectStepProps) {
    super();
  }
}
