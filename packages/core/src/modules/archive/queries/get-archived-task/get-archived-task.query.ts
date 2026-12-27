import { Query } from "@nestjs/cqrs";
import type { GetArchivedTaskResponseDto } from "@repo/core/modules/archive/queries/get-archived-task/get-archived-task.response.dto";

export interface GetArchivedTaskProps {
  taskId: string;
}

export class GetArchivedTaskQuery extends Query<GetArchivedTaskResponseDto | null> {
  public constructor(public readonly props: GetArchivedTaskProps) {
    super();
  }
}
