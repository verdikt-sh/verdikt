import { Query } from "@nestjs/cqrs";
import type { GetTaskStartResponseDto } from "@repo/core/modules/repo/queries/get-task-start/get-task-start.response.dto";

export interface GetTaskStartProps {
  repoId: string;
  taskId: string;
}

export class GetTaskStartQuery extends Query<GetTaskStartResponseDto> {
  public constructor(public readonly props: GetTaskStartProps) {
    super();
  }
}
