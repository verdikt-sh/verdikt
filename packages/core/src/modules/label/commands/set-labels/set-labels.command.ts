import { Command } from "@nestjs/cqrs";
import type { CommandActor } from "@repo/core/modules/session/session.service";
import type { Label } from "@repo/sdk/label";

export interface SetLabelsProps {
  taskId: string;
  set: readonly Label[];
  remove: readonly string[];
  filledBy: CommandActor | null;
}

export class SetLabelsCommand extends Command<void> {
  public constructor(public readonly props: SetLabelsProps) {
    super();
  }
}
