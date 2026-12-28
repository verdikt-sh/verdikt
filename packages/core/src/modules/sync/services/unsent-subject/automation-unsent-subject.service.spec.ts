import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { UnsentArgsService } from "@repo/core/modules/sync/services/unsent-args/unsent-args.service";
import { AutomationUnsentSubjectService } from "@repo/core/modules/sync/services/unsent-subject/automation-unsent-subject.service";
import { bootComments } from "@repo/core/test-utils/comment-testing";
import type { TaskCreationBed } from "@repo/core/test-utils/task-creation-testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const args = {
  id: "automation-1",
  updatedAt: "2026-11-14T10:00:00.000Z",
  name: "Nightly triage",
};

describe("AutomationUnsentSubjectService", () => {
  let bed: TaskCreationBed;
  let subjects: AutomationUnsentSubjectService;

  beforeAll(async () => {
    bed = await bootComments();
    subjects = new AutomationUnsentSubjectService(
      new UnsentArgsService(bed.module.get(LoggingService)),
    );
  });

  afterAll(async () => {
    await bed.module.close();
  });

  it("names the automation, which belongs to no task, and copies its name", async () => {
    const entry = { args, revision: 2 };

    const described = await subjects.describe([entry]);

    expect(subjects.parentOf()).toBeNull();
    expect(described.get("automation-1")).toEqual({
      kind: "automation",
      taskId: null,
      title: "Nightly triage",
      path: null,
      threadId: null,
      copies: true,
    });
    await expect(subjects.textOf(entry)).resolves.toBe("Nightly triage");
  });

  it("copies what the automation asks with its name", async () => {
    const asking = { ...args, launchText: "Sort the new issues." };

    await expect(subjects.textOf({ args: asking, revision: 2 })).resolves.toBe(
      "Nightly triage\n\nSort the new issues.",
    );
  });

  it("has nothing to copy for one that was deleted", async () => {
    const deleted = { ...args, deletedAt: "2026-11-14T11:00:00.000Z" };

    const described = await subjects.describe([{ args: deleted, revision: 3 }]);

    expect(described.get("automation-1")).toMatchObject({ copies: false });
  });
});
