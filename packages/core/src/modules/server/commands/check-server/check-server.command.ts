import { Command } from "@nestjs/cqrs";

export interface CheckServerProps {
  orgId: string;
}

export class CheckServerCommand extends Command<void> {
  public constructor(public readonly props: CheckServerProps) {
    super();
  }
}
