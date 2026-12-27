import { SetLabelsCommand } from "@repo/core/modules/label/commands/set-labels/set-labels.command";
import {
  LABEL_SET_REPOSITORY,
  type LabelSetRepositoryPort,
} from "@repo/core/modules/label/database/label-set/label-set.repository.port";
import { LabelService } from "@repo/core/modules/label/label.service";
import { ListTaskLabelsQuery } from "@repo/core/modules/label/queries/list-task-labels/list-task-labels.query";
import { ListUsedLabelsQuery } from "@repo/core/modules/label/queries/list-used-labels/list-used-labels.query";
import type { LabelledTaskView } from "@repo/core/modules/label/services/label-read/label-read.service";
import { LabelWatchService } from "@repo/core/modules/label/services/label-watch/label-watch.service";
import { documentTaskId } from "@repo/core/test-utils/document-testing";
import {
  becomeAdmin,
  holdPickedUpTask,
  labelOf,
  leaveTheOrganisation,
  pullFromAColleague,
  shareTask,
  takeTaskBack,
} from "@repo/core/test-utils/label-testing";
import { COLLEAGUE_ID } from "@repo/core/test-utils/sync-delivery-server";
import {
  bootSyncDelivery,
  type SyncDeliveryBed,
} from "@repo/core/test-utils/sync-delivery-testing";
import { pullTheirTask, theirTaskId } from "@repo/core/test-utils/team-testing";
import { labelText } from "@repo/sdk/label";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = documentTaskId(1);
const OTHER_TASK = documentTaskId(2);
const MY_SHARED_TASK = documentTaskId(3);
const THEIR_TASK = theirTaskId(1);

