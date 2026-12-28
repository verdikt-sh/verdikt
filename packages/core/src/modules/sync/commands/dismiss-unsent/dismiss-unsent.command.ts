import { Command } from "@nestjs/cqrs";

export interface DismissUnsentProps {
  orgId: string;
  id: string;
}

export class DismissUnsentCommand extends Command<void> {
  public constructor(public readonly props: DismissUnsentProps) {
    super();
  }
}
