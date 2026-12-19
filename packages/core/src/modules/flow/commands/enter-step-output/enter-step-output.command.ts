import { Command } from "@nestjs/cqrs";

export interface EnterStepOutputProps {
  runId: string;
  seq: number;
  key: string;
  value: string;
}

export class EnterStepOutputCommand extends Command<boolean> {
  public constructor(public readonly props: EnterStepOutputProps) {
    super();
  }
}
