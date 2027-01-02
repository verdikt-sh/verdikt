import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CommandBus, EventBus } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CommentService } from "@repo/core/modules/comment/comment.service";
import { CoreSecretStoreModule } from "@repo/core/modules/secret-store/secret-store.module";
import type {
  PokeClosure,
  PokeListener,
  PullResult,
  PullWindowInput,
  PushBatch,
  SyncChange,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ServerTooManyAttemptsException } from "@repo/core/modules/server/domain/server/server.exceptions";
import { CoreServerModule } from "@repo/core/modules/server/server.module";
import { ServerService } from "@repo/core/modules/server/server.service";
import { WakeSyncCommand } from "@repo/core/modules/sync/commands/wake-sync/wake-sync.command";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import { StorageSeqPulledEvent } from "@repo/core/modules/sync/domain/sync-organisation/storage-seq-pulled.event";
import { SyncEngineService } from "@repo/core/modules/sync/services/sync-engine/sync-engine.service";
import { SyncPokeService } from "@repo/core/modules/sync/services/sync-poke/sync-poke.service";
import { SyncRetryService } from "@repo/core/modules/sync/services/sync-retry/sync-retry.service";
import { SyncStatusService } from "@repo/core/modules/sync/services/sync-status/sync-status.service";
import { CoreSyncModule } from "@repo/core/modules/sync/sync.module";
import { TaskActivityService } from "@repo/core/modules/task-activity/task-activity.service";
import { TeamService } from "@repo/core/modules/team/team.service";
import { writeCommentThread } from "@repo/core/test-utils/comment-testing";
import {
  bootDocuments,
  type DocumentBed,
  documentRowsOf,
  documentTaskId,
  documentTaskTitle,
} from "@repo/core/test-utils/document-testing";
import {
  CONNECTED_ORGANISATION_ID,
  serverApiOf,
  withoutComputerName,
} from "@repo/core/test-utils/server-testing";
import { writtenIn } from "@repo/core/test-utils/sync-testing";
import {
  breakMemberTaskReads,
  mirroredDocumentIds,
  mirroredTaskIds,
} from "@repo/core/test-utils/team-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const OPEN = {
  encrypt: (plain: string) => Promise.resolve(plain),
  decrypt: (cipher: string) => Promise.resolve(cipher),
};

const EMAIL = "alex@northwind.dev";

const SCRIPT = {
  answers: "ok",
  organisation: "Northwind",
  organisationId: "0193f5a0-7c1e-7a00-8000-000000000001",
  release: "0.1.0",
  protocol: 1,
  appFloor: { protocol: 1, release: "0.1.0" },
  accounts: [{ email: EMAIL, password: "pw", role: "member" }],
};

const ELSEWHERE = "2027-01-01T10:00:00.000Z";

const DAY_MS = 24 * 60 * 60 * 1000;

const GRACE = "grace";

const THEIR_TASK = "0193f5a0-7c1e-7a00-8000-0000000000a1";

async function until(found: () => Promise<boolean>): Promise<void> {
  await vi.waitFor(async () => {
    expect(await found()).toBe(true);
  });
}

