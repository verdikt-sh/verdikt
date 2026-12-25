import { mkdtemp, readdir, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import { EventBus } from "@nestjs/cqrs";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  type TaskResponseDto,
  TaskService,
} from "@repo/core/modules/task/task.service";
import { PickUpMemberTaskCommand } from "@repo/core/modules/team/commands/pick-up-member-task/pick-up-member-task.command";
import { PutDownMemberTaskCommand } from "@repo/core/modules/team/commands/put-down-member-task/put-down-member-task.command";
import { LockedCopiesService } from "@repo/core/modules/team/services/locked-copies/locked-copies.service";
import { MemberDocumentService } from "@repo/core/modules/team/services/member-document/member-document.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import { CONNECTED_ORGANISATION_ID } from "@repo/core/test-utils/server-testing";
import {
  fakeLockedCopiesDiskOf,
  realDisks,
} from "@repo/core/test-utils/task-creation-testing";
import {
  bootTeam,
  breakMemberTaskReads,
  connectTeam,
  pullTheirs,
  shelveTheirDocument,
  startTheirSession,
  type TeamBed,
  theirDocument,
  theirTask,
  theirTaskId,
} from "@repo/core/test-utils/team-testing";
import { afterEach, describe, expect, it, type MockInstance, vi } from "vitest";

const TASK_FOLDER = ".verdikt/tasks/ship-the-sync";

interface Shelved {
  text: string;
  path?: string;
  index?: number;
}

type Work = MockInstance<(...args: never[]) => Promise<void>>;

