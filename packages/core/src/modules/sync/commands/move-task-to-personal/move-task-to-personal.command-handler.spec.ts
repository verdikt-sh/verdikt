import { CommentService } from "@repo/core/modules/comment/comment.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { DisconnectCommand } from "@repo/core/modules/sync/commands/disconnect/disconnect.command";
import { MoveTaskToOrganisationCommand } from "@repo/core/modules/sync/commands/move-task-to-organisation/move-task-to-organisation.command";
import { MoveTaskToPersonalCommand } from "@repo/core/modules/sync/commands/move-task-to-personal/move-task-to-personal.command";
import {
  SYNC_DB,
  type SyncDb,
} from "@repo/core/modules/sync/database/sync.tables";
import { SyncReturnService } from "@repo/core/modules/sync/services/sync-return/sync-return.service";
import { SyncReturnedTaskService } from "@repo/core/modules/sync/services/sync-returned-task/sync-returned-task.service";
import { SyncWithdrawalService } from "@repo/core/modules/sync/services/sync-withdrawal/sync-withdrawal.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  commentRowsOnDevice,
  failCommentsReturn,
  replyInThread,
  resolveThread,
  writeCommentThread,
} from "@repo/core/test-utils/comment-testing";
import {
  documentRowsOf,
  documentTaskId,
  failDocumentsFollowing,
} from "@repo/core/test-utils/document-testing";
import { recordConversation } from "@repo/core/test-utils/flow-testing";
import {
  bootSyncDelivery,
  CONTOSO_ID,
  type SyncDeliveryBed,
} from "@repo/core/test-utils/sync-delivery-testing";
import { TASK_ACTIVITY_FEATURE } from "@repo/server-contract/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = documentTaskId(1);
const THREAD = "0190a3c2-7b1e-7c00-8000-000000010001";
const COMMENT = "0190a3c2-7b1e-7c00-8000-000000020001";
const THEIR_THREAD = "0190a3c2-7b1e-7c00-8000-000000010002";
const THEIR_COMMENT = "0190a3c2-7b1e-7c00-8000-000000020002";
const THEIR_ANSWER = "0190a3c2-7b1e-7c00-8000-000000020003";
const MY_REPLY = "0190a3c2-7b1e-7c00-8000-000000020004";
const LATE_COMMENT = "0190a3c2-7b1e-7c00-8000-000000020005";
const LATE_THREAD = "0190a3c2-7b1e-7c00-8000-000000010003";
const NEW_THREAD = "0190a3c2-7b1e-7c00-8000-000000010004";
const NEW_COMMENT = "0190a3c2-7b1e-7c00-8000-000000020006";
const PLAN = ".verdikt/tasks/fix-the-login/plan.md";

type Served = Readonly<Record<string, unknown>>;

