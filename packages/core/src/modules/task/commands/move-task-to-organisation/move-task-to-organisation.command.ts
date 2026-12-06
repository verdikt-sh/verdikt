import { Command } from "@nestjs/cqrs";

export interface MoveTaskToOrganisationProps {
  taskId: string;
  orgId: string;
}

export class MoveTaskToOrganisationCommand extends Command<void> {
  public constructor(public readonly props: MoveTaskToOrganisationProps) {
    super();
  }
}
