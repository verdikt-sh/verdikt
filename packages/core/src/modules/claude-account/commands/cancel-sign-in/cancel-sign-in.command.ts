import { Command } from "@nestjs/cqrs";

export interface CancelSignInProps {
  accountId: string;
}

export class CancelSignInCommand extends Command<void> {
  public constructor(public readonly props: CancelSignInProps) {
    super();
  }
}