describe("MoveTaskToPersonalCommandHandler", () => {
  let bed: SyncDeliveryBed;

  beforeEach(async () => {
    bed = await bootSyncDelivery({
      restarts: true,
      keepsDisk: true,
      features: [TASK_ACTIVITY_FEATURE],
    });
    await bed.connect();
    await bed.createTask(1, "Fix the login");
    writeFile("plan.md", "# Plan");
    await bed.core.shareable.scan(TASK);
    await writeCommentThread(bed.core.commands, {
      threadId: THREAD,
      taskId: TASK,
      path: PLAN,
      commentIds: [COMMENT],
    });
    await bed.settle();
    colleagueWrites([
      threadSave(THEIR_THREAD),
      commentSave(THEIR_COMMENT, THEIR_THREAD),
      commentSave(THEIR_ANSWER, THREAD),
    ]);
    await bed.settle();
    await replyInThread(bed.core.commands, {
      threadId: THEIR_THREAD,
      commentId: MY_REPLY,
    });
    await bed.settle();
    bed.tick();
  });

  afterEach(async () => {
    await bed.close();
  });

  function toPersonal(taskId = TASK): Promise<void> {
    return bed.core.commands.execute(
      new MoveTaskToPersonalCommand({ taskId, leavesBehind: false }),
    );
  }

  function toOrganisation(orgId = bed.orgId): Promise<void> {
    return bed.core.commands.execute(
      new MoveTaskToOrganisationCommand({ taskId: TASK, orgId }),
    );
  }

  function writeFile(name: string, content: string): void {
    bed.core.disk.files.set(
      `${bed.core.taskFolderOf("fix-the-login")}/${name}`,
      content,
    );
  }

  function loseFolder(): void {
    const folder = bed.core.worktreeOf("fix-the-login");
    for (const path of bed.core.disk.files.keys()) {
      if (path.startsWith(`${folder}/`)) bed.core.disk.files.delete(path);
    }
    bed.core.disk.dropFolder(folder);
  }

  function colleagueWrites(
    writes: Parameters<SyncDeliveryBed["writeAsAColleague"]>[0],
  ): void {
    bed.writeAsAColleague(writes);
  }

  function threadSave(id: string) {
    const at = bed.core.clock.now().toISOString();
    return {
      name: "commentThread.save" as const,
      args: {
        id,
        visibility: "organization",
        createdAt: at,
        updatedAt: at,
        deletedAt: null,
        taskId: TASK,
        path: PLAN,
        anchor: { unit: "block", exact: "Plan", prefix: null, suffix: null },
        resolvedAt: null,
        resolvedBy: null,
      },
    };
  }

  function commentSave(id: string, threadId: string) {
    const at = bed.core.clock.now().toISOString();
    return {
      name: "comment.save" as const,
      args: {
        id,
        visibility: "organization",
        createdAt: at,
        updatedAt: at,
        deletedAt: null,
        threadId,
        body: "Have a look.",
        editedAt: null,
      },
    };
  }

  function syncTables(): SyncDb {
    return bed.core.module.get<symbol, SyncDb>(SYNC_DB);
  }

  function records(): Promise<unknown> {
    return syncTables()
      .selectFrom("returned_task")
      .select(["org_id", "task_id", "stage", "conversations"])
      .execute();
  }

  function withdrawn(): Promise<{ name: string; row_id: string }[]> {
    return syncTables()
      .selectFrom("sync_withdrawal")
      .select(["name", "row_id"])
      .where("sent_at", "is", null)
      .orderBy("name")
      .orderBy("row_id")
      .execute();
  }

  async function onThisDevice() {
    const sharings = await bed.core.module.get(TaskService).sharingsOf([TASK]);
    return {
      task: sharings.get(TASK),
      title: await bed.core.module.get(TaskService).titleOf(TASK),
      ...(await commentRowsOnDevice(bed.core.module)),
      documents: (await documentRowsOf(bed.core, TASK)).map((document) => ({
        path: document.path,
        orgId: document.orgId,
        owner: document.owner,
        deleted: document.deleted,
        contentHash: document.contentHash,
      })),
      plan: bed.core.disk.files.get(
        `${bed.core.taskFolderOf("fix-the-login")}/plan.md`,
      ),
    };
  }

  async function wholeInPersonal() {
    const { orgId, owner } = await personal();
    const before = await onThisDevice();
    const mine = { org_id: orgId, owner };
    return {
      ...before,
      task: { ...before.task, orgId, owner },
      threads: before.threads.map((thread) => ({ ...thread, ...mine })),
      comments: before.comments
        .filter(({ id }) => id !== MY_REPLY)
        .map((comment) => ({ ...comment, ...mine })),
      memberThreads: [],
      memberComments: [],
      documents: before.documents.map((document) => ({
        ...document,
        orgId,
        owner,
      })),
    };
  }

  function personal() {
    return bed.core.module
      .get(PreferenceService)
      .localIdentity(bed.core.clock.now());
  }

  function mineOnServer(): Served[] {
    const colleagues = new Set([THEIR_THREAD, THEIR_COMMENT, THEIR_ANSWER]);
    return (
      [
        "task",
        "comment_thread",
        "comment",
        "document",
        "task_activity",
      ] as const
    )
      .flatMap((table) => bed.rowsOnServer(table))
      .filter(({ id }) => !colleagues.has(String(id)));
  }

  function liveOnServer(): unknown[] {
    return mineOnServer()
      .filter(({ deletedAt }) => (deletedAt ?? null) === null)
      .map(({ id }) => id);
  }

  async function serverAnswersAgain(): Promise<void> {
    await bed.server.check(bed.orgId);
    await bed.settle();
  }

  it("takes a task back whole to Personal, and off the server with its comments, documents and activity", async () => {
    const whole = await wholeInPersonal();
    expect(whole.comments).toMatchObject([{ body: "Why now?" }]);
    expect(whole.documents.length).toBeGreaterThan(0);

    await toPersonal();
    await expect(onThisDevice()).resolves.toEqual(whole);
    await bed.settle();

    expect(liveOnServer()).toEqual([]);
    expect(mineOnServer().length).toBeGreaterThan(4);
    await expect(withdrawn()).resolves.toEqual([]);
    await expect(records()).resolves.toEqual([
      {
        org_id: bed.orgId,
        task_id: TASK,
        stage: "returned",
        conversations: "pending",
      },
    ]);
  });

  it("leaves everything as it is when the server sends the withdrawal back, comments in a later page than their threads", async () => {
    const whole = await wholeInPersonal();
    bed.pullThrough({ page: 1, reaches: () => true });

    await toPersonal();
    await bed.settle();

    expect(liveOnServer()).toEqual([]);
    expect(bed.pulls.length).toBeGreaterThan(4);
    await expect(onThisDevice()).resolves.toEqual(whole);
  });

  it("keeps my comments when that echo lands between the task's move to the organisation again and its comments following", async () => {
    const whole = await wholeInPersonal();
    bed.pullThrough({ page: 1, reaches: () => false });
    await toPersonal();
    await bed.settle();
    expect(liveOnServer()).toEqual([]);
    vi.spyOn(
      bed.core.module.get(CommentService),
      "followTasks",
    ).mockRejectedValueOnce(new Error("the disk is full"));
    await expect(toOrganisation()).rejects.toThrow("the disk is full");

    bed.pullThrough({ page: 1, reaches: () => true });
    await bed.settle();
    const { comments, threads } = await onThisDevice();
    expect(comments).toEqual(whole.comments);
    expect(threads).toEqual(whole.threads);

    await bed.restart();
    await bed.settle();
    expect(liveOnServer()).toEqual(
      expect.arrayContaining([TASK, THREAD, COMMENT]),
    );
    expect(
      bed.rowsOnServer("comment").find(({ id }) => id === COMMENT),
    ).toMatchObject({ body: "Why now?", deletedAt: null });
  });

  const failing = new Error("the disk is full");

  const CUTS: Record<string, () => void> = {
    "the record": () => {
      vi.spyOn(
        bed.core.module.get(TaskService),
        "returnToPersonal",
      ).mockRejectedValue(failing);
    },
    "the task": () => {
      vi.spyOn(
        bed.core.module.get(SyncWithdrawalService),
        "withdrawTasks",
      ).mockRejectedValue(failing);
    },
    "the withdrawal of the task": () => {
      vi.spyOn(
        bed.core.module.get(SyncWithdrawalService),
        "withdrawComments",
      ).mockRejectedValue(failing);
    },
    "the withdrawals of the comments": () => {
      failCommentsReturn(bed.core.module, failing);
    },
    "the comments": () => {
      vi.spyOn(
        bed.core.module.get(SyncWithdrawalService),
        "withdrawDocuments",
      ).mockRejectedValue(failing);
    },
    "the withdrawals of the documents": () => {
      failDocumentsFollowing(bed.core.module, failing);
    },
    "the documents": () => {
      vi.spyOn(
        bed.core.module.get(SyncReturnedTaskService),
        "end",
      ).mockRejectedValue(failing);
    },
  };

  describe.each(Object.keys(CUTS))("cut after %s", (step) => {
    it("ends at the next start with the same task and every withdrawal kept", async () => {
      const whole = await wholeInPersonal();
      const everyRow = mineOnServer().map(({ id }) => String(id));
      bed.outOfReach.add(bed.orgId);
      CUTS[step]?.();
      await expect(toPersonal()).rejects.toThrow("the disk is full");

      await bed.restart();

      await expect(onThisDevice()).resolves.toEqual(whole);
      expect(
        (await withdrawn()).map(({ row_id }) => row_id).toSorted(),
      ).toEqual(everyRow.toSorted());
      await expect(records()).resolves.toMatchObject([{ stage: "returned" }]);
      bed.outOfReach.clear();
      await serverAnswersAgain();
      expect(liveOnServer()).toEqual([]);
      await expect(onThisDevice()).resolves.toEqual(whole);
    });

    it("ends at the next start once the server already received part of it", async () => {
      const whole = await wholeInPersonal();
      CUTS[step]?.();
      await expect(toPersonal()).rejects.toThrow("the disk is full");
      await bed.settle();

      await bed.restart();
      await serverAnswersAgain();

      await expect(onThisDevice()).resolves.toEqual(whole);
      expect(liveOnServer()).toEqual([]);
    });
  });

  it("finishes a return that failed when it is asked again", async () => {
    const whole = await wholeInPersonal();
    vi.spyOn(
      bed.core.module.get(SyncWithdrawalService),
      "withdrawDocuments",
    ).mockRejectedValueOnce(failing);
    await expect(toPersonal()).rejects.toThrow("the disk is full");

    await toPersonal();
    await bed.settle();

    await expect(onThisDevice()).resolves.toEqual(whole);
    expect(liveOnServer()).toEqual([]);
  });

  it("finishes a return that failed before the task moves to an organisation again", async () => {
    failCommentsReturn(bed.core.module, failing);
    await expect(toPersonal()).rejects.toThrow("the disk is full");

    await toOrganisation();
    await bed.settle();
    await bed.restart();
    await bed.settle();

    await expect(
      bed.core.module.get(TaskService).ownerOf(TASK),
    ).resolves.toMatchObject({ orgId: bed.orgId });
    expect(liveOnServer()).toEqual(
      expect.arrayContaining([TASK, THREAD, COMMENT]),
    );
    expect((await onThisDevice()).comments).toMatchObject([
      { id: COMMENT, body: "Why now?", deleted_at: null },
    ]);
  });

  it("refuses a task whose folder is missing while it shares documents, and writes nothing", async () => {
    loseFolder();
    const before = await onThisDevice();

    await expect(toPersonal()).rejects.toMatchObject({
      code: "TASK.FOLDER_MISSING",
    });

    await expect(onThisDevice()).resolves.toEqual(before);
    await expect(records()).resolves.toEqual([]);
    await expect(withdrawn()).resolves.toEqual([]);
  });

  it("refuses it too when the disk cannot tell whether the folder is there", async () => {
    bed.core.disk.failReads(true);

    await expect(toPersonal()).rejects.toMatchObject({
      code: "TASK.FOLDER_MISSING",
    });

    bed.core.disk.failReads(false);
    await expect(records()).resolves.toEqual([]);
  });

  it.each([
    ...Object.keys(CUTS).map((step) => ({ step, link: "offline" })),
    ...Object.keys(CUTS)
      .filter((step) => !step.endsWith("the documents"))
      .map((step) => ({ step, link: "online" })),
  ])(
    "leaves the task in the organisation when its folder went missing after a cut after $step, $link",
    async ({ step, link }) => {
      const before = await onThisDevice();
      if (link === "offline") bed.outOfReach.add(bed.orgId);
      CUTS[step]?.();
      await expect(toPersonal()).rejects.toThrow("the disk is full");
      await bed.settle();
      loseFolder();

      await bed.restart();
      bed.outOfReach.clear();
      await serverAnswersAgain();

      await expect(
        bed.core.module.get(TaskService).ownerOf(TASK),
      ).resolves.toMatchObject({ orgId: bed.orgId });
      const live = bed
        .documentsOnServer()
        .filter(({ deleted }) => !deleted)
        .map(({ name }) => name);
      expect(live).toContain("plan.md");
      expect(liveOnServer()).toEqual(
        expect.arrayContaining([TASK, THREAD, COMMENT]),
      );
      const after = await onThisDevice();
      expect(after.threads).toEqual(before.threads);
      expect(after.comments.find(({ id }) => id === COMMENT)).toEqual(
        before.comments.find(({ id }) => id === COMMENT),
      );
      await expect(records()).resolves.toEqual([]);
    },
  );

  it.each([
    "the record",
    "the task",
    "the withdrawal of the task",
    "the withdrawals of the comments",
  ])(
    "keeps other members' threads and my replies in them when it leaves the task there after a cut after %s",
    async (step) => {
      const before = await onThisDevice();
      CUTS[step]?.();
      await expect(toPersonal()).rejects.toThrow("the disk is full");
      await bed.settle();
      loseFolder();

      await bed.restart();
      await serverAnswersAgain();

      const { comments, memberThreads, memberComments } = await onThisDevice();
      expect({ comments, memberThreads, memberComments }).toEqual({
        comments: before.comments,
        memberThreads: before.memberThreads,
        memberComments: before.memberComments,
      });
      expect(liveOnServer()).toContain(MY_REPLY);
    },
  );

  it("keeps here, and off the server, a comment and a document written during the move", async () => {
    writeFile("notes.md", "# Notes");

    await Promise.all([
      bed.core.shareable.scan(TASK),
      writeCommentThread(bed.core.commands, {
        threadId: NEW_THREAD,
        taskId: TASK,
        path: PLAN,
        commentIds: [NEW_COMMENT],
      }),
      toPersonal(),
      replyInThread(bed.core.commands, {
        threadId: THREAD,
        commentId: LATE_COMMENT,
      }),
    ]);
    await bed.settle();

    const { orgId } = await personal();
    const here = await onThisDevice();
    expect(here.comments.map(({ id }) => id)).toEqual([
      COMMENT,
      LATE_COMMENT,
      NEW_COMMENT,
    ]);
    expect(new Set(here.comments.map(({ org_id }) => org_id))).toEqual(
      new Set([orgId]),
    );
    expect(new Set(here.documents.map((document) => document.orgId))).toEqual(
      new Set([orgId]),
    );
    expect(
      bed.core.disk.files.get(
        `${bed.core.taskFolderOf("fix-the-login")}/notes.md`,
      ),
    ).toBe("# Notes");
    expect(liveOnServer()).toEqual([]);
  });

  it("withdraws a document an inventory rewrote under Personal just before the withdrawals were kept", async () => {
    const withdrawals = bed.core.module.get(SyncWithdrawalService);
    const withdrawComments = withdrawals.withdrawComments.bind(withdrawals);
    vi.spyOn(withdrawals, "withdrawComments").mockImplementationOnce(
      async (...args) => {
        writeFile("plan.md", "# Another plan, longer");
        const { orgId, owner } = await personal();
        await bed.core.shareable.inventory({ orgId, owner, since: null });
        await withdrawComments(...args);
      },
    );

    await toPersonal();
    await bed.settle();

    expect(liveOnServer()).toEqual([]);
    expect((await onThisDevice()).plan).toBe("# Another plan, longer");
  });

  it("returns the task to Personal with its comments on a copy of the database that pulls its deletion", async () => {
    const whole = await wholeInPersonal();
    await bed.backUp();
    await toPersonal();
    await bed.settle();

    await bed.restoreBackup();
    await bed.settle();

    await expect(onThisDevice()).resolves.toEqual(whole);
    await expect(withdrawn()).resolves.toEqual([]);
    await expect(records()).resolves.toMatchObject([{ stage: "returned" }]);
  });

  it.each(["here", "missing"])(
    "ends that return at the next start without withdrawing anything, its folder %s",
    async (folder) => {
      const whole = await wholeInPersonal();
      await bed.backUp();
      await toPersonal();
      await bed.settle();
      await bed.restoreBackup();
      failCommentsReturn(bed.core.module, failing);
      await bed.settle();
      await expect(records()).resolves.toMatchObject([{ stage: "following" }]);
      if (folder === "missing") loseFolder();

      await bed.restart();
      const kept = await withdrawn();
      await serverAnswersAgain();

      expect(kept).toEqual([]);
      const { task, comments, threads } = await onThisDevice();
      expect({ task, comments, threads }).toEqual({
        task: whole.task,
        comments: whole.comments,
        threads: whole.threads,
      });
      expect(liveOnServer()).toEqual([]);
    },
  );

  it("waits for the disk to answer before it ends a return left halfway", async () => {
    const whole = await wholeInPersonal();
    vi.spyOn(
      bed.core.module.get(SyncWithdrawalService),
      "withdrawDocuments",
    ).mockRejectedValueOnce(failing);
    await expect(toPersonal()).rejects.toThrow("the disk is full");
    bed.core.disk.failReads(true);

    await expect(toPersonal()).rejects.toMatchObject({
      code: "TASK.FOLDER_MISSING",
    });
    await expect(records()).resolves.toMatchObject([{ stage: "returning" }]);
    bed.core.disk.failReads(false);
    await toPersonal();
    await bed.settle();

    await expect(onThisDevice()).resolves.toEqual(whole);
    expect(liveOnServer()).toEqual([]);
  });

  it("still withdraws the comments when leaving the task there failed first, and its folder came back", async () => {
    const whole = await wholeInPersonal();
    const files = new Map(bed.core.disk.files);
    vi.spyOn(
      bed.core.module.get(SyncWithdrawalService),
      "withdrawTasks",
    ).mockRejectedValueOnce(failing);
    await expect(toPersonal()).rejects.toThrow("the disk is full");
    loseFolder();
    vi.spyOn(
      bed.core.module.get(TaskService),
      "moveToOrganisation",
    ).mockRejectedValueOnce(failing);
    await expect(toPersonal()).rejects.toThrow("the disk is full");
    for (const [path, file] of files) bed.core.disk.files.set(path, file);

    await toPersonal();
    await bed.settle();

    expect(liveOnServer()).toEqual([]);
    expect((await onThisDevice()).comments).toEqual(whole.comments);
  });

  it("does not end again at the start a return the user already followed with a move to the organisation", async () => {
    vi.spyOn(
      bed.core.module.get(SyncWithdrawalService),
      "withdrawTasks",
    ).mockRejectedValueOnce(failing);
    await expect(toPersonal()).rejects.toThrow("the disk is full");
    const returned = bed.core.module.get(SyncReturnedTaskService);
    const underWay = returned.underWay.bind(returned);
    vi.spyOn(returned, "underWay").mockImplementationOnce(async () => {
      const read = await underWay();
      await toOrganisation();
      return read;
    });

    await bed.core.module.get(SyncReturnService).resume();
    await bed.settle();

    await expect(
      bed.core.module.get(TaskService).ownerOf(TASK),
    ).resolves.toMatchObject({ orgId: bed.orgId });
    expect(liveOnServer()).toEqual(
      expect.arrayContaining([TASK, THREAD, COMMENT]),
    );
  });

  it("keeps the deletion of the conversation copies an earlier return asked for when the next one is undone", async () => {
    await toPersonal();
    await toOrganisation();
    CUTS["the task"]?.();
    await expect(toPersonal()).rejects.toThrow("the disk is full");
    loseFolder();

    await bed.restart();

    await expect(
      bed.core.module.get(TaskService).ownerOf(TASK),
    ).resolves.toMatchObject({ orgId: bed.orgId });
    await expect(records()).resolves.toMatchObject([
      { stage: "returned", conversations: "pending" },
    ]);
  });

  it("leaves no withdrawal behind when the organisation is left during the return", async () => {
    const whole = await wholeInPersonal();
    const withdrawals = bed.core.module.get(SyncWithdrawalService);
    const withdrawTasks = withdrawals.withdrawTasks.bind(withdrawals);
    const reached = Promise.withResolvers<void>();
    const held = Promise.withResolvers<void>();
    vi.spyOn(withdrawals, "withdrawTasks").mockImplementationOnce(
      async (...args) => {
        reached.resolve();
        await held.promise;
        await withdrawTasks(...args);
      },
    );
    const returning = toPersonal();
    await reached.promise;

    const leaving = bed.core.commands.execute(
      new DisconnectCommand({ orgId: bed.orgId, leavesBehind: false }),
    );
    await vi.waitFor(async () => {
      const identities = await bed.core.module
        .get(PreferenceService)
        .get("organisationIdentities");
      expect(identities).not.toHaveProperty(bed.orgId);
    });
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
    held.resolve();
    await Promise.all([returning, leaving]);

    await expect(records()).resolves.toEqual([]);
    await expect(withdrawn()).resolves.toEqual([]);
    await expect(onThisDevice()).resolves.toEqual(whole);
  });

  it("puts every row back live on the server after a move to Personal and back, both offline", async () => {
    const live = liveOnServer().filter((id) => id !== MY_REPLY);
    const before = await onThisDevice();
    bed.outOfReach.add(bed.orgId);
    await toPersonal();
    bed.tick();
    await toOrganisation();
    await bed.settle();
    expect(await withdrawn()).not.toEqual([]);

    bed.outOfReach.clear();
    await bed.settle();

    expect(new Set(liveOnServer())).toEqual(new Set(live));
    const after = await onThisDevice();
    expect(after.threads).toEqual(before.threads);
    expect(after.comments).toEqual(
      before.comments.filter(({ id }) => id !== MY_REPLY),
    );
    expect(
      bed.rowsOnServer("comment").find(({ id }) => id === COMMENT),
    ).toMatchObject({ body: "Why now?" });
    expect(bed.titlesOn(bed.orgId)).toEqual(["Fix the login"]);
  });

  it("leaves the task in the organisation when its old deletion arrives while its new move there waits to go up", async () => {
    bed.outOfReach.add(bed.orgId);
    await toPersonal();
    await toOrganisation();
    const before = await onThisDevice();

    await bed.core.module
      .get(SyncReturnService)
      .followWithdrawal(TASK, bed.orgId);

    await expect(onThisDevice()).resolves.toEqual(before);
    expect(before.task).toMatchObject({ orgId: bed.orgId });
  });

  it("goes to Personal, back, and to Personal again offline, and leaves nothing on the server", async () => {
    const whole = await wholeInPersonal();
    bed.outOfReach.add(bed.orgId);
    await toPersonal();
    await toOrganisation();
    await toPersonal();

    bed.outOfReach.clear();
    await bed.settle();

    expect(liveOnServer()).toEqual([]);
    await expect(onThisDevice()).resolves.toEqual(whole);
  });

  it("does the same as one when two moves to Personal are asked at once", async () => {
    const whole = await wholeInPersonal();

    await Promise.all([toPersonal(), toPersonal()]);
    await bed.settle();

    await expect(onThisDevice()).resolves.toEqual(whole);
    expect(liveOnServer()).toEqual([]);
  });

  it("ends the move to Personal before a move to the organisation asked meanwhile", async () => {
    await Promise.all([toPersonal(), toOrganisation()]);
    await bed.settle();

    const { task, comments } = await onThisDevice();
    expect(task).toMatchObject({ orgId: bed.orgId });
    expect(comments).toMatchObject([{ id: COMMENT, body: "Why now?" }]);
    expect(liveOnServer()).toEqual(
      expect.arrayContaining([TASK, THREAD, COMMENT]),
    );
  });

  it("keeps nothing of another member's thread a pull was writing as the task left", async () => {
    const whole = await wholeInPersonal();
    const returned = bed.core.module.get(SyncReturnedTaskService);
    const idsOf = returned.idsOf.bind(returned);
    const reading = Promise.withResolvers<void>();
    const held = Promise.withResolvers<void>();
    vi.spyOn(returned, "idsOf").mockImplementationOnce(async (orgId) => {
      const ids = await idsOf(orgId);
      reading.resolve();
      await held.promise;
      return ids;
    });
    colleagueWrites([threadSave(LATE_THREAD)]);
    const pulling = bed.settle();
    await reading.promise;

    const leaving = toPersonal();
    await vi.waitFor(async () => {
      await expect(withdrawn()).resolves.not.toEqual([]);
    });
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
    held.resolve();
    await Promise.all([pulling, leaving]);
    await bed.settle();

    await expect(onThisDevice()).resolves.toEqual(whole);
  });

  it("takes back what a push already on its way puts on the server after the move", async () => {
    await bed.rename(1, "Fix the login again");
    await replyInThread(bed.core.commands, {
      threadId: THREAD,
      commentId: LATE_COMMENT,
    });
    const whole = await wholeInPersonal();
    bed.pushThrough(async (batch, deliver) => {
      bed.pushThrough(null);
      await toPersonal();
      return deliver(batch);
    });
    bed.tick();
    await bed.rename(1, "Fix the login for good");

    await bed.settle();

    expect(liveOnServer()).toEqual([]);
    await expect(onThisDevice()).resolves.toMatchObject({
      task: whole.task,
      comments: whole.comments,
      title: "Fix the login for good",
    });
  });

  it("skips what another member writes on the task afterwards", async () => {
    await toPersonal();
    await bed.settle();
    const before = await onThisDevice();

    colleagueWrites([
      threadSave(LATE_THREAD),
      commentSave(LATE_COMMENT, THREAD),
    ]);
    await bed.settle();

    await expect(onThisDevice()).resolves.toEqual(before);
  });

  it("drops the resolution of another member's thread that waited, and sends nothing more of the task", async () => {
    bed.outOfReach.add(bed.orgId);
    await resolveThread(bed.core.commands, THEIR_THREAD);
    await toPersonal();
    bed.outOfReach.clear();
    await bed.settle();
    const pushed = bed.pushes.length;

    await bed.rename(1, "Private");
    await replyInThread(bed.core.commands, {
      threadId: THREAD,
      commentId: LATE_COMMENT,
    });
    await bed.settle();

    expect(bed.resolvedOnServer()).toEqual([]);
    expect(bed.pushes).toHaveLength(pushed);
  });

  it("goes to another organisation once taken back, and leaves the first one", async () => {
    await toPersonal();
    await bed.connectToContoso();

    await toOrganisation(CONTOSO_ID);
    await bed.settle();

    expect(liveOnServer()).toEqual([]);
    expect(bed.titlesOn(CONTOSO_ID)).toEqual(["Fix the login"]);
  });

  it("forgets the return with the organisation left, and keeps the task whole", async () => {
    const whole = await wholeInPersonal();
    bed.outOfReach.add(bed.orgId);
    await toPersonal();

    await bed.core.commands.execute(
      new DisconnectCommand({ orgId: bed.orgId, leavesBehind: false }),
    );

    await expect(records()).resolves.toEqual([]);
    await expect(withdrawn()).resolves.toEqual([]);
    await expect(onThisDevice()).resolves.toEqual(whole);
  });

  it("changes nothing for a Personal task", async () => {
    await bed.core.createTask({ index: 2, title: "Mine", orgId: null });

    await toPersonal(documentTaskId(2));

    await expect(records()).resolves.toEqual([]);
  });

  it.each(["flow", "tool"] as const)(
    "refuses an archived task, a %s conversation and a task that is not mine",
    async (kind) => {
      const tasks = bed.core.module.get(TaskService);
      await bed.createTask(2, "A conversation");
      await recordConversation(bed.core.module, {
        taskId: documentTaskId(2),
        kind,
      });
      await tasks.archive(TASK, { documents: null });

      for (const taskId of [TASK, documentTaskId(2), documentTaskId(9)]) {
        await expect(toPersonal(taskId)).rejects.toMatchObject({
          code: "GENERIC.ARGUMENT_INVALID",
        });
      }

      await expect(records()).resolves.toEqual([]);
    },
  );

  it("refuses a task whose organisation is signed out", async () => {
    await bed.endSession();

    await expect(toPersonal()).rejects.toMatchObject({
      code: "TASK.ORGANISATION_NOT_CONNECTED",
    });

    await expect(records()).resolves.toEqual([]);
  });
});
