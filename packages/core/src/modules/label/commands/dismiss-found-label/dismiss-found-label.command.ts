import { Command } from "@nestjs/cqrs";

export interface DismissFoundLabelProps {
  taskId: string;
  key: string;
}

export class DismissFoundLabelCommand extends Command<void> {
  public constructor(public readonly props: DismissFoundLabelProps) {
    super();
  }
}
