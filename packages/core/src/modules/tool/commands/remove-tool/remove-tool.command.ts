import { Command } from "@nestjs/cqrs";

export interface RemoveToolProps {
  repoId: string | null;
  name: string;
  file: string;
}

export class RemoveToolCommand extends Command<void> {
  public constructor(public readonly props: RemoveToolProps) {
    super();
  }
}
