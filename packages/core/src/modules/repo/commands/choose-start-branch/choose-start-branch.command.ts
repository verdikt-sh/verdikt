import { Command } from "@nestjs/cqrs";

export interface ChooseStartBranchProps {
  repoId: string;
  ref: string;
}

export class ChooseStartBranchCommand extends Command<void> {
  public constructor(public readonly props: ChooseStartBranchProps) {
    super();
  }
}
