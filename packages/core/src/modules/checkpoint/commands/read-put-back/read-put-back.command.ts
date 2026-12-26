import { Command } from "@nestjs/cqrs";

export class ReadPutBackCommand extends Command<void> {
  public constructor(public readonly props: { taskId: string }) {
    super();
  }
}
