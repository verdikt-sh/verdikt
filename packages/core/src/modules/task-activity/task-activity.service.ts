import { Inject, Injectable } from "@nestjs/common";
import type { SyncOutbox } from "@repo/core/libs/sync/sync-outbox";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  TASK_ACTIVITY_REPOSITORY,
  type TaskActivityRepositoryPort,
} from "@repo/core/modules/task-activity/database/task-activity/task-activity.repository.port";
import type { TaskActivity } from "@repo/core/modules/task-activity/domain/task-activity/task-activity.types";
import {
  type MemberActivity,
  memberActivityOf,
} from "@repo/core/modules/task-activity/mappers/task-activity.mapper";
import { MemberTaskActivityService } from "@repo/core/modules/task-activity/services/member-task-activity/member-task-activity.service";
import { TaskActivityOutboxService } from "@repo/core/modules/task-activity/services/task-activity-outbox/task-activity-outbox.service";
import { TaskActivityReadService } from "@repo/core/modules/task-activity/services/task-activity-read/task-activity-read.service";

export { ACTIVITY_THROTTLE_MS } from "@repo/core/modules/task-activity/services/task-activity-recorder/task-activity-recorder.service";
export { TaskActivityChangedEvent } from "@repo/core/modules/task-activity/domain/task-activity/task-activity-changed.event";
export { TaskActivitySavedEvent } from "@repo/core/modules/task-activity/domain/task-activity/task-activity-saved.event";
export type {
  ActivityFlow,
  TaskActivity,
} from "@repo/core/modules/task-activity/domain/task-activity/task-activity.types";

export interface PulledActivityRows {
  orgId: string;
  rows: readonly Readonly<Record<string, unknown>>[];
}

@Injectable()
export class TaskActivityService {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly outbox: TaskActivityOutboxService,
    @Inject(TASK_ACTIVITY_REPOSITORY)
    private readonly activities: TaskActivityRepositoryPort,
    private readonly members: MemberTaskActivityService,
    private readonly reader: TaskActivityReadService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "task-activity" });
  }

  public syncOutboxes(): readonly SyncOutbox[] {
    return [this.outbox];
  }

  public async applyRemote({
    orgId,
    rows,
  }: PulledActivityRows): Promise<Set<string>> {
    const read = rows.flatMap((row): MemberActivity[] => {
      const activity = memberActivityOf(row);
      if (activity === null) {
        this.logger.warn(
          "a pulled task activity could not be read, it is skipped",
        );
        return [];
      }
      return [activity];
    });
    await this.members.upsert({
      orgId,
      rows: read.filter(({ deleted }) => !deleted),
    });
    await this.members.remove(
      read.filter(({ deleted }) => deleted).map(({ id }) => id),
    );
    return new Set(read.map(({ id }) => id));
  }

  public forgetMemberTasks(taskIds: Iterable<string>): Promise<void> {
    return this.members.remove([...taskIds]);
  }

  public async leaveOrganisation(orgId: string): Promise<void> {
    await this.activities.forgetOrganisation(orgId);
    await this.members.forgetOrganisation(orgId);
  }

  public forgetTasks(taskIds: readonly string[]): Promise<void> {
    return this.activities.forgetTasks(taskIds);
  }

  public ofTasks(
    taskIds: readonly string[],
  ): Promise<Map<string, TaskActivity>> {
    return this.reader.liveOf(taskIds);
  }

  public ofMemberTasks(
    orgId: string,
    taskIds: readonly string[] | null,
  ): Promise<Map<string, TaskActivity>> {
    return this.members.of(orgId, taskIds);
  }
}
