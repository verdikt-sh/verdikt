import { Command } from "@nestjs/cqrs";

export interface RemoveNotifierToolProps {
  name: string;
}

export class RemoveNotifierToolCommand extends Command<void> {
  public constructor(public readonly props: RemoveNotifierToolProps) {
    super();
  }
}
