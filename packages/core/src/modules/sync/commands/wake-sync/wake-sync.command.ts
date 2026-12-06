import { Command } from "@nestjs/cqrs";

export interface WakeSyncProps {
  orgId: string | null;
}

export class WakeSyncCommand extends Command<void> {
  public constructor(public readonly props: WakeSyncProps) {
    super();
  }
}
