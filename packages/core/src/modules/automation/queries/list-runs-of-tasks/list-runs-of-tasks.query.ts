import { Query } from "@nestjs/cqrs";
import type { RunOfTaskResponseDto } from "@repo/core/modules/automation/queries/list-runs-of-tasks/list-runs-of-tasks.response.dto";

export class ListRunsOfTasksQuery extends Query<RunOfTaskResponseDto[]> {
  public constructor(public readonly props: { taskIds: readonly string[] }) {
    super();
  }
}
