import { Command } from "@nestjs/cqrs";

export interface RenameAccountProps {
  name: string;
}

export class RenameAccountCommand extends Command<void> {
  public constructor(public readonly props: RenameAccountProps) {
    super();
  }
}
