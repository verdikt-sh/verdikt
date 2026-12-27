import { Command } from "@nestjs/cqrs";
import type { Label } from "@repo/sdk/label";

export interface SetLabelsProps {
  taskId: string;
  set: readonly Label[];
  remove: readonly string[];
}

export class SetLabelsCommand extends Command<void> {
  public constructor(public readonly props: SetLabelsProps) {
    super();
  }
}
