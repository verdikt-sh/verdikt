import type { SyncWriter } from "@repo/core/libs/sync/sync-outbox";
import {
  TASK_ACTIVITY_REPOSITORY,
  type TaskActivityRepositoryPort,
} from "@repo/core/modules/task-activity/database/task-activity/task-activity.repository.port";
import {
  type ActivityRecord,
  TaskActivityAggregate,
} from "@repo/core/modules/task-activity/domain/task-activity/task-activity.aggregate";
import {
  type DocumentBed,
  documentTaskId,
} from "@repo/core/test-utils/document-testing";

interface ActivityWrite {
  bed: DocumentBed;
  index: number;
  writer: SyncWriter;
}

function activityOf(writer: SyncWriter, sessions: number): ActivityRecord {
  return {
    ...writer,
    visibility: "organization",
    shared: {
      flow: null,
      sessions,
      working: 0,
      needsInput: 0,
      failed: 0,
      unread: 0,
    },
  };
}

function activitiesOf(bed: DocumentBed): TaskActivityRepositoryPort {
  return bed.module.get<symbol, TaskActivityRepositoryPort>(
    TASK_ACTIVITY_REPOSITORY,
  );
}

async function writtenActivity({
  bed,
  index,
}: ActivityWrite): Promise<TaskActivityAggregate> {
  const activity = await activitiesOf(bed).getById(documentTaskId(index));
  if (activity === null) {
    throw new Error(`no activity at ${String(index)}`);
  }
  return activity;
}

export async function writeActivity({
  bed,
  index,
  writer,
}: ActivityWrite): Promise<string> {
  const taskId = documentTaskId(index);
  await activitiesOf(bed).save(
    TaskActivityAggregate.record({
      taskId,
      ...activityOf(writer, 1),
      at: bed.clock.now(),
    }),
  );
  return taskId;
}

export async function changeActivity(context: ActivityWrite): Promise<void> {
  const { bed, writer } = context;
  const activity = await writtenActivity(context);
  activity.update(
    activityOf(writer, activity.shared.sessions + 1),
    bed.clock.now(),
  );
  await activitiesOf(bed).save(activity);
}

export async function deleteActivity(context: ActivityWrite): Promise<void> {
  const { bed } = context;
  const activity = await writtenActivity(context);
  activity.delete(bed.clock.now());
  await activitiesOf(bed).save(activity);
}
