import { Command } from "@nestjs/cqrs";

export interface RevokeTrustProps {
  repoId: string | null;
}

export class RevokeTrustCommand extends Command<void> {
  public constructor(public readonly props: RevokeTrustProps) {
    super();
  }
}
