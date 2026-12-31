import { CommentService } from "@repo/core/modules/comment/comment.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import { ShareableDocumentService } from "@repo/core/modules/shareable-document/shareable-document.service";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import {
  UNSENT_WRITE_REPOSITORY,
  type UnsentWriteRepositoryPort,
} from "@repo/core/modules/sync/database/unsent-write/unsent-write.repository.port";
import type { SyncOrganisationAggregate } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.aggregate";
import {
  RESEND_AGAIN,
  RESTORE_TOLD_FOR_MS,
} from "@repo/core/modules/sync/domain/sync-pace/sync-pace.catalog";
import { SyncPokeService } from "@repo/core/modules/sync/services/sync-poke/sync-poke.service";
import { SyncProgressService } from "@repo/core/modules/sync/services/sync-progress/sync-progress.service";
import { SyncSessionService } from "@repo/core/modules/sync/services/sync-session/sync-session.service";
import { SyncStatusService } from "@repo/core/modules/sync/services/sync-status/sync-status.service";
import { SyncUnsentListService } from "@repo/core/modules/sync/services/sync-unsent-list/sync-unsent-list.service";
import { SyncWithdrawalOutboxService } from "@repo/core/modules/sync/services/sync-withdrawal-outbox/sync-withdrawal-outbox.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  giveSyncedAutomationATool,
  startOfSyncedAutomation,
  writeSyncedAutomation,
} from "@repo/core/test-utils/automation-copy-testing";
import { TOOL_START } from "@repo/core/test-utils/automation-testing";
import {
  deleteComment,
  replyInThread,
  resolveThread,
  writeCommentThread,
} from "@repo/core/test-utils/comment-testing";
import { documentTaskId } from "@repo/core/test-utils/document-testing";
import {
  fakeNotifications,
  notifierOf,
} from "@repo/core/test-utils/notification-testing";
import { NOTHING_REACHES } from "@repo/core/test-utils/sync-delivery-carriers";
import {
  bootSyncDelivery,
  type SyncDeliveryBed,
} from "@repo/core/test-utils/sync-delivery-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const THREAD = "0190a3c2-7b1e-7c00-8000-000000010001";
const COMMENT = "0190a3c2-7b1e-7c00-8000-000000020001";
const REPLY = "0190a3c2-7b1e-7c00-8000-000000020002";
const THEIR_TASK = "0190a3c2-7b1e-7c00-8000-000000030001";
const FIRST_WAIT_MS = RESEND_AGAIN.firstMs + 1;
const SENT_AGAIN =
  "the server went back in time, so this device sends its work again";

function theirTask(updatedAt: string, id = THEIR_TASK) {
  return {
    name: "task.save" as const,
    args: {
      id,
      visibility: "organization",
      createdAt: updatedAt,
      updatedAt,
      deletedAt: null,
      title: "Ship the sync",
      state: "on",
      repoName: "platform",
      repoRemote: null,
      branch: null,
      archivedAt: null,
    },
  };
}

async function resolvedOnDevice({ core }: SyncDeliveryBed): Promise<boolean> {
  const threads = await core.module.get(CommentService).threadsOf(THEIR_TASK);
  return threads.some(({ resolvedAt }) => resolvedAt !== null);
}