describe("LockedCopiesService", () => {
  let directory: string;
  let bed: TeamBed;
  let works: Work[];
  let edits = 0;

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  async function booted(
    overrides: Parameters<typeof bootTeam>[0]["overrides"] = [],
  ): Promise<string> {
    directory = await realpath(
      await mkdtemp(join(tmpdir(), "verdikt-locked-copies-")),
    );
    bed = await bootTeam({ directory, overrides });
    await connectTeam(bed);
    const folders = bed.module.get(LockedCopiesService);
    works = [vi.spyOn(folders, "rewrite"), vi.spyOn(folders, "retry")];
    const repo = await bed.addRepo({ root: join(directory, "platform") });
    return repo.id;
  }

  async function settled(): Promise<void> {
    for (;;) {
      const running = works.flatMap((work) =>
        work.mock.results.map(({ value }) => value),
      );
      await Promise.all(running);
      const after = works.flatMap((work) => work.mock.results);
      if (after.length === running.length) {
        return;
      }
    }
  }

  async function shelved({
    text,
    path = "plan.md",
    index = 1,
  }: Shelved): Promise<Record<string, unknown>> {
    edits += 1;
    const document = await shelveTheirDocument(bed, {
      index,
      text,
      path: `${TASK_FOLDER}/${path}`,
    });
    return {
      ...document,
      updatedAt: new Date(Date.UTC(2026, 10, 4, 9, edits)).toISOString(),
    };
  }

  async function pulled(documents: Record<string, unknown>[]): Promise<void> {
    await pullTheirs(bed, { tasks: [theirTask(1)], documents });
    await settled();
  }

  async function started(
    repoId: string,
    taskId = theirTaskId(1),
  ): Promise<TaskResponseDto> {
    const created = await bed.commands.execute(
      new PickUpMemberTaskCommand({ taskId, repoId }),
    );
    await settled();
    return created;
  }

  function pickedUpReads() {
    return vi.spyOn(bed.module.get(TaskService), "pickedUp");
  }

  function writes() {
    return fakeLockedCopiesDiskOf(bed.module).writes;
  }

  function texts(index: number): Record<string, string> {
    const write = writes()[index];
    return Object.fromEntries(
      (write?.content.files ?? []).map(({ path, content }) => [
        path,
        new TextDecoder().decode(content),
      ]),
    );
  }

  it("rewrites the folder with the new content when a pull changes one of its documents", async () => {
    const repoId = await booted();
    await pulled([await shelved({ text: "first plan" })]);
    await started(repoId);

    await pulled([await shelved({ text: "second plan" })]);

    expect(writes()).toHaveLength(2);
    expect(writes()[1]?.content.folder).toBe(
      basename(writes()[1]?.worktreePath ?? ""),
    );
    expect(texts(1)).toEqual({ "plan.md": "second plan" });
  });

  it("adds a document the pull adds, and leaves out one it removes", async () => {
    const repoId = await booted();
    const plan = await shelved({ text: "the plan" });
    await pulled([plan]);
    await started(repoId);

    const notes = await shelved({ text: "notes", path: "notes.md", index: 2 });
    await pulled([plan, notes]);
    expect(texts(1)).toEqual({ "plan.md": "the plan", "notes.md": "notes" });

    await pulled([{ ...plan, deletedAt: "2026-11-05T09:00:00.000Z" }, notes]);
    expect(texts(2)).toEqual({ "notes.md": "notes" });
    expect(writes()[2]?.content.kept).toEqual([]);
  });

  it("writes nothing when a pull changes none of the documents", async () => {
    const repoId = await booted();
    const plan = await shelved({ text: "the plan" });
    await pulled([plan]);
    await started(repoId);
    await pulled([await shelved({ text: "a new plan" })]);

    bed.team.touched([theirTaskId(1)]);
    await settled();

    expect(writes()).toHaveLength(2);
  });

  it("retitles the task I picked up when they rename it", async () => {
    const repoId = await booted();
    await pulled([await shelved({ text: "the plan" })]);
    await started(repoId);

    await pullTheirs(bed, {
      tasks: [
        theirTask(1, {
          title: "Ship the sync, take two",
          updatedAt: "2026-11-05T09:00:00.000Z",
        }),
      ],
    });
    await settled();

    const tasks = await bed.module.get(TaskService).pickedUp();
    expect(tasks.map(({ title }) => title)).toEqual([
      "Ship the sync, take two",
    ]);
  });

  it("moves the copies into their task folder once their documents name it, and locks the sessions to it", async () => {
    const repoId = await booted();
    await pulled([]);
    const created = await started(repoId);
    const path = created.worktree.path ?? "";

    await pulled([await shelved({ text: "the plan" })]);

    expect(basename(path)).not.toBe("ship-the-sync");
    expect(writes().at(-1)).toMatchObject({
      worktreePath: path,
      content: { folder: "ship-the-sync" },
    });
    await expect(
      bed.module.get(TaskService).lockOf(theirTaskId(1)),
    ).resolves.toEqual({ kind: "folder", folder: join(path, TASK_FOLDER) });
  });

  it("removes the copies of the folder a task leaves for its task folder, and turns its sessions off so none runs unlocked", async () => {
    const repoId = await booted();
    await pulled([]);
    const created = await started(repoId);
    const path = created.worktree.path ?? "";
    const stale = basename(path);
    await fakeLockedCopiesDiskOf(bed.module).write({
      worktreePath: path,
      content: {
        folder: stale,
        files: [{ path: "plan.md", content: new TextEncoder().encode("old") }],
        kept: [],
      },
    });
    await startTheirSession(bed);

    await pulled([await shelved({ text: "the plan" })]);

    const shown = Object.keys(fakeLockedCopiesDiskOf(bed.module).shown(path));
    expect(shown.filter((key) => key.startsWith(`${stale}/`))).toEqual([]);
    expect(shown).toContain("ship-the-sync/plan.md");
    const sessions = await bed.module
      .get(SessionService)
      .forTasks([theirTaskId(1)]);
    expect(sessions.get(theirTaskId(1))).toMatchObject([{ state: "off" }]);
  });

  it("empties the task folder, not the one named after the worktree, once its member removed every document", async () => {
    const repoId = await booted();
    const plan = await shelved({ text: "the plan" });
    await pullTheirs(bed, {
      tasks: [theirTask(1), theirTask(2)],
      documents: [
        plan,
        theirDocument(2, {
          taskId: theirTaskId(2),
          path: `${TASK_FOLDER}/plan.md`,
        }),
      ],
    });
    await started(repoId, theirTaskId(2));
    const created = await started(repoId);
    const path = created.worktree.path ?? "";

    await pulled([{ ...plan, deletedAt: "2026-11-05T09:00:00.000Z" }]);

    expect(basename(path)).toBe("ship-the-sync-2");
    expect(writes().at(-1)).toMatchObject({
      worktreePath: path,
      content: { folder: "ship-the-sync", files: [], kept: [] },
    });
  });

  it("leaves the copies of a task I put down as they are", async () => {
    const repoId = await booted();
    await pulled([await shelved({ text: "the plan" })]);
    await started(repoId);
    await bed.commands.execute(
      new PutDownMemberTaskCommand({ taskId: theirTaskId(1) }),
    );

    await pulled([await shelved({ text: "a new plan" })]);
    await bed.module.get(LockedCopiesService).rewrite(null);
    await settled();

    expect(writes()).toHaveLength(1);
  });

  it("reads nothing for a task I did not pick up", async () => {
    const repoId = await booted();
    await pulled([await shelved({ text: "the plan" })]);
    await started(repoId);
    const reads = vi.spyOn(
      bed.module.get(MemberDocumentService),
      "bytesOfDocument",
    );

    await pullTheirs(bed, { tasks: [theirTask(2)] });
    await settled();

    expect(reads).not.toHaveBeenCalled();
    expect(writes()).toHaveLength(1);
  });

  it("rewrites every folder when the whole board is sent again", async () => {
    const repoId = await booted();
    await pullTheirs(bed, { tasks: [theirTask(1), theirTask(2)] });
    await settled();
    const mine = await started(repoId);
    const other = await started(repoId, theirTaskId(2));
    const before = writes().length;

    await bed.module.get(LockedCopiesService).rewrite(null);
    await settled();

    const rewritten = writes()
      .slice(before)
      .map(({ worktreePath }) => worktreePath);
    expect(rewritten).toHaveLength(2);
    expect(rewritten).toEqual(
      expect.arrayContaining([mine.worktree?.path, other.worktree?.path]),
    );
  });

  it("writes two close pulls in order, the last one winning", async () => {
    const repoId = await booted();
    await pulled([await shelved({ text: "first plan" })]);
    await started(repoId);
    const second = await shelved({ text: "second plan" });
    const third = await shelved({ text: "third plan" });

    const pulls = [
      pullTheirs(bed, { tasks: [theirTask(1)], documents: [second] }),
      pullTheirs(bed, { tasks: [theirTask(1)], documents: [third] }),
    ];
    await Promise.all(pulls);
    await settled();

    expect(texts(writes().length - 1)).toEqual({ "plan.md": "third plan" });
  });

  it("keeps the copy the server cannot give yet, and writes it once the server is back", async () => {
    const repoId = await booted();
    await pulled([await shelved({ text: "the plan" })]);
    await started(repoId);
    const unavailable = vi
      .spyOn(bed.module.get(MemberDocumentService), "bytesOfDocument")
      .mockResolvedValue(null);
    await pulled([await shelved({ text: "a new plan" })]);
    expect(writes()[1]?.content).toMatchObject({
      files: [],
      kept: ["plan.md"],
    });

    unavailable.mockRestore();
    bed.module
      .get(EventBus)
      .publish(new ServerStateChangedEvent(CONNECTED_ORGANISATION_ID, true));
    await settled();

    expect(writes()).toHaveLength(3);
    expect(texts(2)).toEqual({ "plan.md": "a new plan" });
  });

  it("writes the copy the server could not give when I picked the task up again, once the server is back", async () => {
    const repoId = await booted();
    await pulled([await shelved({ text: "the plan" })]);
    await started(repoId);
    await pulled([await shelved({ text: "a new plan" })]);
    await bed.commands.execute(
      new PutDownMemberTaskCommand({ taskId: theirTaskId(1) }),
    );
    const unavailable = vi
      .spyOn(bed.module.get(MemberDocumentService), "bytesOfDocument")
      .mockResolvedValue(null);
    await started(repoId);

    unavailable.mockRestore();
    bed.module
      .get(EventBus)
      .publish(new ServerStateChangedEvent(CONNECTED_ORGANISATION_ID, true));
    await settled();

    expect(writes().at(-1)?.content.kept).toEqual([]);
    expect(texts(writes().length - 1)).toEqual({ "plan.md": "a new plan" });
  });

  it("writes a copy again when the server came back while its content was still being asked", async () => {
    const repoId = await booted();
    await pulled([await shelved({ text: "the plan" })]);
    await started(repoId);
    const asked = Promise.withResolvers<void>();
    const refused = Promise.withResolvers<null>();
    vi.spyOn(
      bed.module.get(MemberDocumentService),
      "bytesOfDocument",
    ).mockImplementationOnce(() => {
      asked.resolve();
      return refused.promise;
    });
    await pullTheirs(bed, {
      tasks: [theirTask(1)],
      documents: [await shelved({ text: "a new plan" })],
    });
    await asked.promise;

    bed.module
      .get(EventBus)
      .publish(new ServerStateChangedEvent(CONNECTED_ORGANISATION_ID, true));
    refused.resolve(null);
    await settled();

    expect(texts(writes().length - 1)).toEqual({ "plan.md": "a new plan" });
  });

  it("reads nothing when the server comes back and no folder waits for it", async () => {
    const repoId = await booted();
    await pulled([await shelved({ text: "the plan" })]);
    await started(repoId);
    const reads = vi.spyOn(
      bed.module.get(MemberDocumentService),
      "bytesOfDocument",
    );

    bed.module
      .get(EventBus)
      .publish(new ServerStateChangedEvent(CONNECTED_ORGANISATION_ID, true));
    await settled();

    expect(reads).not.toHaveBeenCalled();
  });

  it("writes the earlier content again after a write that failed halfway", async () => {
    const repoId = await booted();
    await pulled([await shelved({ text: "the plan" })]);
    await started(repoId);
    await pulled([await shelved({ text: "a new plan" })]);
    vi.spyOn(
      bed.module.get(WorktreeService),
      "writeLockedCopies",
    ).mockRejectedValueOnce(new Error("disk full"));
    await pulled([await shelved({ text: "the plan" })]);

    await pulled([await shelved({ text: "a new plan" })]);

    expect(writes()).toHaveLength(3);
    expect(texts(2)).toEqual({ "plan.md": "a new plan" });
  });

  it("reads nothing while the server goes away, and keeps the copy waiting for its return", async () => {
    const repoId = await booted();
    await pulled([await shelved({ text: "the plan" })]);
    await started(repoId);
    const reads = vi
      .spyOn(bed.module.get(MemberDocumentService), "bytesOfDocument")
      .mockResolvedValue(null);
    await pulled([await shelved({ text: "a new plan" })]);
    reads.mockClear();

    bed.module
      .get(EventBus)
      .publish(new ServerStateChangedEvent(CONNECTED_ORGANISATION_ID, false));
    await settled();

    expect(reads).not.toHaveBeenCalled();
  });

  it("keeps the copy waiting when its link cannot be read as the server comes back", async () => {
    const repoId = await booted();
    await pulled([await shelved({ text: "the plan" })]);
    await started(repoId);
    const unavailable = vi
      .spyOn(bed.module.get(MemberDocumentService), "bytesOfDocument")
      .mockResolvedValue(null);
    await pulled([await shelved({ text: "a new plan" })]);
    unavailable.mockRestore();
    pickedUpReads().mockRejectedValueOnce(new Error("locked"));
    const events = bed.module.get(EventBus);

    events.publish(
      new ServerStateChangedEvent(CONNECTED_ORGANISATION_ID, true),
    );
    await settled();
    expect(writes()).toHaveLength(2);

    events.publish(
      new ServerStateChangedEvent(CONNECTED_ORGANISATION_ID, true),
    );
    await settled();
    expect(texts(2)).toEqual({ "plan.md": "a new plan" });
  });

  it("stops waiting for the copy of a task that left this device", async () => {
    const repoId = await booted();
    await pulled([await shelved({ text: "the plan" })]);
    await started(repoId);
    vi.spyOn(
      bed.module.get(MemberDocumentService),
      "bytesOfDocument",
    ).mockResolvedValue(null);
    await pulled([await shelved({ text: "a new plan" })]);
    await pullTheirs(bed, {
      tasks: [theirTask(1, { deletedAt: "2026-11-05T09:00:00.000Z" })],
    });
    await settled();
    const lookups = pickedUpReads();

    bed.module
      .get(EventBus)
      .publish(new ServerStateChangedEvent(CONNECTED_ORGANISATION_ID, true));
    await settled();

    expect(lookups).not.toHaveBeenCalled();
    expect(writes()).toHaveLength(2);
  });

  it("writes nothing, without an error, while the worktree is not ready", async () => {
    const repoId = await booted();
    await pulled([await shelved({ text: "the plan" })]);
    await started(repoId);
    const written = vi
      .spyOn(bed.module.get(WorktreeService), "writeLockedCopies")
      .mockResolvedValue(null);

    await bed.module.get(LockedCopiesService).rewrite(null);
    await settled();

    expect(written).toHaveBeenCalledTimes(1);
    expect(writes()).toHaveLength(1);
  });

  it("leaves the folder as it is when their task leaves this device", async () => {
    const repoId = await booted();
    await pulled([await shelved({ text: "the plan" })]);
    await started(repoId);

    await pullTheirs(bed, {
      tasks: [theirTask(1, { deletedAt: "2026-11-05T09:00:00.000Z" })],
    });
    await settled();

    expect(writes()).toHaveLength(1);
  });

  it("writes nothing, and rejects nothing, while their task or my links cannot be read", async () => {
    const repoId = await booted();
    await pulled([await shelved({ text: "the plan" })]);
    await started(repoId);
    breakMemberTaskReads(bed.module);

    await pulled([await shelved({ text: "a new plan" })]);
    pickedUpReads().mockRejectedValue(new Error("locked"));
    bed.team.touched([theirTaskId(1)]);
    await settled();
    expect(writes()).toHaveLength(1);

    vi.restoreAllMocks();
    await bed.module.get(LockedCopiesService).rewrite([theirTaskId(1)]);
    expect(texts(1)).toEqual({ "plan.md": "a new plan" });
  });

  it("puts the new state of the folder on this device's disk after a pull removes one document and changes another", async () => {
    const repoId = await booted(
      realDisks(join(tmpdir(), "verdikt-unused-kept-documents")),
    );
    const plan = await shelved({ text: "the plan" });
    const notes = await shelved({ text: "notes", path: "notes.md", index: 2 });
    await pulled([plan, notes]);
    const created = await started(repoId);
    const path = created.worktree?.path ?? "";
    const folder = join(path, ".verdikt", "tasks", basename(path));
    await expect(readdir(folder)).resolves.toEqual(
      expect.arrayContaining(["plan.md", "notes.md"]),
    );

    await pulled([
      await shelved({ text: "the plan, changed" }),
      { ...notes, deletedAt: "2026-11-05T09:00:00.000Z" },
    ]);

    await expect(readdir(folder)).resolves.toEqual(["plan.md"]);
    await expect(readFile(join(folder, "plan.md"), "utf8")).resolves.toBe(
      "the plan, changed",
    );
    await rm(created.worktree?.path ?? "", { recursive: true, force: true });
  });
});
