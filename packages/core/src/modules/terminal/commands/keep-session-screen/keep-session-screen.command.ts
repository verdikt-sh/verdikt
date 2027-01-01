import { Command } from "@nestjs/cqrs";

export interface KeepSessionScreenProps {
  sessionId: string;
}

export class KeepSessionScreenCommand extends Command<boolean> {
  public constructor(public readonly props: KeepSessionScreenProps) {
    super();
  }
}
