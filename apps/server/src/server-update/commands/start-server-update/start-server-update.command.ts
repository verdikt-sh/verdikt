import { Command } from "@nestjs/cqrs";

export interface StartServerUpdateProps {
  memberId: string;
  version: string;
}

export class StartServerUpdateCommand extends Command<void> {
  public constructor(public readonly props: StartServerUpdateProps) {
    super();
  }
}
