import { Query } from "@nestjs/cqrs";

export class ListForegroundCommandsQuery extends Query<string[]> {
  public constructor(public readonly props: { taskId: string }) {
    super();
  }
}
