import { Command } from "@nestjs/cqrs";

export interface AnswerStepProps {
  runId: string;
  seq: number;
  answer: string;
  fields: Readonly<Record<string, string>>;
}

export class AnswerStepCommand extends Command<boolean> {
  public constructor(public readonly props: AnswerStepProps) {
    super();
  }
}
