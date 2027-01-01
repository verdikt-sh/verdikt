import { Command } from "@nestjs/cqrs";

export interface UndoRemovalProps {
  removalId: string;
}

export class UndoRemovalCommand extends Command<void> {
  public constructor(public readonly props: UndoRemovalProps) {
    super();
  }
}
