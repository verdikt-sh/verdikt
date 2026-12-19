import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { SyncOutbox } from "@repo/core/libs/sync/sync-outbox";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import {
  TASK_ACTIVITY_REPOSITORY,
  type TaskActivityRepositoryPort,
} from "@repo/core/modules/task-activity/database/task-activity/task-activity.repository.port";
import { ACTIVITY_THROTTLE_MS } from "@repo/core/modules/task-activity/services/task-activity-recorder/task-activity-recorder.service";
import { TaskActivityService } from "@repo/core/modules/task-activity/task-activity.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { deleteTask } from "@repo/core/test-utils/archive-testing";
import { documentTaskId } from "@repo/core/test-utils/document-testing";
import {
  bootTeam,
  connectTeam,
  pullTheirs,
  TEAM_ME,
  TEAM_ORG,
  boardCards,
  type TeamBed,
  THEIR_OWNER,
  theirTask,
  theirTaskId,
} from "@repo/core/test-utils/team-testing";
import { TASK_ACTIVITY_FEATURE } from "@repo/server-contract/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";

const PULLED = "2026-11-02T09:00:00.000Z";

function memberActivity(
  index: number,
  change: Partial<Record<string, unknown>> = {},
): Record<string, unknown> {
  return {
    id: theirTaskId(index),
    owner: THEIR_OWNER,
    updatedAt: PULLED,
    deletedAt: null,
    flowName: "ship",
    personal: false,
    runStatus: "running",
    stepName: "review",
    stepRound: 2,
    stepIndex: 4,
    stepCount: 8,
    sessions: 2,
    working: 1,
    needsInput: 0,
    failed: 0,
    ...change,
  };
}

async function activityOnCard(bed: TeamBed, taskId: string) {
  return (await boardCards(bed)).find((card) => card.taskId === taskId)
    ?.activity;
}

function activityOutbox(bed: TeamBed): SyncOutbox {
  const [outbox] = bed.module.get(TaskActivityService).syncOutboxes();
  if (outbox === undefined) {
    throw new Error("no task activity outbox");
  }
  return outbox;
}

async function createMyTask(bed: TeamBed): Promise<void> {
  await bed.module
    .get(PreferenceService)
    .attachOrganisation({ orgId: TEAM_ORG, owner: TEAM_ME });
  await bed.createTask({ index: 1, title: "Fix the login", orgId: TEAM_ORG });
}

