import { Query } from "@nestjs/cqrs";

export class GetPutBackQuery extends Query<boolean> {
  public constructor(public readonly props: { taskId: string }) {
    super();
  }
}