describe("SyncEngineService facing a server that went back in time", () => {
  let bed: SyncDeliveryBed;

  async function open(
    keepsDisk: boolean,
    outside: Pick<
      Parameters<typeof bootSyncDelivery>[0],
      "features" | "imports"
    > = {},
  ): Promise<void> {
    bed = await bootSyncDelivery({ restarts: true, keepsDisk, ...outside });
    await bed.connect();
    await bed.createTask(1, "Fix the login");
    bed.tick();
    await bed.settle();
  }

  beforeEach(async () => {
    await open(false);
  });

  afterEach(async () => {
    await bed.close();
  });

  function now(): string {
    return bed.core.clock.now().toISOString();
  }

  async function organisation(): Promise<SyncOrganisationAggregate> {
    const found = await bed.core.module
      .get<symbol, SyncOrganisationRepositoryPort>(SYNC_ORGANISATION_REPOSITORY)
      .findAttachedTo(bed.orgId);
    if (found === null) throw new Error("nothing is attached");
    return found;
  }

  async function setAside(): Promise<string[]> {
    const { writer } = await organisation();
    const kept = await bed.core.module
      .get<symbol, UnsentWriteRepositoryPort>(UNSENT_WRITE_REPOSITORY)
      .findOf(writer);
    return kept.map(({ name, rowId, reason }) => `${name} ${rowId} ${reason}`);
  }

  function resends(): number {
    return bed.core.logger
      .messages("warn")
      .filter((message) => message === SENT_AGAIN).length;
  }

  async function commented(taskId = documentTaskId(1)): Promise<void> {
    await writeCommentThread(bed.core.commands, {
      threadId: THREAD,
      taskId,
      path: "plan.md",
      commentIds: [COMMENT],
    });
    await bed.settle();
    bed.tick();
  }

  async function renamed(title: string): Promise<void> {
    bed.tick();
    await bed.rename(1, title);
    await bed.settle();
    bed.tick();
  }

  function titles(): string[] {
    return bed.onServer().map(({ text }) => text);
  }

  async function reopened(): Promise<void> {
    bed.pushes.splice(0);
    await bed.restart();
    await bed.settle();
  }

  function commentEditedElsewhere(): void {
    const row = bed.rowsOnServer("comment").find(({ id }) => id === COMMENT);
    const { owner: _owner, ...args } = row ?? {};
    bed.writeOnAnotherDevice([
      {
        name: "comment.save",
        args: { ...args, body: "Edited elsewhere", updatedAt: now() },
      },
    ]);
  }

  function bodies(): unknown[] {
    return bed.rowsOnServer("comment").map(({ body }) => body);
  }

  async function restoredWithAComment(): Promise<void> {
    await commented();
    const restore = bed.backUpServer();
    await renamed("Fix the login for good");
    restore();
    bed.tick();
  }

  it("keeps the last title of the device, and brings it back to the server", async () => {
    const restore = bed.backUpServer();
    await renamed("Fix the login for good");
    restore();

    await reopened();

    expect((await bed.onDevice()).map(({ text }) => text)).toEqual([
      "Fix the login for good",
    ]);
    expect(titles()).toEqual(["Fix the login for good"]);
    expect(resends()).toBe(1);
  });

  it("sends nothing again after a plain restart of the server", async () => {
    bed.restartServer();
    bed.writeAsAColleague([theirTask(now())]);

    await reopened();

    expect(bed.pushes).toEqual([]);
    expect(resends()).toBe(0);
    expect((await organisation()).cursor).toBe(2);
  });

  it("notices a server that has since gone past what the device had seen", async () => {
    const restore = bed.backUpServer();
    await renamed("Fix the login for good");
    restore();
    const theirs = Array.from({ length: 5 }, (_id, index) =>
      theirTask(now(), `0190a3c2-7b1e-7c00-8000-00000003001${String(index)}`),
    );
    bed.writeAsAColleague(theirs);

    await reopened();

    expect(titles()).toContain("Fix the login for good");
  });

  it("notices it with nothing of its own to send, even though others wrote past it", async () => {
    const restore = bed.backUpServer();
    bed.writeAsAColleague([theirTask(now())]);
    await bed.settle();
    restore();
    const late = "0190a3c2-7b1e-7c00-8000-000000030002";
    bed.writeAsAColleague([theirTask(now(), late), theirTask(now(), late)]);

    await reopened();

    expect(resends()).toBe(1);
    expect((await organisation()).cursor).toBe(3);
  });

  it("notices an older server too, from the changes it no longer knows", async () => {
    bed.runsAnOlderServer();
    const restore = bed.backUpServer();
    await bed.createTask(2, "Ship the export");
    await bed.settle();
    restore();

    await bed.restart();
    await renamed("Fix the login for good");

    expect(bed.onServer()).toEqual(await bed.onDevice());
    expect(titles()).toEqual(["Fix the login for good", "Ship the export"]);
  });

  it("notices an older server from the number it reached, with nothing to send", async () => {
    bed.runsAnOlderServer();
    const restore = bed.backUpServer();
    await renamed("Fix the login for good");
    restore();

    await reopened();

    expect(titles()).toEqual(["Fix the login for good"]);
  });

  it("says it uploads again while it does, and says synced only once it read the server from the start", async () => {
    const restore = bed.backUpServer();
    await renamed("Fix the login for good");
    restore();
    bed.pushThrough(NOTHING_REACHES);
    await reopened();
    const progress = bed.core.module.get(SyncProgressService);

    await expect(progress.progress(bed.orgId)).resolves.toMatchObject({
      upload: { again: true, tasks: { sent: 0, total: 1 } },
    });

    bed.pushThrough(null);
    await bed.server.check(bed.orgId);
    await bed.settle();

    await expect(progress.progress(bed.orgId)).resolves.toMatchObject({
      upload: null,
      pending: false,
      behind: false,
    });
  });

  async function shownNow() {
    const statuses = bed.core.module.get(SyncStatusService);
    await statuses.refresh();
    const { status, unsent, restored } = await statuses.current();
    const listed = await bed.core.module
      .get(SyncUnsentListService)
      .list(bed.orgId);
    return { status, unsent, restored, listed: listed.length };
  }

  it("counts nothing as not sent while it sends everything again", async () => {
    const restore = bed.backUpServer();
    await bed.createTask(2, "Ship the export");
    await commented();
    restore();
    const during: Awaited<ReturnType<typeof shownNow>>[] = [];
    bed.pushThrough(async (batch, deliver) => {
      during.push(await shownNow());
      return deliver(batch);
    });

    await reopened();

    expect(during.length).toBeGreaterThan(0);
    for (const each of during) {
      expect(each).toMatchObject({
        status: { state: "uploading", again: true },
        unsent: { count: 0, waiting: 0, trouble: false },
        restored: null,
        listed: 0,
      });
    }
    bed.pushThrough(null);
    await bed.server.check(bed.orgId);
    await bed.settle();
    await expect(shownNow()).resolves.toMatchObject({
      status: { state: "synced" },
      unsent: { count: 0, waiting: 0 },
      restored: { orgId: bed.orgId },
    });
  });

  it("counts what is left in one number, and lists none of it, when the server goes out of reach meanwhile", async () => {
    const restore = bed.backUpServer();
    await bed.createTask(2, "Ship the export");
    await commented();
    restore();
    bed.pushThrough(NOTHING_REACHES);

    await reopened();
    const session = bed.core.module.get(SyncSessionService);
    const reached = await session.status(bed.orgId);
    vi.spyOn(session, "status").mockResolvedValue({
      ...reached,
      link: "unreachable",
    });

    const { status, unsent, restored, listed } = await shownNow();
    expect(status).toMatchObject({ state: "offline" });
    expect(unsent.count).toBe(0);
    expect(unsent.waiting).toBeGreaterThan(1);
    expect({ restored, listed }).toEqual({ restored: null, listed: 0 });
  });

  it("goes on with what it was sending again once the app is opened again", async () => {
    const restore = bed.backUpServer();
    await commented();
    restore();
    let pages = 0;
    bed.pushThrough((batch, deliver) => {
      pages += 1;
      return pages === 1
        ? Promise.resolve(deliver(batch))
        : NOTHING_REACHES(batch, deliver);
    });
    await reopened();
    expect((await organisation()).resend).toMatchObject({ phase: "sending" });

    bed.pushThrough(null);
    await reopened();

    expect(bed.commentsOnServer()).toEqual([COMMENT]);
    expect((await organisation()).resend).toBeNull();
    expect(resends()).toBe(0);
  });

  it("starts over when the server is restored again meanwhile, then rests", async () => {
    const restore = bed.backUpServer();
    await renamed("Fix the login for good");
    await commented();
    restore();
    bed.duringNextPush(() => {
      restore();
      return Promise.resolve();
    });

    await reopened();
    expect(titles()).toEqual(["Fix the login"]);
    bed.tick(FIRST_WAIT_MS);
    await bed.settle();
    const sent = bed.pushes.length;
    await bed.settle();

    expect(titles()).toEqual(["Fix the login for good"]);
    expect(bed.commentsOnServer()).toEqual([COMMENT]);
    expect(bed.pushes).toHaveLength(sent);
    expect(resends()).toBe(2);
  });

  it("waits longer and longer before it answers a server that contradicts itself without end", async () => {
    const restore = bed.backUpServer();
    await renamed("Fix the login for good");
    const contradict = async (): Promise<void> => {
      restore();
      bed.core.module.get(SyncPokeService).announced(bed.orgId, 1_000);
      await bed.settle();
    };
    await contradict();
    expect(resends()).toBe(1);

    for (let round = 0; round < 20; round += 1) await contradict();
    expect(resends()).toBe(1);
    await expect(
      bed.core.module.get(SyncProgressService).progress(bed.orgId),
    ).resolves.toMatchObject({ pending: true });

    bed.tick(FIRST_WAIT_MS);
    await contradict();
    expect(resends()).toBe(2);
    bed.tick(FIRST_WAIT_MS);
    await contradict();
    expect(resends()).toBe(2);
    bed.tick(FIRST_WAIT_MS);
    await contradict();
    expect(resends()).toBe(3);
  });

  it("keeps the resend it owes through a quit", async () => {
    const restore = bed.backUpServer();
    await renamed("Fix the login for good");
    restore();
    await reopened();
    restore();
    await reopened();
    expect(titles()).toEqual(["Fix the login"]);

    bed.tick(FIRST_WAIT_MS);
    await reopened();

    expect(titles()).toEqual(["Fix the login for good"]);
  });

  it("sends nothing again when a backup is restored at once", async () => {
    const restore = bed.backUpServer();
    restore();
    bed.restartServer();

    await reopened();

    expect(bed.pushes).toEqual([]);
    expect(resends()).toBe(0);
  });

  it("sends nothing again when the server restarted between the backup and its restore", async () => {
    const restore = bed.backUpServer();
    bed.restartServer();
    await reopened();
    restore();

    await reopened();

    expect(bed.pushes).toEqual([]);
    expect(resends()).toBe(0);
  });

  it("sends an automation again, once the server said it takes them", async () => {
    await bed.close();
    await open(false, { features: ["automations"] });
    const restore = bed.backUpServer();
    const { writer } = await organisation();
    await writeSyncedAutomation({ bed: bed.core, index: 7, writer });
    await bed.server.check(bed.orgId);
    await bed.settle();
    expect(bed.rowsOnServer("automation_copy")).toHaveLength(1);
    restore();
    expect(bed.rowsOnServer("automation_copy")).toEqual([]);

    await reopened();
    await bed.server.check(bed.orgId);
    await bed.settle();

    expect(bed.rowsOnServer("automation_copy")).toHaveLength(1);
  });

  it("sends what starts an automation again, over the schedule a restored server had kept", async () => {
    const features = ["automations", "automation-triggers"];
    await bed.close();
    await open(false, { features });
    const { writer } = await organisation();
    const automation = { bed: bed.core, index: 7, writer };
    await writeSyncedAutomation(automation);
    await bed.server.check(bed.orgId);
    await bed.settle();
    const restore = bed.backUpServer();
    bed.tick(1000);
    await giveSyncedAutomationATool(automation);
    await bed.settle();
    expect(bed.rowsOnServer("automation_copy")).toMatchObject([
      { trigger: TOOL_START },
    ]);
    restore();
    expect(bed.rowsOnServer("automation_copy")).toMatchObject([
      { trigger: null },
    ]);

    await reopened();
    await bed.server.check(bed.orgId);
    await bed.settle();

    expect(bed.rowsOnServer("automation_copy")).toMatchObject([
      { trigger: TOOL_START },
    ]);
    await expect(
      startOfSyncedAutomation({ bed: bed.core, index: 7 }),
    ).resolves.toEqual(TOOL_START);
  });

  it("tells for a week that the server was restored", async () => {
    const restore = bed.backUpServer();
    await renamed("Fix the login for good");
    restore();
    await reopened();
    const restored = async () =>
      (await bed.core.module.get(SyncProgressService).progress(bed.orgId))
        .restored;

    await expect(restored()).resolves.toMatchObject({ orgId: bed.orgId });
    bed.tick(RESTORE_TOLD_FOR_MS + 1);
    await expect(restored()).resolves.toBeNull();
  });

  it("brings back a deletion", async () => {
    await commented();
    const restore = bed.backUpServer();
    await deleteComment(bed.core.commands, {
      threadId: THREAD,
      commentId: COMMENT,
    });
    await bed.settle();
    restore();
    expect(bed.rowsOnServer("comment")).toMatchObject([{ deletedAt: null }]);

    await reopened();

    expect(bed.rowsOnServer("comment")).toMatchObject([
      { id: COMMENT, deletedAt: expect.any(String) },
    ]);
  });

  it("brings its work back once the member signed in again", async () => {
    const restore = bed.backUpServer();
    await renamed("Fix the login for good");
    await bed.endSession();
    restore();

    await bed.connect();
    await bed.settle();

    expect(titles()).toEqual(["Fix the login for good"]);
    expect(resends()).toBe(1);
  });

  it("goes on sending its work again after a sign-out in the middle", async () => {
    const restore = bed.backUpServer();
    await renamed("Fix the login for good");
    restore();
    bed.pushThrough(NOTHING_REACHES);
    await reopened();
    await bed.endSession();
    bed.pushThrough(null);

    await bed.connect();
    await bed.settle();

    expect(titles()).toEqual(["Fix the login for good"]);
  });

  describe("when the server holds newer rows of the member", () => {
    it("leaves alone what another device of the member wrote since", async () => {
      await restoredWithAComment();
      commentEditedElsewhere();

      await reopened();

      expect(bodies()).toEqual(["Edited elsewhere"]);
      expect(titles()).toEqual(["Fix the login for good"]);
    });

    it("leaves alone what that device writes while this one sends", async () => {
      await restoredWithAComment();
      bed.duringNextPush(() => {
        commentEditedElsewhere();
        return Promise.resolve();
      });

      await reopened();

      expect(bodies()).toEqual(["Edited elsewhere"]);
    });

    it("leaves a thread resolved by a colleague since the restore", async () => {
      await restoredWithAComment();
      bed.resolveAsAColleague(THREAD);

      await reopened();

      expect(bed.resolvedOnServer()).toEqual([THREAD]);
    });

    it("does not count the rows the server still holds", async () => {
      await bed.createTask(2, "Ship the export");
      await bed.settle();
      const restore = bed.backUpServer();
      await commented();
      restore();
      bed.pushThrough(NOTHING_REACHES);

      await reopened();

      await expect(
        bed.core.module.get(SyncProgressService).progress(bed.orgId),
      ).resolves.toMatchObject({
        upload: { again: true, tasks: { sent: 0, total: 0 } },
      });
    });
  });

  it("sends nothing while it cannot read what the server holds", async () => {
    const restore = bed.backUpServer();
    await renamed("Fix the login for good");
    restore();
    let reads = 0;
    bed.pullThrough({
      page: 500,
      reaches: () => {
        reads += 1;
        return reads === 1;
      },
    });

    await reopened();
    expect(bed.pushes).toEqual([]);

    bed.pullThrough(null);
    await bed.settle();
    expect(titles()).toEqual(["Fix the login for good"]);
  });

  it("sends every document again with its content, so a content the backup missed is back", async () => {
    await bed.close();
    await open(true);
    const documents = bed.core.module.get(ShareableDocumentService);
    bed.core.disk.writeFile({
      path: `${bed.core.taskFolderOf("fix-the-login")}/notes.md`,
      content: "The plan",
    });
    await documents.scan(documentTaskId(1));
    await bed.settle();
    const held = bed.contentHashOnServer("notes.md");
    expect(held).not.toBeNull();
    const restore = bed.backUpServer();
    await renamed("Fix the login for good");
    restore();
    bed.pushes.splice(0);
    const put = vi.spyOn(ServerService.prototype, "putDocument");

    await bed.restart();
    await bed.settle();

    expect(put.mock.calls.map(([{ upload }]) => upload.hash)).toContain(held);
    expect(
      bed.pushes.flatMap(({ mutations }) => mutations.map(({ name }) => name)),
    ).toContain("document.save");
    put.mockRestore();
  });

  describe("with a comment on a colleague's task the server lost", () => {
    beforeEach(async () => {
      const restore = bed.backUpServer();
      bed.writeAsAColleague([theirTask(now())]);
      await bed.settle();
      await commented(THEIR_TASK);
      restore();
    });

    it("keeps the comment until the task is back, then sends it", async () => {
      await reopened();
      expect(bed.threadsOnServer()).toEqual([]);
      await expect(setAside()).resolves.toEqual([
        `commentThread.save ${THREAD} parent-missing`,
        `comment.save ${COMMENT} parent-missing`,
      ]);
      bed.writeAsAColleague([theirTask(now())]);
      await reopened();
      await bed.settle();

      expect(bed.threadsOnServer()).toEqual([THREAD]);
      expect(bed.commentsOnServer()).toEqual([COMMENT]);
      await expect(setAside()).resolves.toEqual([]);
    });

    it("keeps a reply written while it waits", async () => {
      await reopened();
      await replyInThread(bed.core.commands, {
        threadId: THREAD,
        commentId: REPLY,
      });
      await bed.settle();

      bed.writeAsAColleague([theirTask(now())]);
      await bed.settle();
      await bed.settle();

      expect(bed.commentsOnServer()).toEqual([COMMENT, REPLY]);
    });
  });

  describe("with a thread of a colleague", () => {
    const THEIR_THREAD = "0190a3c2-7b1e-7c00-8000-000000010002";

    function theirThread(resolvedAt: string | null = null) {
      return {
        name: "commentThread.save" as const,
        args: {
          id: THEIR_THREAD,
          visibility: "organization",
          createdAt: now(),
          updatedAt: now(),
          deletedAt: null,
          taskId: THEIR_TASK,
          path: "plan.md",
          anchor: { unit: "block", exact: "it", prefix: null, suffix: null },
          resolvedAt,
          resolvedBy: null,
        },
      };
    }

    async function theirThreadHere(): Promise<void> {
      bed.writeAsAColleague([theirTask(now()), theirThread()]);
      await bed.settle();
      bed.tick();
    }

    async function resolvedHere(): Promise<void> {
      await resolveThread(bed.core.commands, THEIR_THREAD);
      await bed.settle();
      expect(bed.resolvedOnServer()).toEqual([THEIR_THREAD]);
      bed.tick();
    }

    it("resolves it again when the backup has it open", async () => {
      await theirThreadHere();
      const restore = bed.backUpServer();
      await resolvedHere();
      restore();

      await reopened();

      expect(bed.resolvedOnServer()).toEqual([THEIR_THREAD]);
      await expect(resolvedOnDevice(bed)).resolves.toBe(true);
    });

    it("leaves it open when the colleague wrote it again since the restore", async () => {
      await theirThreadHere();
      const restore = bed.backUpServer();
      await resolvedHere();
      restore();
      bed.writeAsAColleague([theirThread()]);

      await reopened();

      expect(bed.resolvedOnServer()).toEqual([]);
      await expect(resolvedOnDevice(bed)).resolves.toBe(false);
    });

    it("resolves it once the colleague's device brought it back open", async () => {
      const restore = bed.backUpServer();
      await theirThreadHere();
      const thread = theirThread();
      await resolvedHere();
      restore();

      await reopened();
      await expect(setAside()).resolves.toEqual([
        `commentThread.resolve ${THEIR_THREAD} parent-missing`,
      ]);

      bed.writeAsAColleague([theirTask(now()), thread]);
      await bed.settle();
      await bed.settle();

      expect(bed.resolvedOnServer()).toEqual([THEIR_THREAD]);
      await expect(resolvedOnDevice(bed)).resolves.toBe(true);
      await expect(setAside()).resolves.toEqual([]);
    });
  });

  it("takes back again a conversation withdrawn since the backup", async () => {
    const restore = bed.backUpServer();
    const { writer } = await organisation();
    const at = bed.core.clock.now();
    const taskIds = [documentTaskId(1)];
    const tasks = bed.core.module.get(TaskService);
    const rows = await tasks.rowsOfTasks(writer, taskIds);
    await bed.core.module.get(SyncWithdrawalOutboxService).keep(writer, {
      name: "task.save",
      rows: rows.map((row) => ({
        ...row,
        title: "…",
        updatedAt: at.toISOString(),
        deletedAt: at.toISOString(),
      })),
      at,
    });
    await tasks.returnToPersonal({
      orgId: bed.orgId,
      taskIds,
      to: await bed.core.module.get(PreferenceService).localIdentity(at),
    });
    await bed.settle();
    const withdrawn = [{ title: "…", deletedAt: expect.any(String) }];
    expect(bed.rowsOnServer("task")).toMatchObject(withdrawn);
    restore();
    expect(titles()).toEqual(["Fix the login"]);

    await reopened();

    expect(bed.rowsOnServer("task")).toMatchObject(withdrawn);
  });

  it("tells of a reply written after the restore, though its number was passed before it", async () => {
    await bed.close();
    await open(false, { imports: [fakeNotifications()] });
    await commented();
    const told = () =>
      notifierOf(bed.core.module).notified.map(({ body }) => body);
    const reply = (id: string, body: string) => ({
      name: "comment.save" as const,
      args: {
        id,
        visibility: "organization",
        createdAt: now(),
        updatedAt: now(),
        deletedAt: null,
        threadId: THREAD,
        body,
        editedAt: null,
      },
    });
    bed.writeAsAColleague([theirTask(now())]);
    await bed.settle();
    const restore = bed.backUpServer();
    bed.writeAsAColleague([
      reply(REPLY, "Before"),
      ...Array.from({ length: 30 }, () => theirTask(now())),
    ]);
    await bed.settle();
    await vi.waitFor(() => {
      expect(told()).toEqual([expect.stringContaining("Before")]);
    });
    await renamed("Fix the login today");
    restore();

    await renamed("Fix the login for good");
    bed.writeAsAColleague([
      reply(REPLY, "Before"),
      reply("0190a3c2-7b1e-7c00-8000-000000020003", "After"),
    ]);
    await bed.settle();

    await vi.waitFor(() => {
      expect(told()).toEqual([
        expect.stringContaining("Before"),
        expect.stringContaining("After"),
      ]);
    });
  });

  it("tells of a reply that arrives while the next resend waits", async () => {
    await bed.close();
    await open(false, { imports: [fakeNotifications()] });
    await commented();
    const reached = async (): Promise<void> => {
      bed.core.module.get(SyncPokeService).announced(bed.orgId, 1_000);
      await bed.settle();
    };
    const told = () =>
      notifierOf(bed.core.module).notified.map(({ body }) => body);
    const reply = (id: string, body: string) => ({
      name: "comment.save" as const,
      args: {
        id,
        visibility: "organization",
        createdAt: now(),
        updatedAt: now(),
        deletedAt: null,
        threadId: THREAD,
        body,
        editedAt: null,
      },
    });
    bed.writeAsAColleague([theirTask(now())]);
    await bed.settle();
    const restore = bed.backUpServer();
    bed.writeAsAColleague([
      reply(REPLY, "Before"),
      ...Array.from({ length: 30 }, () => theirTask(now())),
    ]);
    await bed.settle();
    await vi.waitFor(() => {
      expect(told()).toEqual([expect.stringContaining("Before")]);
    });
    await renamed("Fix the login today");
    restore();
    await reached();
    expect(resends()).toBe(1);
    bed.writeAsAColleague(Array.from({ length: 30 }, () => theirTask(now())));
    await reached();
    restore();
    await reached();
    expect(resends()).toBe(1);

    bed.writeAsAColleague([
      reply("0190a3c2-7b1e-7c00-8000-000000020003", "After"),
    ]);
    bed.tick(6 * 60_000);
    await reached();

    expect(resends()).toBe(1);
    await vi.waitFor(() => {
      expect(told()).toEqual([
        expect.stringContaining("Before"),
        expect.stringContaining("After"),
      ]);
    });
  });
});