describe("TaskActivityService, on SQLite", () => {
  let directory: string;
  let bed: TeamBed;

  async function boot(features: readonly string[] = []): Promise<TeamBed> {
    directory = await mkdtemp(join(tmpdir(), "verdikt-task-activity-"));
    bed = await bootTeam({ directory, features });
    return bed;
  }

  afterEach(async () => {
    vi.useRealTimers();
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("shows a member's pulled activity on their card, and none once it is deleted", async () => {
    await boot();
    await connectTeam(bed);
    await pullTheirs(bed, { tasks: [theirTask(1)] });
    const activities = bed.module.get(TaskActivityService);

    const applied = await activities.applyRemote({
      orgId: TEAM_ORG,
      rows: [memberActivity(1)],
    });

    expect(applied).toEqual(new Set([theirTaskId(1)]));
    await expect(activityOnCard(bed, theirTaskId(1))).resolves.toEqual({
      flow: {
        name: "ship",
        personal: false,
        status: "running",
        step: "review",
        round: 2,
        index: 4,
        count: 8,
      },
      sessions: 2,
      working: 1,
      needsInput: 0,
      failed: 0,
      unread: 0,
    });

    await activities.applyRemote({
      orgId: TEAM_ORG,
      rows: [memberActivity(1, { deletedAt: PULLED })],
    });

    await expect(activityOnCard(bed, theirTaskId(1))).resolves.toBeNull();
  });

  it("shows a member's personal flow without its names", async () => {
    await boot();
    await connectTeam(bed);
    await pullTheirs(bed, { tasks: [theirTask(1)] });

    await bed.module.get(TaskActivityService).applyRemote({
      orgId: TEAM_ORG,
      rows: [
        memberActivity(1, { personal: true, flowName: null, stepName: null }),
      ],
    });

    await expect(activityOnCard(bed, theirTaskId(1))).resolves.toMatchObject({
      flow: { name: null, personal: true, step: null },
    });
  });

  it("skips a member's personal flow that carries its names", async () => {
    await boot();
    await connectTeam(bed);
    await pullTheirs(bed, { tasks: [theirTask(1)] });

    await bed.module.get(TaskActivityService).applyRemote({
      orgId: TEAM_ORG,
      rows: [memberActivity(1, { personal: true })],
    });

    await expect(activityOnCard(bed, theirTaskId(1))).resolves.toBeNull();
  });

  it("skips a pulled activity it cannot read", async () => {
    await boot();
    await connectTeam(bed);
    await pullTheirs(bed, { tasks: [theirTask(1)] });

    const applied = await bed.module.get(TaskActivityService).applyRemote({
      orgId: TEAM_ORG,
      rows: [memberActivity(1, { sessions: -1 })],
    });

    expect(applied).toEqual(new Set());
    await expect(activityOnCard(bed, theirTaskId(1))).resolves.toBeNull();
  });

  it("forgets the pulled activities of an organisation it leaves", async () => {
    await boot();
    await connectTeam(bed);
    await pullTheirs(bed, { tasks: [theirTask(1)] });
    const activities = bed.module.get(TaskActivityService);
    await activities.applyRemote({
      orgId: TEAM_ORG,
      rows: [memberActivity(1)],
    });

    await activities.leaveOrganisation(TEAM_ORG);

    await expect(activities.ofMemberTasks(TEAM_ORG, null)).resolves.toEqual(
      new Map(),
    );
  });

  it("queues the activity of my task for a server that takes it", async () => {
    await boot([TASK_ACTIVITY_FEATURE]);
    await connectTeam(bed);
    const outbox = activityOutbox(bed);
    await outbox.open(TEAM_ORG);

    await createMyTask(bed);

    await vi.waitFor(async () => {
      expect(await outbox.waiting(TEAM_ORG)).toBe(1);
    });
    const [entry] = await outbox.outboxPage(TEAM_ORG, 10);
    expect(entry?.args).toMatchObject({
      id: documentTaskId(1),
      flowName: null,
      personal: false,
      runStatus: null,
      sessions: 1,
      working: 0,
      needsInput: 0,
      failed: 0,
    });
  });

  it("queues the activity of my personal task once it moves into the organisation", async () => {
    await boot([TASK_ACTIVITY_FEATURE]);
    await connectTeam(bed);
    const outbox = activityOutbox(bed);
    await outbox.open(TEAM_ORG);
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout"],
      shouldAdvanceTime: true,
    });
    await bed.createTask({ index: 1, title: "Fix the login" });
    await vi.waitFor(async () => {
      await expect(
        bed.module
          .get<TaskActivityRepositoryPort>(TASK_ACTIVITY_REPOSITORY)
          .getById(documentTaskId(1)),
      ).resolves.not.toBeNull();
    });
    await bed.module
      .get(PreferenceService)
      .attachOrganisation({ orgId: TEAM_ORG, owner: TEAM_ME });

    await bed.module
      .get(TaskService)
      .moveToOrganisation({ taskId: documentTaskId(1), orgId: TEAM_ORG });
    await vi.advanceTimersByTimeAsync(ACTIVITY_THROTTLE_MS);

    await vi.waitFor(async () => {
      expect(await outbox.waiting(TEAM_ORG)).toBe(1);
    });
    const [entry] = await outbox.outboxPage(TEAM_ORG, 10);
    expect(entry?.args).toMatchObject({ id: documentTaskId(1), sessions: 1 });
  });

  it("queues the removal of the activity of a task I delete", async () => {
    await boot([TASK_ACTIVITY_FEATURE]);
    await connectTeam(bed);
    const outbox = activityOutbox(bed);
    await outbox.open(TEAM_ORG);
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout"],
      shouldAdvanceTime: true,
    });
    await createMyTask(bed);
    await vi.waitFor(async () => {
      expect(await outbox.waiting(TEAM_ORG)).toBe(1);
    });

    await deleteTask(bed.module, {
      taskId: documentTaskId(1),
      at: new Date(PULLED),
    });
    await vi.advanceTimersByTimeAsync(ACTIVITY_THROTTLE_MS);

    await vi.waitFor(async () => {
      const [entry] = await outbox.outboxPage(TEAM_ORG, 10);
      expect(entry?.args).toMatchObject({
        id: documentTaskId(1),
        deletedAt: expect.any(String),
      });
    });
    const removed = await bed.module
      .get<TaskActivityRepositoryPort>(TASK_ACTIVITY_REPOSITORY)
      .getById(documentTaskId(1));
    expect(removed?.deletedAt).toEqual(expect.any(Date));
  });

  it("deletes an activity softly and queues its removal", async () => {
    await boot([TASK_ACTIVITY_FEATURE]);
    const outbox = activityOutbox(bed);
    const activities = bed.module.get<TaskActivityRepositoryPort>(
      TASK_ACTIVITY_REPOSITORY,
    );
    await createMyTask(bed);
    await vi.waitFor(async () => {
      await expect(
        activities.getById(documentTaskId(1)),
      ).resolves.not.toBeNull();
    });
    await outbox.open(TEAM_ORG);
    const activity = await activities.getById(documentTaskId(1));
    if (activity === null) {
      throw new Error("no activity");
    }
    await expect(activities.delete(activity)).rejects.toThrow(
      "must be deleted before its repository deletes it",
    );

    activity.delete(new Date(PULLED));

    await expect(activities.delete(activity)).resolves.toBe(true);
    await expect(activities.delete(activity)).resolves.toBe(false);
    await expect(outbox.waiting(TEAM_ORG)).resolves.toBe(1);
    const removed = await activities.getById(documentTaskId(1));
    expect(removed?.deletedAt).toEqual(new Date(PULLED));
  });

  it("keeps the queued activity while the server's features are not known", async () => {
    await boot([TASK_ACTIVITY_FEATURE]);
    const outbox = activityOutbox(bed);
    await outbox.open(TEAM_ORG);
    await createMyTask(bed);
    await vi.waitFor(async () => {
      expect(await outbox.waiting(TEAM_ORG)).toBe(1);
    });

    await expect(outbox.outboxPage(TEAM_ORG, 10)).resolves.toEqual([]);
    await expect(outbox.waiting(TEAM_ORG)).resolves.toBe(1);
  });

  it("queues the uploaded activity while the server's features are not known", async () => {
    await boot([TASK_ACTIVITY_FEATURE]);
    const outbox = activityOutbox(bed);
    await createMyTask(bed);
    await vi.waitFor(async () => {
      await expect(
        bed.module
          .get<TaskActivityRepositoryPort>(TASK_ACTIVITY_REPOSITORY)
          .getById(documentTaskId(1)),
      ).resolves.not.toBeNull();
    });
    await outbox.open(TEAM_ORG);

    await expect(
      outbox.uploadPage({
        orgId: TEAM_ORG,
        since: null,
        after: null,
        limit: 10,
      }),
    ).resolves.toEqual([]);

    await expect(outbox.waiting(TEAM_ORG)).resolves.toBe(1);
  });

  it("sends nothing to a server that does not take the activity of tasks", async () => {
    await boot();
    await connectTeam(bed);
    const outbox = activityOutbox(bed);
    await outbox.open(TEAM_ORG);
    await createMyTask(bed);
    await vi.waitFor(async () => {
      expect(await outbox.waiting(TEAM_ORG)).toBe(1);
    });

    await expect(outbox.outboxPage(TEAM_ORG, 10)).resolves.toEqual([]);
    await expect(outbox.waiting(TEAM_ORG)).resolves.toBe(0);
    await expect(
      outbox.uploadCount({ orgId: TEAM_ORG, since: null }),
    ).resolves.toBe(0);
  });
});
