import { Command } from "@nestjs/cqrs";

export interface AcknowledgeServerUpdateProps {
  orgId: string;
}

export class AcknowledgeServerUpdateCommand extends Command<void> {
  public constructor(public readonly props: AcknowledgeServerUpdateProps) {
    super();
  }
}