describe("SyncPullService, run by the sync engine", () => {
  let directory: string;
  let bed: DocumentBed;
  let engine: SyncEngineService;
  let server: ServerService;
  let organisations: SyncOrganisationRepositoryPort;
  let pushed: PushBatch[];
  let windows: PullWindowInput[];
  let pullAll: (window: PullWindowInput) => Promise<PullResult>;
  let sockets: PokeListener[];

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-sync-pull-"));
    const scriptFile = join(directory, "test-server.json");
    await writeFile(scriptFile, JSON.stringify(SCRIPT));
    bed = await bootDocuments({
      env: { VERDIKT_APP_VERSION: "0.1.0" },
      imports: [
        CoreSecretStoreModule.forRoot({ cipher: OPEN }),
        CoreServerModule.forRoot({ scriptFile }),
        CoreSyncModule.forRoot({ scriptFile: null }),
      ],
      overrides: withoutComputerName(),
    });
    engine = bed.module.get(SyncEngineService);
    server = bed.module.get(ServerService);
    organisations = bed.module.get<symbol, SyncOrganisationRepositoryPort>(
      SYNC_ORGANISATION_REPOSITORY,
    );
    pushed = [];
    windows = [];
    const push = server.pushMutations.bind(server);
    vi.spyOn(server, "pushMutations").mockImplementation((input) => {
      pushed.push(input.batch);
      return push(input);
    });
    const pullChanges = server.pullChanges.bind(server);
    pullAll = (window) =>
      pullChanges({ orgId: CONNECTED_ORGANISATION_ID, window });
    vi.spyOn(server, "pullChanges").mockImplementation(({ window }) => {
      windows.push(window);
      return pullAll(window);
    });
    sockets = [];
    const watchPokes = server.watchPokes.bind(server);
    vi.spyOn(server, "watchPokes").mockImplementation((input) => {
      sockets.push(input.listener);
      return watchPokes(input);
    });
  });

  afterEach(async () => {
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  async function connectWithTask(): Promise<void> {
    await bed.createTask({ index: 1, title: "Fix the login" });
    await server.connect({
      server: "https://verdikt.northwind.dev",
      email: EMAIL,
      password: "pw",
    });
    const membership = await server.membership(CONNECTED_ORGANISATION_ID);
    await writtenIn(bed.module, {
      orgId: membership?.organisationId ?? "",
      owner: membership?.memberId ?? "",
    });
    await engine.wake(null);
    await until(async () => (await cursor()) > 0);
  }

  function shownState(): Promise<string> {
    return bed.module
      .get(SyncStatusService)
      .current()
      .then(({ status }) => status.state);
  }

  function holdPulls(): { release: () => void } {
    const held = Promise.withResolvers<void>();
    vi.mocked(server.pullChanges).mockImplementation(async ({ window }) => {
      windows.push(window);
      await held.promise;
      return pullAll(window);
    });
    return {
      release: () => {
        held.resolve();
      },
    };
  }

  async function cursor(): Promise<number> {
    return (await organisations.findAttached()).at(0)?.cursor ?? 0;
  }

  it("announces the storage number of a pull each time it moved, and only then", async () => {
    const heard: StorageSeqPulledEvent[] = [];
    bed.module.get(EventBus).subscribe((event) => {
      if (event instanceof StorageSeqPulledEvent) {
        heard.push(event);
      }
    });
    await connectWithTask();
    expect(heard).toEqual([]);

    const pulls = vi.mocked(server.pullChanges);
    for (const storage of [3, 3, null, 4]) {
      const next = (await cursor()) + 1;
      pulls.mockResolvedValue({
        changes: [],
        cursor: next,
        reached: next,
        more: false,
        directory: null,
        storage,
        history: null,
      });
      sockets.at(-1)?.poke(next);
      await until(async () => (await cursor()) === next);
    }
    await until(() => Promise.resolve(heard.length === 2));

    expect(heard).toEqual([
      new StorageSeqPulledEvent(CONNECTED_ORGANISATION_ID, 3),
      new StorageSeqPulledEvent(CONNECTED_ORGANISATION_ID, 4),
    ]);
  });

  function threadsOn(taskId: string): Promise<string[]> {
    return bed.module
      .get(CommentService)
      .threadsOf(taskId)
      .then((threads) => threads.map(({ id }) => id));
  }

  async function ownRows(): Promise<readonly SyncChange[]> {
    const { changes } = await pullAll({ after: 0, limit: 500 });
    return changes;
  }

  function title(): Promise<string | null> {
    return documentTaskTitle(bed, 1);
  }

  function renamedElsewhere(name: string): Promise<unknown> {
    const sent = pushed
      .flatMap(({ mutations }) => mutations)
      .find(({ args }) => args.id === documentTaskId(1));
    return server.pushMutations({
      orgId: CONNECTED_ORGANISATION_ID,
      batch: {
        clientId: "0193f5a0-7c1e-7a00-8000-0000000000ee",
        mutations: [
          {
            id: 1,
            name: "task.save",
            args: { ...sent?.args, title: name, updatedAt: ELSEWHERE },
          },
        ],
      },
    });
  }

  it("pulls its own echo after the upload and leaves the task as it was", async () => {
    await connectWithTask();

    expect(await title()).toBe("Fix the login");
    expect(windows[0]).toMatchObject({ after: 0, limit: 500 });
  });

  it("pulls the echo of its documents and leaves them to the files on disk", async () => {
    await connectWithTask();

    const { changes } = await pullAll({ after: 0, limit: 500 });

    expect(changes.map(({ table }) => table)).toContain("document");
    expect(await title()).toBe("Fix the login");
    expect(bed.logger.messages("error")).toEqual([]);
  });

  it("pulls at each poke and shows a rename another Mac of the same member pushed", async () => {
    await connectWithTask();

    await renamedElsewhere("Renamed elsewhere");

    await until(async () => (await title()) === "Renamed elsewhere");
    expect(await title()).toBe("Renamed elsewhere");
  });

  it("pulls page after page while the server says there is more", async () => {
    vi.mocked(server.pullChanges).mockImplementation(async ({ window }) => {
      windows.push(window);
      return pageOfOne(await pullAll(window));
    });

    await connectWithTask();
    await renamedElsewhere("Renamed elsewhere");

    await until(async () => (await title()) === "Renamed elsewhere");
    expect(windows.length).toBeGreaterThan(1);
  });

  it("hands the comment module, with each page of a long pull, the cursor of that page beside how far the server reached", async () => {
    await connectWithTask();
    const before = await cursor();
    const applied = vi.spyOn(bed.module.get(CommentService), "applyRemote");
    const page = pageOf(before, [
      { table: "comment_thread", row: theirThread() },
      { table: "task", row: theirTask() },
    ]);

    vi.mocked(server.pullChanges)
      .mockResolvedValueOnce(pageOfOne(page))
      .mockResolvedValueOnce({ ...page, changes: page.changes.slice(1) });
    sockets.at(-1)?.poke(page.cursor);
    await until(async () => (await cursor()) === page.cursor);

    expect(
      applied.mock.calls.map(([rows]) => [rows.cursor, rows.reached]),
    ).toEqual([
      [before + 1, before + 2],
      [before + 2, before + 2],
    ]);
  });

  async function nextPull(page: PullResult): Promise<void> {
    vi.mocked(server.pullChanges).mockResolvedValueOnce(page);
    sockets.at(-1)?.poke(page.cursor);
    await until(async () => (await cursor()) === page.cursor);
  }

  it("keeps the task of another member in its mirror and the thread they opened on its own document, in a page that also brings its own rename", async () => {
    await connectWithTask();
    const before = await cursor();
    const { changes } = await pullAll({ after: 0, limit: 500 });
    const echo = changes.find(({ table }) => table === "task");

    await nextPull(
      pageOf(before, [
        {
          table: "task",
          row: { ...echo?.row, title: "Renamed here", updatedAt: ELSEWHERE },
        },
        { table: "task", row: theirTask() },
        { table: "comment_thread", row: theirThread() },
      ]),
    );

    expect(await title()).toBe("Renamed here");
    await expect(mirroredTaskIds(bed.module)).resolves.toEqual([THEIR_TASK]);
    const threads = await bed.module
      .get(CommentService)
      .threadsOf(documentTaskId(1));
    expect(threads.map(({ id }) => id)).toEqual([THEIR_THREAD]);
  });

  it("tells the board which tasks a pulled page touched: the tasks and documents of another member, and the tasks their threads are on", async () => {
    await connectWithTask();
    const touched = vi.spyOn(bed.module.get(TeamService), "touched");

    await nextPull(
      pageOf(await cursor(), [
        { table: "task", row: theirTask() },
        { table: "document", row: theirDocument() },
        { table: "comment_thread", row: theirThread() },
      ]),
    );

    expect(touched).toHaveBeenCalledWith([THEIR_TASK, documentTaskId(1)]);
  });

  it("keeps the pulled activity of another member's task for the board, and tells the board the task changed", async () => {
    await connectWithTask();
    const touched = vi.spyOn(bed.module.get(TeamService), "touched");

    await nextPull(
      pageOf(await cursor(), [
        { table: "task", row: theirTask() },
        { table: "task_activity", row: memberActivity() },
      ]),
    );

    expect(touched).toHaveBeenCalledWith([THEIR_TASK]);
    const activities = await bed.module
      .get(TaskActivityService)
      .ofMemberTasks(CONNECTED_ORGANISATION_ID, [THEIR_TASK]);
    expect(activities.get(THEIR_TASK)).toMatchObject({
      flow: { name: "ship", step: "review", index: 4, count: 8 },
      sessions: 2,
      working: 1,
    });
  });

  it("forgets the activity of another member's task once the task is gone", async () => {
    await connectWithTask();
    await nextPull(
      pageOf(await cursor(), [
        { table: "task", row: theirTask() },
        { table: "task_activity", row: memberActivity() },
      ]),
    );

    await nextPull(
      pageOf(await cursor(), [
        {
          table: "task",
          row: theirTask({ deletedAt: "2026-11-03T09:00:00.000Z" }),
        },
      ]),
    );

    const activities = await bed.module
      .get(TaskActivityService)
      .ofMemberTasks(CONNECTED_ORGANISATION_ID, null);
    expect(activities.size).toBe(0);
  });

  it("applies a pulled page even when a member task a viewer watches cannot be read again", async () => {
    await connectWithTask();
    const controller = new AbortController();
    const stream = bed.module
      .get(TeamService)
      .watchTask(
        { taskId: THEIR_TASK, after: 0, space: "shown" },
        { signal: controller.signal },
      );
    await stream.next();
    breakMemberTaskReads(bed.module);

    await nextPull(
      pageOf(await cursor(), [{ table: "task", row: theirTask() }]),
    );
    controller.abort();

    await expect(mirroredTaskIds(bed.module)).resolves.toEqual([THEIR_TASK]);
    await vi.waitFor(() => {
      expect(bed.logger.messages("warn")).toContain(
        "a member task could not be read again",
      );
    });
  });

  it("keeps the rows of another member from a page that holds nothing of its own, without counting a pull for its lists", async () => {
    await connectWithTask();
    const statuses = bed.module.get(SyncStatusService);
    const pulled = (await statuses.current()).pulled;

    await nextPull(
      pageOf(await cursor(), [{ table: "task", row: theirTask() }]),
    );

    await expect(mirroredTaskIds(bed.module)).resolves.toEqual([THEIR_TASK]);
    expect((await statuses.current()).pulled).toBe(pulled);
  });

  it("asks the server once for the directory when an owner it does not know shows up", async () => {
    await connectWithTask();
    const asked = vi.spyOn(serverApiOf(bed.module), "listMemberDirectory");

    await nextPull(
      pageOf(await cursor(), [{ table: "task", row: theirTask() }]),
    );
    await nextPull(
      pageOf(await cursor(), [
        { table: "task", row: theirTask({ updatedAt: ELSEWHERE }) },
      ]),
    );

    expect(asked).toHaveBeenCalledTimes(1);
  });

  it("goes on with the pull when the directory cannot be read", async () => {
    await connectWithTask();
    vi.spyOn(serverApiOf(bed.module), "listMemberDirectory").mockResolvedValue({
      ok: false,
      failure: "unreachable",
    });

    await nextPull(
      pageOf(await cursor(), [{ table: "task", row: theirTask() }]),
    );

    await expect(mirroredTaskIds(bed.module)).resolves.toEqual([THEIR_TASK]);
  });

  it("pulls again from the start once a task of another member comes back into its window, and ends at the server's cursor", async () => {
    await connectWithTask();
    const before = await cursor();
    const now = bed.module.get(ClockService).now();
    const longAgo = new Date(now.getTime() - 40 * DAY_MS).toISOString();
    const pulls = vi.mocked(server.pullChanges);
    pulls
      .mockResolvedValueOnce({
        ...pageOf(before, [
          { table: "task", row: theirTask({ archivedAt: longAgo }) },
        ]),
        more: true,
      })
      .mockResolvedValueOnce(
        pageOf(before + 1, [
          { table: "task", row: theirTask({ updatedAt: ELSEWHERE }) },
        ]),
      );
    const asked = pulls.mock.calls.length;
    const { cursor: reached } = await pullAll({ after: 0, limit: 500 });

    sockets.at(-1)?.poke(before + 2);

    await until(async () => pulls.mock.calls.length >= asked + 3);
    await until(async () => (await cursor()) === reached);
    expect(
      pulls.mock.calls
        .slice(asked, asked + 3)
        .map(([{ window }]) => window.after),
    ).toEqual([before, before + 1, 0]);
    await expect(mirroredTaskIds(bed.module)).resolves.toEqual([THEIR_TASK]);
  });

  it("asks for a replay from the start at most once in a pass, even when the replay brings a task back again", async () => {
    await connectWithTask();
    const before = await cursor();
    const now = bed.module.get(ClockService).now();
    const longAgo = new Date(now.getTime() - 40 * DAY_MS).toISOString();
    const outside = {
      table: "task" as const,
      row: theirTask({ archivedAt: longAgo }),
    };
    const back = {
      table: "task" as const,
      row: theirTask({ updatedAt: ELSEWHERE }),
    };
    const { cursor: reached } = await pullAll({ after: 0, limit: 500 });
    const pulls = vi.mocked(server.pullChanges);
    pulls
      .mockResolvedValueOnce({
        ...pageOf(before, [outside]),
        more: true,
        directory: null,
        storage: null,
        history: null,
      })
      .mockResolvedValueOnce(pageOf(before + 1, [back]))
      .mockResolvedValueOnce({
        ...pageOf(0, [outside]),
        more: true,
        directory: null,
        storage: null,
        history: null,
      })
      .mockResolvedValueOnce({ ...pageOf(1, [back]), cursor: reached });
    const asked = pulls.mock.calls.length;

    sockets.at(-1)?.poke(before + 2);

    await until(async () => pulls.mock.calls.length >= asked + 4);
    await until(async () => (await cursor()) === reached);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(
      pulls.mock.calls
        .slice(asked, asked + 4)
        .map(([{ window }]) => window.after),
    ).toEqual([before, before + 1, 0, 1]);
    expect(await cursor()).toBe(reached);
    await expect(mirroredTaskIds(bed.module)).resolves.toEqual([THEIR_TASK]);
  });

  it("keeps a document and a thread of another member pulled in a page before their task", async () => {
    await connectWithTask();
    const before = await cursor();
    const pulls = vi.mocked(server.pullChanges);
    pulls
      .mockResolvedValueOnce({
        ...pageOf(before, [
          { table: "document", row: theirDocument() },
          { table: "comment_thread", row: theirThread(THEIR_TASK) },
        ]),
        more: true,
      })
      .mockResolvedValueOnce(
        pageOf(before + 2, [
          { table: "task", row: theirTask({ updatedAt: ELSEWHERE }) },
        ]),
      );

    sockets.at(-1)?.poke(before + 3);

    await until(async () => (await cursor()) === before + 3);
    await expect(mirroredDocumentIds(bed.module)).resolves.toEqual([
      THEIR_DOCUMENT,
    ]);
    const threads = await bed.module.get(CommentService).threadsOf(THEIR_TASK);
    expect(threads.map(({ id }) => id)).toEqual([THEIR_THREAD]);
  });

  describe("what the server deleted under its keeping policy", () => {
    const THREAD = "0193f5a0-7c1e-7a00-8000-0000000000d1";
    const FIRST = "0193f5a0-7c1e-7a00-8000-0000000000d2";
    const REPLY = "0193f5a0-7c1e-7a00-8000-0000000000d3";
    const PRUNED = { updatedAt: ELSEWHERE, deletedAt: ELSEWHERE };

    function prunedRow(change: SyncChange): Omit<SyncChange, "seq"> {
      const { table, row } = change;
      const anchor = { unit: "block", exact: "t", prefix: null, suffix: null };
      const emptied: Partial<Record<SyncChange["table"], object>> = {
        comment_thread: { anchor },
        comment: { body: "" },
      };
      return { table, row: { ...row, ...PRUNED, ...emptied[table] } };
    }

    it("takes its member's own thread away, whose tombstone keeps one character of excerpt, with its comments before it in a page of their own", async () => {
      await connectWithTask();
      await writeCommentThread(bed.commands, {
        threadId: THREAD,
        taskId: documentTaskId(1),
        path: "plan.md",
        commentIds: [FIRST, REPLY],
      });
      await engine.wake(null);
      await until(
        async () =>
          (await ownRows()).filter(({ table }) => table === "comment")
            .length === 2,
      );
      await until(
        async () => (await cursor()) === ((await ownRows()).at(-1)?.seq ?? 0),
      );
      expect(await threadsOn(documentTaskId(1))).toEqual([THREAD]);
      const rows = await ownRows();
      const thread = rows.filter(({ table }) => table === "comment_thread");
      const comments = rows.filter(({ table }) => table === "comment");

      await nextPull(pageOf(await cursor(), comments.map(prunedRow)));
      await nextPull(pageOf(await cursor(), thread.map(prunedRow)));

      expect(await threadsOn(documentTaskId(1))).toEqual([]);
      expect(bed.logger.messages("warn")).not.toContain(
        "a pulled comment row could not be read, it is skipped",
      );
    });

    it("takes the thread and the document of another member away", async () => {
      await connectWithTask();
      const thread: Omit<SyncChange, "seq"> = {
        table: "comment_thread",
        row: theirThread(THEIR_TASK),
      };
      const document: Omit<SyncChange, "seq"> = {
        table: "document",
        row: theirDocument(),
      };
      await nextPull(
        pageOf(await cursor(), [
          { table: "task", row: theirTask() },
          document,
          thread,
        ]),
      );
      expect(await mirroredDocumentIds(bed.module)).toEqual([THEIR_DOCUMENT]);
      expect(await threadsOn(THEIR_TASK)).toEqual([THEIR_THREAD]);

      await nextPull(
        pageOf(
          await cursor(),
          [document, thread].map((change) => prunedRow({ ...change, seq: 0 })),
        ),
      );

      expect(await mirroredDocumentIds(bed.module)).toEqual([]);
      expect(await threadsOn(THEIR_TASK)).toEqual([]);
    });

    it("leaves its member's own document as it is here, and sends nothing back", async () => {
      await connectWithTask();
      const before = await documentRowsOf(bed, documentTaskId(1));
      expect(before.map(({ deleted }) => deleted)).toContain(false);
      const sent = pushed.length;
      const documents = (await ownRows()).filter(
        ({ table }) => table === "document",
      );

      await nextPull(pageOf(await cursor(), documents.map(prunedRow)));
      await engine.wake(null);

      expect(await documentRowsOf(bed, documentTaskId(1))).toEqual(before);
      expect(pushed).toHaveLength(sent);
    });
  });

  it("counts a pull that brought only documents of its member, and not one that brought only the tasks and documents of another", async () => {
    await connectWithTask();
    const statuses = bed.module.get(SyncStatusService);
    const { changes } = await pullAll({ after: 0, limit: 500 });
    const echo = changes.find(({ table }) => table === "document");
    const first = (await statuses.current()).pulled;

    await nextPull(
      pageOf(await cursor(), [{ table: "document", row: { ...echo?.row } }]),
    );
    const mine = (await statuses.current()).pulled;
    await nextPull(
      pageOf(await cursor(), [
        { table: "task", row: theirTask() },
        { table: "document", row: theirDocument() },
      ]),
    );

    expect(mine).toBe(first + 1);
    expect((await statuses.current()).pulled).toBe(mine);
  });

  it("keeps a row of another member out of its own task with the same id, and still moves its cursor past it", async () => {
    await connectWithTask();
    const before = await cursor();
    vi.mocked(server.pullChanges).mockResolvedValueOnce({
      changes: [
        {
          seq: before + 5,
          table: "task",
          row: {
            id: documentTaskId(1),
            owner: "someone-else",
            title: "Not mine",
          },
        },
      ],
      cursor: before + 5,
      reached: before + 5,
      more: false,
      directory: null,
      storage: null,
      history: null,
    });

    await renamedElsewhere("Renamed elsewhere");

    await until(async () => (await cursor()) === before + 5);
    expect(await title()).toBe("Fix the login");
  });

  it("skips a task of its member that is not on this device, and says so in the log", async () => {
    await connectWithTask();
    const before = await cursor();
    const { changes } = await pullAll({ after: 0, limit: 500 });
    const echo = changes.find(({ table }) => table === "task");
    vi.mocked(server.pullChanges).mockResolvedValueOnce({
      changes: [
        {
          seq: before + 1,
          table: "task",
          row: { ...echo?.row, id: documentTaskId(9) },
        },
      ],
      cursor: before + 1,
      reached: before + 1,
      more: false,
      directory: null,
      storage: null,
      history: null,
    });

    await renamedElsewhere("Renamed elsewhere");

    await until(async () => (await cursor()) === before + 1);
    expect(bed.logger.messages("info")).toContain(
      "a pulled task is not on this device, it is skipped",
    );
  });

  it("applies the same rows again without change when its cursor was lost after applying them", async () => {
    await connectWithTask();
    const save = organisations.save.bind(organisations);
    vi.spyOn(organisations, "save").mockRejectedValueOnce(
      new Error("the host stopped"),
    );
    const before = await cursor();

    await renamedElsewhere("Renamed elsewhere");
    await until(async () => (await title()) === "Renamed elsewhere");
    vi.mocked(organisations.save).mockImplementation(save);
    await engine.wake(null);

    expect(await title()).toBe("Renamed elsewhere");
    expect(await cursor()).toBeGreaterThan(before);
  });

  it("pulls the echo of a write in the run that pushed it, with no poke from the server", async () => {
    await connectWithTask();
    bed.module.get(SyncPokeService).closeAll();
    vi.mocked(server.watchPokes).mockImplementation(({ listener }) => {
      sockets.push(listener);
      return Promise.resolve({ close: () => undefined });
    });
    await bed.module
      .get(CommandBus)
      .execute(new WakeSyncCommand({ orgId: null }));
    await until(() => Promise.resolve(sockets.length === 2));
    const pushes = pushed.length;

    await bed.createTask({ index: 2, title: "Ship the export" });

    await until(() => Promise.resolve(pushed.length > pushes));
    await until(
      async () =>
        (await cursor()) >= (await pullAll({ after: 0, limit: 500 })).reached,
    );
    expect(sockets).toHaveLength(2);
  });

  describe("the sync status", () => {
    it("says syncing after the first upload until its first pull answered, then synced", async () => {
      await bed.createTask({ index: 1, title: "Fix the login" });
      const pulls = holdPulls();
      await server.connect({
        server: "https://verdikt.northwind.dev",
        email: EMAIL,
        password: "pw",
      });
      void engine.wake(null);
      await until(() => Promise.resolve(windows.length > 0));

      const during = await shownState();
      pulls.release();

      await until(async () => (await shownState()) === "synced");
      expect(during).toBe("syncing");
    });

    it("says syncing from the poke of a change another Mac pushed until its pull answered", async () => {
      await connectWithTask();
      const pulls = holdPulls();
      const before = windows.length;

      await renamedElsewhere("Renamed elsewhere");
      await until(() => Promise.resolve(windows.length > before));

      const during = await shownState();
      pulls.release();

      await until(async () => (await shownState()) === "synced");
      expect([during, await title()]).toEqual(["syncing", "Renamed elsewhere"]);
    });

    it("says syncing while a new write waits for the server's answer, and synced once its echo is pulled", async () => {
      await connectWithTask();
      const answered = Promise.withResolvers<void>();
      const push = vi.mocked(server.pushMutations).getMockImplementation();
      let calls = 0;
      vi.mocked(server.pushMutations).mockImplementation(async (batch) => {
        calls += 1;
        await answered.promise;
        return push === undefined ? server.pushMutations(batch) : push(batch);
      });

      await bed.createTask({ index: 2, title: "Ship the export" });
      await until(() => Promise.resolve(calls > 0));

      const during = await shownState();
      answered.resolve();

      await until(async () => (await shownState()) === "synced");
      expect(during).toBe("syncing");
      expect(await cursor()).toBe(
        (await pullAll({ after: 0, limit: 500 })).reached,
      );
    });
  });

  it("pulls once after it opens its socket again on a wake, with no poke past its cursor", async () => {
    await connectWithTask();
    bed.module.get(SyncPokeService).closeAll();
    await renamedElsewhere("Renamed while asleep");
    vi.mocked(server.watchPokes).mockImplementation(({ listener }) => {
      sockets.push(listener);
      return Promise.resolve({ close: () => undefined });
    });

    await bed.module
      .get(CommandBus)
      .execute(new WakeSyncCommand({ orgId: null }));

    await until(async () => (await title()) === "Renamed while asleep");
    expect(sockets).toHaveLength(2);
  });

  it("counts in the sync status each pull that brought rows of its member, for the page to read its lists again", async () => {
    await connectWithTask();
    const statuses = bed.module.get(SyncStatusService);
    const before = (await statuses.current()).pulled;

    await renamedElsewhere("Renamed elsewhere");

    await until(async () => (await statuses.current()).pulled > before);
    expect((await statuses.current()).pulled).toBe(before + 1);
  });

  it.each(["signed-out", "lost"] as const)(
    "opens its socket again through the check a socket closed as %s asks for",
    async (why: PokeClosure) => {
      await connectWithTask();
      const check = vi.spyOn(server, "check");

      sockets.at(-1)?.closed(why, null);

      await until(() => Promise.resolve(sockets.length === 2));
      expect(check).toHaveBeenCalledTimes(1);
    },
  );

  it.each(["refused", "unreachable"] as const)(
    "checks the server once a socket closed as %s, and opens a new one at the next trigger",
    async (why: PokeClosure) => {
      await connectWithTask();
      const check = vi.spyOn(server, "check");

      sockets.at(-1)?.closed(why, null);
      const before = sockets.length;
      await engine.wake(null);

      expect([check.mock.calls.length, before, sockets.length]).toEqual([
        1, 1, 2,
      ]);
    },
  );

  it("leaves a socket its check reopened closed when it drops again before a change, until the next check or trigger", async () => {
    await connectWithTask();
    const check = vi.spyOn(server, "check");
    sockets.at(-1)?.closed("lost", null);
    await until(() => Promise.resolve(sockets.length === 2));

    sockets.at(-1)?.closed("lost", null);
    const before = sockets.length;
    await engine.wake(null);

    expect([check.mock.calls.length, before, sockets.length]).toEqual([
      1, 2, 3,
    ]);
  });

  it("holds the pulls for the wait a busy server gave", async () => {
    await connectWithTask();
    await engine.wake(null);
    const retries = bed.module.get(SyncRetryService);
    vi.mocked(server.pullChanges).mockRejectedValueOnce(
      new ServerTooManyAttemptsException("slow", 60_000),
    );

    sockets.at(-1)?.poke((await cursor()) + 1);
    await until(() =>
      Promise.resolve(retries.pullsHeld(CONNECTED_ORGANISATION_ID)),
    );
    bed.clock.advance(60_000);

    expect(retries.pullsHeld(CONNECTED_ORGANISATION_ID)).toBe(false);
  });

  it("closes its poke socket once the app is solo again", async () => {
    await connectWithTask();
    const close = vi.spyOn(bed.module.get(SyncPokeService), "close");

    await server.disconnect(CONNECTED_ORGANISATION_ID);
    await engine.wake(null);

    expect(close).toHaveBeenCalled();
  });
});

