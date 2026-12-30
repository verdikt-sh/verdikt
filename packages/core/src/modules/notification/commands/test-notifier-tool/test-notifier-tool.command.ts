import { Command } from "@nestjs/cqrs";

export interface TestNotifierToolProps {
  name: string;
}

export class TestNotifierToolCommand extends Command<void> {
  public constructor(public readonly props: TestNotifierToolProps) {
    super();
  }
}
