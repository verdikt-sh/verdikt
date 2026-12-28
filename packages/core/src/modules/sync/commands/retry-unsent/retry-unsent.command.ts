import { Command } from "@nestjs/cqrs";

export interface RetryUnsentProps {
  orgId: string;
  ids: readonly string[] | null;
}

export class RetryUnsentCommand extends Command<void> {
  public constructor(public readonly props: RetryUnsentProps) {
    super();
  }
}
