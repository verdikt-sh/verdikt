import { Query } from "@nestjs/cqrs";
import type { GetLeftConflictResponseDto } from "@repo/core/modules/variant/queries/get-left-conflict/get-left-conflict.response.dto";

export class GetLeftConflictQuery extends Query<GetLeftConflictResponseDto | null> {
  public constructor(public readonly props: { taskId: string }) {
    super();
  }
}
