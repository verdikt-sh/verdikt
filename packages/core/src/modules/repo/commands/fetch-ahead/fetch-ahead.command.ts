import { Command } from "@nestjs/cqrs";

export interface FetchAheadProps {
  repoId: string;
  startRef: string | null;
}

export class FetchAheadCommand extends Command<void> {
  public constructor(public readonly props: FetchAheadProps) {
    super();
  }
}