const THEIR_THREAD = "0193f5a0-7c1e-7a00-8000-0000000000b1";

function pageOf(
  after: number,
  rows: readonly Omit<SyncChange, "seq">[],
): PullResult {
  const changes = rows.map((change, index) => ({
    ...change,
    seq: after + index + 1,
  }));
  const last = after + rows.length;
  return {
    changes,
    cursor: last,
    reached: last,
    more: false,
    directory: null,
    storage: null,
    history: null,
  };
}

function memberActivity(): Record<string, unknown> {
  return {
    id: THEIR_TASK,
    owner: GRACE,
    updatedAt: "2026-11-02T09:00:00.000Z",
    deletedAt: null,
    flowName: "ship",
    personal: false,
    runStatus: "running",
    stepName: "review",
    stepRound: 0,
    stepIndex: 4,
    stepCount: 8,
    sessions: 2,
    working: 1,
    needsInput: 0,
    failed: 0,
  };
}

function theirTask(
  change: Partial<Record<string, unknown>> = {},
): Record<string, unknown> {
  return {
    id: THEIR_TASK,
    owner: GRACE,
    visibility: "organization",
    createdAt: "2026-11-01T09:00:00.000Z",
    updatedAt: "2026-11-02T09:00:00.000Z",
    deletedAt: null,
    title: "Their task",
    repoName: "verdikt",
    branch: "feat/theirs",
    archivedAt: null,
    ...change,
  };
}

