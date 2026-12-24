import { Command } from "@nestjs/cqrs";

export interface DisconnectRepoProps {
  repoId: string;
}

export class DisconnectRepoCommand extends Command<void> {
  public constructor(public readonly props: DisconnectRepoProps) {
    super();
  }
}
