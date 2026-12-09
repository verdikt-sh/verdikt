import type { TaskOwnership } from "@repo/core/modules/task/domain/task/task.aggregate";

export class TaskMovedToOrganisationEvent {
  public constructor(
    public readonly taskId: string,
    public readonly from: TaskOwnership,
    public readonly to: TaskOwnership,
  ) {}
}