function theirThread(
  taskId: string = documentTaskId(1),
): Record<string, unknown> {
  return {
    id: THEIR_THREAD,
    owner: GRACE,
    visibility: "organization",
    createdAt: "2026-11-02T09:00:00.000Z",
    updatedAt: "2026-11-02T09:00:00.000Z",
    deletedAt: null,
    taskId,
    path: "plan.md",
    anchor: { unit: "block", exact: "the plan", prefix: null, suffix: null },
    resolvedAt: null,
    resolvedBy: null,
  };
}

const THEIR_DOCUMENT = "0193f5a0-7c1e-7a00-8000-0000000000c1";

function theirDocument(): Record<string, unknown> {
  return {
    id: THEIR_DOCUMENT,
    owner: GRACE,
    visibility: "organization",
    createdAt: "2026-11-02T09:00:00.000Z",
    updatedAt: "2026-11-02T09:00:00.000Z",
    deletedAt: null,
    taskId: THEIR_TASK,
    path: "plan.md",
    contentHash: "hash-plan",
    size: 12,
  };
}

function pageOfOne(all: PullResult): PullResult {
  const [first] = all.changes;
  if (first === undefined) {
    return all;
  }
  return {
    changes: [first],
    cursor: first.seq,
    reached: all.reached,
    more: all.changes.length > 1,
    directory: all.directory,
    storage: all.storage,
    history: null,
  };
}
