import {
  SYNC_NAME_MAX,
  SYNC_TASK_TITLE_MAX,
} from "@repo/server-contract/sync.contract";
import { describe, expect, it } from "vitest";

import { TaskSaveReader } from "~/sync/domain/mutation/task-save.mutation";

const TASK_ID = "01970000-0000-7000-8000-000000000001";

function taskArgs(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: TASK_ID,
    visibility: "organization",
    createdAt: "2026-11-01T10:00:00.000Z",
    updatedAt: "2026-11-01T10:00:00.000Z",
    deletedAt: null,
    title: "Fix the login",
    repoName: "verdikt",
    branch: "fix/login",
    position: 1.5,
    state: "on",
    pinned: false,
    archivedAt: null,
    archivedDocuments: null,
    ...overrides,
  };
}

describe("a task.save mutation", () => {
  const reader = new TaskSaveReader();

  it("reads a whole task and targets its row, with no parent", () => {
    expect(reader.read(taskArgs())).toEqual({
      name: "task.save",
      args: taskArgs(),
      target: { table: "task", id: TASK_ID },
      parent: null,
    });
  });

  it("accepts the longest title and repository name, and refuses one more character", () => {
    const longest = taskArgs({
      title: "t".repeat(SYNC_TASK_TITLE_MAX),
      repoName: "r".repeat(SYNC_NAME_MAX),
      branch: "b".repeat(SYNC_NAME_MAX),
    });
    expect(reader.read(longest)).not.toBeNull();
    expect(
      reader.read(taskArgs({ title: "t".repeat(SYNC_TASK_TITLE_MAX + 1) })),
    ).toBeNull();
    expect(
      reader.read(taskArgs({ repoName: "r".repeat(SYNC_NAME_MAX + 1) })),
    ).toBeNull();
    expect(
      reader.read(taskArgs({ branch: "b".repeat(SYNC_NAME_MAX + 1) })),
    ).toBeNull();
  });

  it("refuses an empty title, an id that is not a UUID, a date that is not an instant and an unknown state", () => {
    expect(reader.read(taskArgs({ title: "" }))).toBeNull();
    expect(reader.read(taskArgs({ id: "task-1" }))).toBeNull();
    expect(reader.read(taskArgs({ updatedAt: "yesterday" }))).toBeNull();
    expect(reader.read(taskArgs({ state: "done" }))).toBeNull();
    expect(reader.read(taskArgs({ archivedDocuments: -1 }))).toBeNull();
    expect(reader.read("not an object")).toBeNull();
  });

  it("reads a visibility a newer app sends as private, the narrowest one", () => {
    expect(reader.read(taskArgs({ visibility: "public" }))?.args).toEqual(
      taskArgs({ visibility: "private" }),
    );
  });

  it("keeps an archived task archived since a date, and only an archived one", () => {
    const archivedAt = "2026-11-02T10:00:00.000Z";
    expect(
      reader.read(
        taskArgs({ state: "archived", archivedAt, archivedDocuments: 2 }),
      ),
    ).not.toBeNull();
    expect(reader.read(taskArgs({ state: "archived" }))).toBeNull();
    expect(reader.read(taskArgs({ state: "off", archivedAt }))).toBeNull();
  });
});
