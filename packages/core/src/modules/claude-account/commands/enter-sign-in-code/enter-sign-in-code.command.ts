import { Command } from "@nestjs/cqrs";

export interface EnterSignInCodeProps {
  accountId: string;
  code: string;
}

export class EnterSignInCodeCommand extends Command<void> {
  public constructor(public readonly props: EnterSignInCodeProps) {
    super();
  }
}