describe("the labels of the tasks", () => {
  let bed: SyncDeliveryBed;

  beforeEach(async () => {
    bed = await bootSyncDelivery({ restarts: true, keepsDisk: true });
    await bed.connect();
    await bed.core.createTask({
      index: 1,
      title: "Fix the login",
      orgId: null,
    });
  });

  afterEach(async () => {
    await bed.close();
  });

  function set(taskId: string, ...texts: readonly string[]): Promise<void> {
    return bed.core.commands.execute(
      new SetLabelsCommand({ taskId, set: texts.map(labelOf), remove: [] }),
    );
  }

  async function taskIn(
    orgId: string | null,
    taskId: string,
  ): Promise<LabelledTaskView | null> {
    const { tasks } = await bed.core.queries.execute(
      new ListTaskLabelsQuery({ orgId }),
    );
    return tasks.find((task) => task.taskId === taskId) ?? null;
  }

  async function shown(
    orgId: string | null,
    taskId: string,
  ): Promise<string[] | null> {
    return (await taskIn(orgId, taskId))?.labels.map(labelText) ?? null;
  }

  async function used(orgId: string | null): Promise<string[]> {
    const { labels } = await bed.core.queries.execute(
      new ListUsedLabelsQuery({ orgId }),
    );
    return labels.map((one) => `${labelText(one.label)} ${String(one.tasks)}`);
  }

  it("lists every task of a space with its labels, those without any included", async () => {
    await bed.core.createTask({ index: 2, title: "Ship it", orgId: null });
    await set(TASK, "internal", "client=Acme");

    const { tasks } = await bed.core.queries.execute(
      new ListTaskLabelsQuery({ orgId: null }),
    );

    expect(tasks).toHaveLength(2);
    expect(tasks).toEqual(
      expect.arrayContaining([
        {
          taskId: TASK,
          editable: true,
          labels: [
            { ...labelOf("client=Acme"), origin: "hand", by: null },
            { ...labelOf("internal"), origin: "hand", by: null },
          ],
        },
        { taskId: OTHER_TASK, editable: true, labels: [] },
      ]),
    );
  });

  it("changes a value, removes a key, and keeps the rest", async () => {
    await set(TASK, "client=Acme", "internal");

    await bed.core.commands.execute(
      new SetLabelsCommand({
        taskId: TASK,
        set: [labelOf("client=Nova")],
        remove: ["internal"],
      }),
    );

    await expect(shown(null, TASK)).resolves.toEqual(["client=Nova"]);
  });

  it("keeps both of two changes asked at once", async () => {
    await Promise.all([set(TASK, "client=Acme"), set(TASK, "project=site")]);

    await expect(shown(null, TASK)).resolves.toEqual([
      "client=Acme",
      "project=site",
    ]);
  });

  it("refuses a label that cannot be written, and a task nobody has", async () => {
    await expect(
      bed.core.commands.execute(
        new SetLabelsCommand({
          taskId: TASK,
          set: [{ key: "verdikt.x", value: "1" }],
          remove: [],
        }),
      ),
    ).rejects.toMatchObject({ code: "LABEL.REFUSED" });
    await expect(set(documentTaskId(9), "client=Acme")).rejects.toThrow(
      /no task has this id/u,
    );
  });

  it("offers the labels of a space, and never those of another", async () => {
    await bed.createTask(2, "Ship the export");
    await set(TASK, "client=Acme");
    await set(OTHER_TASK, "client=Nova");

    await expect(used(null)).resolves.toEqual(["client=Acme 1"]);
    await expect(used(bed.orgId)).resolves.toEqual(["client=Nova 1"]);
  });

  describe("a colleague's task", () => {
    beforeEach(async () => {
      await pullTheirTask(bed.core.module, {
        orgId: bed.orgId,
        taskId: THEIR_TASK,
        archivedAt: null,
      });
    });

    it("is read only for a member", async () => {
      await expect(set(THEIR_TASK, "client=Acme")).rejects.toMatchObject({
        code: "LABEL.NOT_YOURS",
      });

      await expect(taskIn(bed.orgId, THEIR_TASK)).resolves.toEqual({
        taskId: THEIR_TASK,
        editable: false,
        labels: [],
      });
    });

    it("stays read only once I picked it up", async () => {
      await holdPickedUpTask(bed, OTHER_TASK);

      await expect(set(OTHER_TASK, "client=Acme")).rejects.toMatchObject({
        code: "LABEL.NOT_YOURS",
      });
      await expect(taskIn(bed.orgId, OTHER_TASK)).resolves.toMatchObject({
        editable: false,
      });
    });

    it("stays read only once my session of the organisation ended", async () => {
      await bed.createTask(3, "Ship the export");
      await holdPickedUpTask(bed, OTHER_TASK);

      await bed.endSession();

      for (const taskId of [THEIR_TASK, OTHER_TASK]) {
        await expect(set(taskId, "client=Acme")).rejects.toMatchObject({
          code: "LABEL.NOT_YOURS",
        });
      }
      await expect(taskIn(null, OTHER_TASK)).resolves.toMatchObject({
        editable: false,
        labels: [],
      });
      await set(MY_SHARED_TASK, "client=Nova");
      await expect(taskIn(null, MY_SHARED_TASK)).resolves.toMatchObject({
        editable: true,
        labels: [labelOf("client=Nova")],
      });
    });

    it("takes the labels of an admin", async () => {
      becomeAdmin(bed);

      await set(THEIR_TASK, "client=Acme");

      await expect(taskIn(bed.orgId, THEIR_TASK)).resolves.toMatchObject({
        editable: true,
        labels: [labelOf("client=Acme")],
      });
    });

    it("loses its labels here when I leave the organisation, and mine keep theirs", async () => {
      becomeAdmin(bed);
      await shareTask(bed, TASK);
      await set(TASK, "client=Nova");
      await set(THEIR_TASK, "client=Acme");

      await leaveTheOrganisation(bed);

      await expect(shown(null, TASK)).resolves.toEqual(["client=Nova"]);
      await expect(used(null)).resolves.toEqual(["client=Nova 1"]);
      await expect(used(bed.orgId)).resolves.toEqual([]);
    });
  });

  describe("a colleague's task an admin labelled", () => {
    beforeEach(async () => {
      becomeAdmin(bed);
      await pullFromAColleague(bed, { id: THEIR_TASK });
      await pullFromAColleague(bed, { id: OTHER_TASK });
      await set(THEIR_TASK, "client=Globex");
      await set(OTHER_TASK, "client=Acme");
    });

    it("loses its labels here once its member takes it back, and tells who watches", async () => {
      const changed = vi.spyOn(
        bed.core.module.get(LabelWatchService),
        "changed",
      );

      await pullFromAColleague(bed, {
        id: THEIR_TASK,
        deletedAt: bed.core.clock.now().toISOString(),
      });

      await expect(used(bed.orgId)).resolves.toEqual(["client=Acme 1"]);
      await expect(taskIn(bed.orgId, THEIR_TASK)).resolves.toBeNull();
      expect(changed).toHaveBeenCalledOnce();
    });

    it("keeps its labels when it only leaves the sync window, until its member takes it back", async () => {
      await pullFromAColleague(bed, {
        id: THEIR_TASK,
        archivedAt: "2020-01-01T00:00:00.000Z",
      });

      await expect(taskIn(bed.orgId, THEIR_TASK)).resolves.toBeNull();
      await expect(used(bed.orgId)).resolves.toEqual([
        "client=Acme 1",
        "client=Globex 1",
      ]);

      await pullFromAColleague(bed, {
        id: THEIR_TASK,
        deletedAt: bed.core.clock.now().toISOString(),
      });

      await expect(used(bed.orgId)).resolves.toEqual(["client=Acme 1"]);
    });

    it("takes no label any more once its member takes it back, though I picked it up", async () => {
      await holdPickedUpTask(bed, THEIR_TASK);
      await set(THEIR_TASK, "client=Globex");

      await pullFromAColleague(bed, {
        id: THEIR_TASK,
        deletedAt: bed.core.clock.now().toISOString(),
      });

      await expect(set(THEIR_TASK, "client=Ghost")).rejects.toMatchObject({
        code: "LABEL.NOT_YOURS",
      });
      await expect(taskIn(bed.orgId, THEIR_TASK)).resolves.toMatchObject({
        editable: false,
        labels: [],
      });
      await expect(used(bed.orgId)).resolves.toEqual(["client=Acme 1"]);
    });

    it("still takes labels once picked up, when it only left the sync window", async () => {
      await holdPickedUpTask(bed, THEIR_TASK);
      await pullFromAColleague(bed, {
        id: THEIR_TASK,
        archivedAt: "2020-01-01T00:00:00.000Z",
      });

      await set(THEIR_TASK, "client=Nova");

      await expect(taskIn(bed.orgId, THEIR_TASK)).resolves.toMatchObject({
        editable: true,
        labels: [labelOf("client=Nova")],
      });
    });

    it("counts in Personal only the tasks listed there once my session of the organisation ended", async () => {
      await bed.createTask(3, "Ship the export");
      await set(MY_SHARED_TASK, "client=Nova");
      await set(TASK, "client=Nova");
      await holdPickedUpTask(bed, OTHER_TASK);

      await bed.endSession();

      await expect(taskIn(null, THEIR_TASK)).resolves.toBeNull();
      await expect(used(null)).resolves.toEqual([
        "client=Nova 2",
        "client=Acme 1",
      ]);
    });
  });

  it("keeps the labels of my own task when another member's row with its id is deleted", async () => {
    await shareTask(bed, TASK);
    await set(TASK, "client=Acme");

    await bed.core.module.get(LabelService).forgetMemberTasks({
      orgId: bed.orgId,
      taskIds: new Set([TASK]),
    });

    await expect(used(bed.orgId)).resolves.toEqual(["client=Acme 1"]);
  });

  it("names the member who set a label, unless it is me", async () => {
    await shareTask(bed, TASK);
    await set(TASK, "client=Acme", "internal");
    const sets = bed.core.module.get<symbol, LabelSetRepositoryPort>(
      LABEL_SET_REPOSITORY,
    );
    const labels = await sets.getById(TASK);
    labels?.changeByHand({
      set: [labelOf("client=Nova")],
      remove: [],
      by: COLLEAGUE_ID,
      at: bed.core.clock.now(),
    });
    await sets.save(labels === null ? [] : [labels]);

    await vi.waitFor(async () => {
      expect((await taskIn(bed.orgId, TASK))?.labels).toEqual([
        { ...labelOf("client=Nova"), origin: "hand", by: "Grace" },
        { ...labelOf("internal"), origin: "hand", by: null },
      ]);
    });
  });

  it("keeps the labels of a task that moves to an organisation, then back to Personal", async () => {
    await set(TASK, "client=Acme");

    await shareTask(bed, TASK);
    await vi.waitFor(async () => {
      await expect(used(bed.orgId)).resolves.toEqual(["client=Acme 1"]);
    });
    await expect(taskIn(bed.orgId, TASK)).resolves.toEqual({
      taskId: TASK,
      editable: true,
      labels: [{ ...labelOf("client=Acme"), origin: "hand", by: null }],
    });
    await expect(used(null)).resolves.toEqual([]);

    await takeTaskBack(bed, TASK);
    await vi.waitFor(async () => {
      await expect(used(null)).resolves.toEqual(["client=Acme 1"]);
    });
    await expect(shown(null, TASK)).resolves.toEqual(["client=Acme"]);
    await expect(used(bed.orgId)).resolves.toEqual([]);
  });

  it("brings the labels to their task at the next start when the move could not", async () => {
    await set(TASK, "client=Acme");
    vi.spyOn(
      bed.core.module.get<symbol, LabelSetRepositoryPort>(LABEL_SET_REPOSITORY),
      "findByIds",
    ).mockRejectedValue(new Error("the disk is full"));
    await shareTask(bed, TASK);
    await expect(used(bed.orgId)).resolves.toEqual([]);

    await bed.restart();

    await expect(used(bed.orgId)).resolves.toEqual(["client=Acme 1"]);
  });

  it("tells who watches of each change, and nothing when a change changes nothing", async () => {
    const stop = new AbortController();
    const changes = bed.core.module
      .get(LabelService)
      .watchChanges({ signal: stop.signal });
    const revisions: number[] = [];
    const watching = (async () => {
      for await (const { revision } of changes) {
        revisions.push(revision);
      }
    })();
    await vi.waitFor(() => {
      expect(revisions).toEqual([0]);
    });

    await set(TASK, "client=Acme");
    await vi.waitFor(() => {
      expect(revisions).toEqual([0, 1]);
    });
    await set(TASK, "client=Acme");
    await set(TASK, "client=Nova");
    await vi.waitFor(() => {
      expect(revisions).toEqual([0, 1, 2]);
    });

    stop.abort();
    await watching;
  });
});
