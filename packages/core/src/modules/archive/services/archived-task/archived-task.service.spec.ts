import { ArchiveTaskCommand } from "@repo/core/modules/archive/commands/archive-task/archive-task.command";
import { AwaitArchiveQuery } from "@repo/core/modules/archive/queries/await-archive/await-archive.query";
import { GetArchivedTaskQuery } from "@repo/core/modules/archive/queries/get-archived-task/get-archived-task.query";
import { ListArchivedDocumentsQuery } from "@repo/core/modules/archive/queries/list-archived-documents/list-archived-documents.query";
import { ReadArchivedConversationQuery } from "@repo/core/modules/archive/queries/read-archived-conversation/read-archived-conversation.query";
import { ReadArchivedDocumentBytesQuery } from "@repo/core/modules/archive/queries/read-archived-document-bytes/read-archived-document-bytes.query";
import { ReadArchivedDocumentQuery } from "@repo/core/modules/archive/queries/read-archived-document/read-archived-document.query";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { ScriptService } from "@repo/core/modules/script/script.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { ShareableDocumentService } from "@repo/core/modules/shareable-document/shareable-document.service";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  type ArchiveBed,
  bootArchives,
  bootFlowArchives,
} from "@repo/core/test-utils/archive-run-testing";
import { rowsOfEveryTable } from "@repo/core/test-utils/bed-reset";
import {
  archivedTasks,
  createFlowTask,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import {
  SCRIPT_TEST_WORKTREES,
  scriptTaskId,
} from "@repo/core/test-utils/script-testing";
import {
  fakeProcessesOf,
  firstSessionIdOf,
  firstSessionOf,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = scriptTaskId(1);
const ROOT = "/code/platform";
const SHIP = "steps:\n  - id: build\n    skill: implement\n";
const ORG = "0193f5a0-7c1e-7a00-8000-000000000001";
const WORKTREE = `${SCRIPT_TEST_WORKTREES}/fix-the-login`;
const FOLDER = ".verdikt/tasks/fix-the-login";
const PLAN = `${FOLDER}/plan.md`;
const PNG = Uint8Array.from([0x50, 0x4e, 0x47, 0x0a]);
const IDENTITY = { orgId: ORG, owner: "0193f5a0-7c1e-7a00-8000-0000000000a1" };
const ON_SERVER = {
  id: "doc-1",
  path: PLAN,
  contentHash: "hash",
  size: 6,
  updatedAt: "2026-11-20T10:00:00.000Z",
};

async function workplaceOf(bed: Pick<ArchiveBed, "module">): Promise<string> {
  const worktrees = bed.module.get(WorktreeService);
  return vi.waitFor(async () => {
    const place = await worktrees.placeOf(TASK);
    if (place === null) throw new Error("the worktree is not made yet");
    return place.path;
  });
}

describe("an archived task, read where it is", () => {
  let bed: ArchiveBed;

  beforeEach(async () => {
    bed = await bootArchives({ teardownMs: 200 });
    await bed.createTask({ index: 1, title: "Fix the login" });
    await workplaceOf(bed);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function archiveNow({ keepsFolder = false } = {}): Promise<void> {
    await bed.archive(1);
    await bed.settled(1);
    if (!keepsFolder) {
      bed.disk.dropFolder(WORKTREE);
    }
  }

  function task() {
    return bed.queries.execute(new GetArchivedTaskQuery({ taskId: TASK }));
  }

  function documents() {
    return bed.queries.execute(
      new ListArchivedDocumentsQuery({ taskId: TASK }),
    );
  }

  function read(path: string) {
    return bed.queries.execute(
      new ReadArchivedDocumentQuery({ taskId: TASK, path }),
    );
  }

  function readBytes(path: string) {
    return bed.queries.execute(
      new ReadArchivedDocumentBytesQuery({ taskId: TASK, path }),
    );
  }

  function serverLists(
    listed: Awaited<ReturnType<SyncService["documentsOf"]>>,
  ): void {
    vi.spyOn(bed.module.get(SyncService), "documentsOf").mockResolvedValue(
      listed,
    );
  }

  it("answers nothing for a task that is not archived", async () => {
    await expect(task()).resolves.toBeNull();
    await expect(read(PLAN)).resolves.toEqual({
      kind: "missing",
      file: null,
    });
  });

  it("gives the task with its branch, its sessions, and says its files are gone", async () => {
    await archiveNow();

    await expect(task()).resolves.toMatchObject({
      id: TASK,
      title: "Fix the login",
      repoName: "platform",
      branch: expect.stringContaining("fix-the-login"),
      orgId: null,
      files: "gone",
      sessions: [
        {
          id: firstSessionIdOf(TASK),
          title: "Fix the login",
          agent: "claude",
          hasConversation: false,
        },
      ],
      flowConversation: null,
    });
  });

  it("says the files are still here while the worktree is there", async () => {
    await archiveNow({ keepsFolder: true });
    bed.disk.makeFolder(WORKTREE);

    await expect(task()).resolves.toMatchObject({ files: "here" });
  });

  it("lists and reads the documents kept when it was archived", async () => {
    bed.disk.writeFile({
      path: `${WORKTREE}/${PLAN}`,
      content: "# The plan\n",
    });
    bed.disk.writeBytes({ path: `${WORKTREE}/${FOLDER}/shot.png`, bytes: PNG });
    await archiveNow();

    const listed = await documents();

    expect(listed.place).toBe("here");
    expect(listed.documents).toEqual(
      expect.arrayContaining([
        {
          path: PLAN,
          kind: "markdown",
          title: "The plan",
          excerpt: expect.any(String),
          initialPrompt: false,
        },
        expect.objectContaining({ path: `${FOLDER}/shot.png`, kind: "image" }),
      ]),
    );
    await expect(read(PLAN)).resolves.toMatchObject({
      kind: "read",
      file: { kind: "markdown", content: "# The plan\n", tooLarge: false },
    });
    await expect(readBytes(`${FOLDER}/shot.png`)).resolves.toMatchObject({
      name: "shot.png",
      mediaType: "image/png",
      bytes: PNG,
    });
  });

  it("reads the documents in the worktree when its cleanup left it there", async () => {
    await archiveNow({ keepsFolder: true });
    bed.disk.writeFile({ path: `${WORKTREE}/${PLAN}`, content: "# Since\n" });

    const listed = await documents();

    expect(listed.documents.map(({ path }) => path)).toContain(PLAN);
    await expect(read(PLAN)).resolves.toMatchObject({
      kind: "read",
      file: { content: "# Since\n" },
    });
  });

  describe("when this computer kept no document", () => {
    beforeEach(async () => {
      await archiveNow();
      await bed.module.get(WorktreeService).setKeptAside(TASK);
    });

    it("lists and reads those of the organisation's server", async () => {
      serverLists({
        kind: "listed",
        identity: IDENTITY,
        documents: [ON_SERVER],
      });
      const asked = vi
        .spyOn(bed.module.get(SyncService), "readDocument")
        .mockResolvedValue({
          kind: "read",
          bytes: new TextEncoder().encode("# Plan"),
        });

      await expect(documents()).resolves.toEqual({
        place: "server",
        documents: [
          {
            path: PLAN,
            kind: "markdown",
            title: "plan.md",
            excerpt: "",
            initialPrompt: false,
          },
        ],
      });
      expect(asked).not.toHaveBeenCalled();
      await expect(read(PLAN)).resolves.toMatchObject({
        kind: "read",
        file: { content: "# Plan" },
      });
      await expect(read(`${FOLDER}/other.md`)).resolves.toEqual({
        kind: "missing",
        file: null,
      });
    });

    it("says the server cannot be reached", async () => {
      serverLists({ kind: "unreachable" });

      await expect(documents()).resolves.toEqual({
        place: "unreachable",
        documents: [],
      });
      await expect(read(PLAN)).resolves.toEqual({
        kind: "unreachable",
        file: null,
      });
    });

    it("still names the documents it last knew while the server is out of reach", async () => {
      serverLists({ kind: "unreachable" });
      vi.spyOn(
        bed.module.get(ShareableDocumentService),
        "rowsOfTasks",
      ).mockResolvedValue(
        [
          { path: PLAN, deletedAt: null },
          { path: `${FOLDER}/old.md`, deletedAt: ON_SERVER.updatedAt },
        ].map((row) => ({
          ...ON_SERVER,
          ...row,
          visibility: "private",
          createdAt: ON_SERVER.updatedAt,
          taskId: TASK,
        })),
      );

      const listed = await documents();

      expect(listed.place).toBe("unreachable");
      expect(listed.documents.map(({ path }) => path)).toEqual([PLAN]);
    });

    it("lists nothing for a personal task", async () => {
      await expect(documents()).resolves.toEqual({
        place: "here",
        documents: [],
      });
    });
  });
});

describe("the archived task of a flow", () => {
  let bed: FlowBed;
  let runId: string;
  let plan: string;

  beforeEach(async () => {
    bed = await bootFlowArchives();
    bed.skillDisk.put(`${ROOT}/.claude/skills`, [
      { folder: "implement", text: "" },
    ]);
    bed.flowDisk.put(`${ROOT}/.verdikt/flows`, [{ name: "ship", text: SHIP }]);
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK,
      prompt: "/ship fix the login",
      session: firstSessionOf(TASK, { model: "opus", effort: "high" }),
    });
    const worktrees = bed.module.get(WorktreeService);
    const folder = await workplaceOf(bed);
    const taskFolder = await worktrees.taskFolderOf(TASK);
    plan = `${taskFolder ?? ""}/plan.md`;
    bed.disk.writeFile({ path: `${folder}/${plan}`, content: "# The plan\n" });
    const [run] = await bed.module.get(FlowService).taskRuns([TASK]);
    runId = run?.runId ?? "";
    await bed.commands.execute(new ArchiveTaskCommand({ taskId: TASK }));
    await bed.queries.execute(new AwaitArchiveQuery({ taskId: TASK }));
    bed.disk.dropFolder(folder);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("still gives its runs with their steps", async () => {
    const flows = bed.module.get(FlowService);

    const [run] = await flows.taskRuns([TASK]);

    expect(run?.steps.map(({ stepId }) => stepId)).toEqual(["build"]);
    await expect(flows.stepsOfRun(runId)).resolves.toMatchObject({
      steps: [{ id: "build" }],
    });
  });

  it("shows a conversation without the marker that ends a step, nor the reply it leaves empty", async () => {
    const quoted = "I end with <verdikt-step-done/>";
    vi.spyOn(
      bed.module.get(SessionService),
      "conversationOf",
    ).mockResolvedValue({
      whole: true,
      messages: [
        { from: "user", text: "<verdikt-step-done/>" },
        { from: "assistant", text: quoted },
        { from: "assistant", text: "Built.\n\n<verdikt-step-done/>" },
        { from: "assistant", text: "<verdikt-step-done/>" },
      ],
    });

    await expect(
      bed.queries.execute(
        new ReadArchivedConversationQuery({
          sessionId: firstSessionIdOf(TASK),
        }),
      ),
    ).resolves.toEqual({
      whole: true,
      messages: [
        { from: "user", text: "<verdikt-step-done/>" },
        { from: "assistant", text: quoted },
        { from: "assistant", text: "Built." },
      ],
    });
  });

  it("starts, writes and recreates nothing when it is opened", async () => {
    const processes = fakeProcessesOf(bed.module);
    const recreated = vi.spyOn(bed.module.get(WorktreeService), "recreate");
    const state = async () => ({
      rows: await rowsOfEveryTable(bed.module),
      files: new Map(bed.disk.files),
      folders: new Set(bed.disk.madeFolders),
      worktrees: bed.git.worktreesOf(ROOT),
      spawned: processes.spawned.length,
    });
    const before = await state();

    await expect(
      bed.queries.execute(new GetArchivedTaskQuery({ taskId: TASK })),
    ).resolves.not.toBeNull();
    await bed.queries.execute(new ListArchivedDocumentsQuery({ taskId: TASK }));
    await expect(
      bed.queries.execute(
        new ReadArchivedDocumentQuery({ taskId: TASK, path: plan }),
      ),
    ).resolves.toMatchObject({ kind: "read" });
    await bed.queries.execute(
      new ReadArchivedConversationQuery({ sessionId: firstSessionIdOf(TASK) }),
    );
    const flows = bed.module.get(FlowService);
    await flows.taskRuns([TASK]);
    await flows.stepsOfRun(runId);
    await flows.runStep({ runId, seq: 0 });
    await bed.module.get(ScriptService).step({ runId, seq: 0, attempt: null });

    await expect(state()).resolves.toEqual(before);
    expect(recreated).not.toHaveBeenCalled();
    expect((await archivedTasks(bed)).map(({ id }) => id)).toEqual([TASK]);
  });
});

describe("the archived task of a flow that worked in the user's own checkout", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlowArchives();
    bed.skillDisk.put(`${ROOT}/.claude/skills`, [
      { folder: "implement", text: "" },
    ]);
    bed.flowDisk.put(`${ROOT}/.verdikt/flows`, [
      { name: "tidy", text: "task: false\nsteps:\n  - skill: implement\n" },
    ]);
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK,
      prompt: "/tidy the readme",
      session: firstSessionOf(TASK),
    });
    await bed.commands.execute(new ArchiveTaskCommand({ taskId: TASK }));
    await bed.queries.execute(new AwaitArchiveQuery({ taskId: TASK }));
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("says it worked there, and lists its documents without a server", async () => {
    await expect(
      bed.queries.execute(new GetArchivedTaskQuery({ taskId: TASK })),
    ).resolves.toMatchObject({ files: "checkout" });
    await expect(
      bed.queries.execute(new ListArchivedDocumentsQuery({ taskId: TASK })),
    ).resolves.toMatchObject({ place: "here" });
  });
});
