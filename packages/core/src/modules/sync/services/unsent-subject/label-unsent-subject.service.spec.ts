import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { UnsentArgsService } from "@repo/core/modules/sync/services/unsent-args/unsent-args.service";
import { LabelNameUnsentSubjectService } from "@repo/core/modules/sync/services/unsent-subject/label-name-unsent-subject.service";
import { LabelUnsentSubjectService } from "@repo/core/modules/sync/services/unsent-subject/label-unsent-subject.service";
import { bootComments } from "@repo/core/test-utils/comment-testing";
import type { TaskCreationBed } from "@repo/core/test-utils/task-creation-testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const AT = "2026-11-14T10:00:00.000Z";

describe("what an unsent label says it is", () => {
  let bed: TaskCreationBed;
  let args: UnsentArgsService;

  beforeAll(async () => {
    bed = await bootComments();
    args = new UnsentArgsService(bed.module.get(LoggingService));
  });

  afterAll(async () => {
    await bed.module.close();
  });

  it("lists the labels set and removed on the task it waits for", async () => {
    const labels = new LabelUnsentSubjectService(args);
    const change = {
      id: "task-1",
      updatedAt: AT,
      set: [
        { key: "client", value: "Acme" },
        { key: "urgent", value: null },
      ],
      remove: ["project"],
    };
    const entry = { args: change, revision: 1 };

    const described = await labels.describe([entry]);

    expect(labels.parentOf(entry)).toEqual({
      name: "task.save",
      rowId: "task-1",
    });
    expect(described.get("task-1")).toMatchObject({
      kind: "label",
      taskId: "task-1",
      title: "client=Acme, urgent, project",
    });
  });

  it("names the label that was renamed for everyone", async () => {
    const names = new LabelNameUnsentSubjectService(args);
    const change = {
      id: "name-1",
      updatedAt: AT,
      key: "client",
      value: "Acme",
    };

    const described = await names.describe([{ args: change, revision: 1 }]);

    expect(names.parentOf()).toBeNull();
    expect(described.get("name-1")).toMatchObject({
      kind: "label-name",
      taskId: null,
      title: "client=Acme",
    });
  });
});
