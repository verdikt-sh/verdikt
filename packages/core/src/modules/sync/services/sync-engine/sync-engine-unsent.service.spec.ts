import { setTimeout as sleep } from "node:timers/promises";

import { EventBus } from "@nestjs/cqrs";
import type { WriteIdentity } from "@repo/core/modules/preference/preference.service";
import { ServerCallFailedException } from "@repo/core/modules/server/domain/server/server.exceptions";
import { RetryUnsentCommand } from "@repo/core/modules/sync/commands/retry-unsent/retry-unsent.command";
import { WakeSyncCommand } from "@repo/core/modules/sync/commands/wake-sync/wake-sync.command";
import { OrganisationReachedEvent } from "@repo/core/modules/sync/domain/sync-organisation/organisation-reached.event";
import { WritesRefusedEvent } from "@repo/core/modules/sync/domain/unsent-write/writes-refused.event";
import { WritesSettledEvent } from "@repo/core/modules/sync/domain/unsent-write/writes-settled.event";
import type { UnsentItemResponseDto } from "@repo/core/modules/sync/queries/list-unsent/list-unsent.response.dto";
import { SyncEngineService } from "@repo/core/modules/sync/services/sync-engine/sync-engine.service";
import { SyncOutboxesService } from "@repo/core/modules/sync/services/sync-outboxes/sync-outboxes.service";
import { SyncPokeService } from "@repo/core/modules/sync/services/sync-poke/sync-poke.service";
import { SyncProgressService } from "@repo/core/modules/sync/services/sync-progress/sync-progress.service";
import { SyncRetryService } from "@repo/core/modules/sync/services/sync-retry/sync-retry.service";
import { SyncSessionService } from "@repo/core/modules/sync/services/sync-session/sync-session.service";
import { SyncSettleService } from "@repo/core/modules/sync/services/sync-settle/sync-settle.service";
import { SyncStatusService } from "@repo/core/modules/sync/services/sync-status/sync-status.service";
import { SyncUnsentListService } from "@repo/core/modules/sync/services/sync-unsent-list/sync-unsent-list.service";
import { SyncUnsentService } from "@repo/core/modules/sync/services/sync-unsent/sync-unsent.service";
import { SyncWithdrawalOutboxService } from "@repo/core/modules/sync/services/sync-withdrawal-outbox/sync-withdrawal-outbox.service";
import {
  deleteComment,
  writeCommentThread,
} from "@repo/core/test-utils/comment-testing";
import { documentTaskId } from "@repo/core/test-utils/document-testing";
import {
  type Carrier,
  failingOn,
  hangingOn,
  NOTHING_REACHES,
  REFUSED,
  REFUSED_AS_INVALID,
  SERVER_ERROR,
} from "@repo/core/test-utils/sync-delivery-carriers";
import {
  bootSyncDelivery,
  type SyncDeliveryBed,
} from "@repo/core/test-utils/sync-delivery-testing";
import { leavePushesUnanswered } from "@repo/core/test-utils/unanswered-pushes";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const THREAD = "0190a3c2-7b1e-7c00-8000-000000010001";
const COMMENT = "0190a3c2-7b1e-7c00-8000-000000020001";
const PLAN = ".verdikt/tasks/fix-the-login/plan.md";
const SECOND_MS = 1_000;
const PULL_ANSWERS_AFTER_MS = 100;
const MINUTE_MS = 60 * SECOND_MS;

describe("SyncEngineService never stops at a write that does not go", () => {
  let bed: SyncDeliveryBed;
  let member: WriteIdentity;

  beforeEach(async () => {
    bed = await bootSyncDelivery({ restarts: true, keepsDisk: true });
    member = await bed.connect();
  });

  afterEach(async () => {
    await bed.close();
  });

  async function tasks(count: number): Promise<void> {
    for (let task = 1; task <= count; task += 1) {
      await bed.createTask(task, `Task ${String(task)}`);
      bed.tick();
    }
    await bed.settle();
  }

  async function rename(...numbers: readonly number[]): Promise<void> {
    for (const task of numbers) {
      await bed.rename(task, `Renamed ${String(task)}`);
      bed.tick();
    }
  }

  async function writeThread(): Promise<void> {
    await writeCommentThread(bed.core.commands, {
      threadId: THREAD,
      taskId: documentTaskId(1),
      path: PLAN,
      commentIds: [COMMENT],
    });
  }

  async function later(ms: number): Promise<void> {
    bed.tick(ms);
    await bed.server.check(bed.orgId);
    await idle();
  }

  async function idle(): Promise<void> {
    await bed.core.module.get(SyncEngineService).handle({
      orgId: bed.orgId,
      connected: true,
    });
  }

  function titles(): string[] {
    return bed.titlesOn(bed.orgId);
  }

  async function records(): Promise<string[]> {
    const kept = await bed.core.module.get(SyncUnsentService).of(member);
    return kept
      .map(({ name, rowId, reason }) => `${name} ${rowId} ${reason}`)
      .toSorted((left, right) => left.localeCompare(right));
  }

  function list(): Promise<UnsentItemResponseDto[]> {
    return bed.core.module.get(SyncUnsentListService).list(bed.orgId);
  }

  async function progress() {
    const { unsent, pending } = await bed.core.module
      .get(SyncProgressService)
      .progress(bed.orgId);
    const { count, waiting, trouble } = unsent;
    return { count: trouble ? count + waiting : count, trouble, pending };
  }

  function counting(carrier: Carrier): { pushes: () => number } {
    let pushes = 0;
    bed.pushThrough((batch, deliver) => {
      pushes += batch.mutations[0]?.name === "task.save" ? 1 : 0;
      return carrier(batch, deliver);
    });
    return { pushes: () => pushes };
  }

  it("sends the others when the server fails on one write of three, and keeps that one with its reason", async () => {
    await tasks(3);
    bed.pushThrough(failingOn(documentTaskId(2)));

    await rename(1, 2, 3);
    await bed.settle();

    expect(titles()).toEqual(["Renamed 1", "Renamed 3", "Task 2"]);
    await expect(records()).resolves.toEqual([
      `task.save ${documentTaskId(2)} server-error`,
    ]);

    bed.pushThrough(null);
    await bed.settle();

    expect(titles()).toEqual(["Renamed 1", "Renamed 2", "Renamed 3"]);
    await expect(records()).resolves.toEqual([]);
  });

  it("tells the costs that the organisation is reached while one write does not go", async () => {
    await tasks(1);
    const reached: number[] = [];
    bed.core.module.get(EventBus).subscribe((event) => {
      if (event instanceof OrganisationReachedEvent) {
        reached.push(event.cursor);
      }
    });
    bed.pushThrough(failingOn(documentTaskId(1)));
    await rename(1);
    await bed.settle();

    expect(reached.length).toBeGreaterThan(0);
  });

  it("gives up on the write a push hangs on, not on the ones beside it", async () => {
    await tasks(3);
    bed.pushThrough(hangingOn(documentTaskId(1)));

    await rename(1, 2, 3);
    await bed.settle();

    expect(titles()).toEqual(["Renamed 2", "Renamed 3", "Task 1"]);
    await expect(records()).resolves.toEqual([
      `task.save ${documentTaskId(1)} timeout`,
    ]);
  });

  it("sends a thread's comment in the pass its thread goes through, once the server has the thread", async () => {
    await tasks(1);
    bed.pushThrough(failingOn(THREAD));
    await writeThread();
    await bed.settle();
    await expect(records()).resolves.toEqual([
      `comment.save ${COMMENT} parent-missing`,
      `commentThread.save ${THREAD} server-error`,
    ]);

    bed.pushThrough(null);
    await later(MINUTE_MS);

    expect(bed.threadsOnServer()).toEqual([THREAD]);
    expect(bed.commentsOnServer()).toEqual([COMMENT]);
    await expect(records()).resolves.toEqual([]);
  });

  it("goes on receiving what another member writes while the server fails on every push", async () => {
    await tasks(1);
    bed.pushThrough(SERVER_ERROR);
    await rename(1);
    await bed.settle();

    bed.renameOnAnotherDevice(1, "Renamed elsewhere");
    const pulled = bed.pulls.length;
    await idle();

    expect(bed.pulls.length).toBeGreaterThan(pulled);
    await expect(progress()).resolves.toMatchObject({ pending: true });
  });

  it("keeps my edit of a thread the server never got when another member resolves it meanwhile", async () => {
    await tasks(1);
    await writeThread();
    await bed.settle();
    bed.pushThrough(failingOn(THREAD));
    const outbox = bed.core.module.get(SyncOutboxesService).of("threads");
    await outbox.requeue(member, [THREAD]);
    await bed.settle();

    bed.tick(MINUTE_MS);
    bed.resolveAsAColleague(THREAD);
    await bed.settle();

    await expect(outbox.waiting(member)).resolves.toBe(1);
  });

  it("takes the write it sees come back with its own date as received, and sends it no more", async () => {
    await tasks(1);
    await bed.server.check(bed.orgId);
    bed.pushThrough((batch, deliver) => {
      deliver(batch);
      return SERVER_ERROR(batch, deliver);
    });

    await rename(1);
    await bed.settle();
    const { pushes } = counting(SERVER_ERROR);
    bed.core.module.get(SyncPokeService).announced(bed.orgId, 1_000);
    await idle();
    for (let attempt = 0; attempt < 3; attempt += 1) await later(MINUTE_MS);

    expect(titles()).toEqual(["Renamed 1"]);
    expect(pushes()).toBe(0);
    expect(await records()).not.toContainEqual(
      expect.stringContaining("task.save"),
    );
  });

  it("does not put back an older row a pull read before my newer one went through", async () => {
    await tasks(1);
    bed.tick(MINUTE_MS);
    bed.renameOnAnotherDevice(1, "Older, from elsewhere");
    bed.tick(MINUTE_MS);
    const pull = vi.mocked(bed.server.pullChanges).getMockImplementation();
    const held = Promise.withResolvers<void>();
    const read = Promise.withResolvers<void>();
    vi.mocked(bed.server.pullChanges).mockImplementationOnce(async (input) => {
      const page = await pull?.(input);
      read.resolve();
      await held.promise;
      if (page === undefined) throw new Error("nothing was pulled");
      return page;
    });

    const passing = bed.settle();
    await read.promise;
    await bed.rename(1, "Renamed 1");
    await vi.waitFor(() => {
      expect(titles()).toEqual(["Renamed 1"]);
    });
    held.resolve();
    await passing;
    await bed.settle();

    expect((await bed.onDevice()).map(({ text }) => text)).toEqual([
      "Renamed 1",
    ]);
  });

  it("receives, tells the page, and sends my comment while a large document goes up", async () => {
    await tasks(1);
    const held = Promise.withResolvers<void>();
    const put = bed.server.putDocument.bind(bed.server);
    const putDocument = vi
      .spyOn(bed.server, "putDocument")
      .mockImplementation(async (upload) => {
        await held.promise;
        return put(upload);
      });
    bed.core.disk.writeFile({
      path: `${bed.core.taskFolderOf("task-1")}/large.md`,
      content: "# Large",
    });
    await bed.core.shareable.scan(documentTaskId(1));
    const passing = bed.settle();
    await vi.waitFor(() => {
      expect(putDocument).toHaveBeenCalled();
    });

    const statuses = bed.core.module.get(SyncStatusService);
    const { pulled } = await statuses.current();
    const session = bed.core.module.get(SyncSessionService);
    const pull = session.pull.bind(session);
    vi.spyOn(session, "pull").mockImplementation(async (window) => {
      await sleep(PULL_ANSWERS_AFTER_MS);
      return pull(window);
    });
    bed.renameOnAnotherDevice(1, "Renamed elsewhere");
    void bed.engine.handle({ orgId: bed.orgId, connected: true });
    await vi.waitFor(async () => {
      expect((await statuses.current()).pulled).toBeGreaterThan(pulled);
    });
    await writeThread();
    await vi.waitFor(async () => {
      void bed.engine.handle({ orgId: bed.orgId, connected: true });
      expect(bed.commentsOnServer()).toEqual([COMMENT]);
      expect((await bed.onDevice())[0]?.text).toBe("Renamed elsewhere");
    });
    expect(bed.documentsOnServer().map(({ name }) => name)).not.toContain(
      "large.md",
    );

    held.resolve();
    await passing;
    await bed.settle();
    expect(bed.documentsOnServer().map(({ name }) => name)).toContain(
      "large.md",
    );
  });

  it("stops at once while a large document goes up, and sends it at the next start", async () => {
    await tasks(1);
    const putDocument = vi.spyOn(bed.server, "putDocument").mockImplementation(
      ({ signal }) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener("abort", () => {
            reject(new ServerCallFailedException("stopped", "stopped"));
          });
        }),
    );
    bed.core.disk.writeFile({
      path: `${bed.core.taskFolderOf("task-1")}/large.md`,
      content: "# Large",
    });
    await bed.core.shareable.scan(documentTaskId(1));
    void bed.engine.wake(bed.orgId);
    await vi.waitFor(() => {
      expect(putDocument).toHaveBeenCalled();
    });

    await bed.restart();
    await bed.server.check(bed.orgId);
    await bed.settle();

    expect(bed.documentsOnServer().map(({ name }) => name)).toContain(
      "large.md",
    );
    await expect(records()).resolves.toEqual([]);
  });

  it("says nothing of a write that fails for a moment, then shows it with what it is and its text, until it goes", async () => {
    await tasks(1);
    await writeThread();
    await bed.settle();
    const other = "0190a3c2-7b1e-7c00-8000-000000010009";
    const lost = "0190a3c2-7b1e-7c00-8000-000000020009";
    bed.pushThrough(failingOn(lost));
    await writeCommentThread(bed.core.commands, {
      threadId: other,
      taskId: documentTaskId(1),
      path: PLAN,
      commentIds: [lost],
    });
    await bed.settle();
    await expect(progress()).resolves.toEqual({
      count: 0,
      trouble: false,
      pending: true,
    });

    for (let attempt = 0; attempt < 4; attempt += 1) await later(MINUTE_MS);

    await expect(progress()).resolves.toEqual({
      count: 1,
      trouble: false,
      pending: false,
    });
    const [item] = await list();
    expect(item).toMatchObject({
      kind: "comment",
      rowId: lost,
      taskId: documentTaskId(1),
      taskTitle: "Task 1",
      path: PLAN,
      threadId: other,
      deleted: false,
      reason: "server-error",
      retries: true,
      copies: true,
      inside: 0,
    });
    expect(Date.parse(item?.nextAttemptAt ?? "")).toBeGreaterThan(
      bed.core.clock.now().getTime(),
    );
    await expect(
      bed.core.module
        .get(SyncUnsentListService)
        .textOf({ orgId: bed.orgId, id: item?.id ?? "" }),
    ).resolves.toBe(item?.title);

    bed.pushThrough(null);
    await bed.core.commands.execute(
      new RetryUnsentCommand({ orgId: bed.orgId, ids: [item?.id ?? ""] }),
    );
    await vi.waitFor(() => {
      expect(bed.commentsOnServer()).toContain(lost);
    });
    await vi.waitFor(async () => {
      await expect(progress()).resolves.toMatchObject({ count: 0 });
    });
  });

  it("counts a comment whose thread is not sent inside that thread", async () => {
    await tasks(1);
    bed.pushThrough(failingOn(THREAD));
    await writeThread();
    await bed.settle();

    for (let attempt = 0; attempt < 5; attempt += 1) await later(5 * MINUTE_MS);

    await expect(list()).resolves.toMatchObject([
      { kind: "thread", rowId: THREAD, inside: 1 },
    ]);
    await expect(progress()).resolves.toMatchObject({
      count: 1,
      pending: false,
    });
  });

  it("shows a deletion that does not go as a deletion, with nothing to copy", async () => {
    await tasks(1);
    await writeThread();
    await bed.settle();
    bed.pushThrough(failingOn(COMMENT));
    bed.tick();
    await deleteComment(bed.core.commands, {
      threadId: THREAD,
      commentId: COMMENT,
    });
    await bed.settle();

    for (let attempt = 0; attempt < 4; attempt += 1) await later(MINUTE_MS);

    await expect(list()).resolves.toMatchObject([
      { kind: "comment", rowId: COMMENT, deleted: true, copies: false },
    ]);
  });

  it("tells that what is not sent changed while no organisation is shown", async () => {
    const versionInPersonal = async (): Promise<number> => {
      const { unsent } = await bed.core.module
        .get(SyncProgressService)
        .progress(null);
      return unsent.version;
    };
    await tasks(1);
    const before = await versionInPersonal();

    bed.pushThrough(REFUSED_AS_INVALID);
    await rename(1);
    await bed.settle();

    expect(await versionInPersonal()).toBeGreaterThan(before);
  });

  it("asks a refusal nobody will settle again only at a retry or at the next launch", async () => {
    await tasks(1);
    bed.pushThrough(REFUSED_AS_INVALID);
    await rename(1);
    await bed.settle();
    await expect(progress()).resolves.toMatchObject({ count: 1 });
    const { pushes } = counting(REFUSED_AS_INVALID);
    for (let attempt = 0; attempt < 5; attempt += 1) await later(MINUTE_MS);
    const alone = pushes();

    bed.pushThrough(null);
    await bed.restart();
    await vi.waitFor(() => {
      expect(titles()).toEqual(["Renamed 1"]);
    });

    expect(alone).toBe(0);
  });

  it("tells what the server refused once per run, not a write it will take later, and that nothing is left", async () => {
    await tasks(3);
    const told: (WritesRefusedEvent | WritesSettledEvent)[] = [];
    bed.core.module.get(EventBus).subscribe((event) => {
      if (
        event instanceof WritesRefusedEvent ||
        event instanceof WritesSettledEvent
      ) {
        told.push(event);
      }
    });
    bed.pushThrough(failingOn(documentTaskId(3)));
    await rename(3);
    await bed.settle();
    expect(told).toEqual([]);

    bed.pushThrough(REFUSED_AS_INVALID);
    await rename(1, 2);
    await bed.settle();
    const refused = told.at(-1);
    expect(refused).toBeInstanceOf(WritesRefusedEvent);
    const before = told.length;

    await bed.core.commands.execute(
      new RetryUnsentCommand({ orgId: bed.orgId, ids: null }),
    );
    await bed.settle();
    expect(told).toHaveLength(before);

    bed.pushThrough(null);
    await bed.core.commands.execute(
      new RetryUnsentCommand({ orgId: bed.orgId, ids: null }),
    );
    await bed.settle();
    expect(told.at(-1)).toEqual(new WritesSettledEvent(bed.orgId));
  });

  it("says the server is in trouble after three writes in a row, tries one at a time, and sends all once one goes", async () => {
    await tasks(8);
    const { pushes } = counting(SERVER_ERROR);
    await rename(1, 2, 3, 4, 5, 6, 7, 8);
    await bed.settle();
    await expect(progress()).resolves.toEqual({
      count: 8,
      trouble: true,
      pending: false,
    });
    await idle();
    const before = pushes();
    await later(10 * MINUTE_MS);
    expect(pushes() - before).toBeLessThanOrEqual(2);

    bed.pushThrough(null);
    await later(10 * MINUTE_MS);

    expect(titles()).toEqual(
      [1, 2, 3, 4, 5, 6, 7, 8].map((task) => `Renamed ${String(task)}`),
    );
    await expect(progress()).resolves.toEqual({
      count: 0,
      trouble: false,
      pending: false,
    });
  });

  it("says the server is in trouble when three writes made one after the other each fail, and not for one write edited three times", async () => {
    await tasks(3);
    bed.pushThrough(SERVER_ERROR);
    for (let edit = 1; edit <= 3; edit += 1) {
      await bed.rename(1, `Edit ${String(edit)}`);
      bed.tick();
      await bed.settle();
    }
    const edited = await progress();

    for (const task of [2, 3]) {
      await rename(task);
      await bed.settle();
    }

    expect(edited.trouble).toBe(false);
    await expect(progress()).resolves.toEqual({
      count: 3,
      trouble: true,
      pending: false,
    });

    bed.pushThrough(null);
    await later(10 * MINUTE_MS);

    expect(titles()).toEqual(["Edit 3", "Renamed 2", "Renamed 3"]);
    await expect(progress()).resolves.toMatchObject({
      count: 0,
      trouble: false,
    });
  });

  it("does not send a refused write to find out whether the server saves again", async () => {
    await tasks(4);
    bed.pushThrough(REFUSED_AS_INVALID);
    await rename(4);
    await bed.settle();
    const sent = new Set<string>();
    bed.pushThrough((batch, deliver) => {
      for (const { name, args } of batch.mutations) {
        if (name === "task.save") sent.add(String(args.id));
      }
      return SERVER_ERROR(batch, deliver);
    });
    await rename(1, 2, 3);
    await bed.settle();
    for (let wait = 0; wait < 6; wait += 1) await later(10 * MINUTE_MS);

    await expect(progress()).resolves.toMatchObject({ trouble: true });
    expect(sent).toEqual(new Set([1, 2, 3].map(documentTaskId)));
  });

  it("still says the server is in trouble once relaunched, in place of a mark per write", async () => {
    await tasks(4);
    bed.pushThrough(SERVER_ERROR);
    await rename(1, 2, 3, 4);
    await bed.settle();

    bed.core.module.get(SyncRetryService).stopAll();
    await bed.core.module.get(SyncUnsentService).launched();
    await bed.settle();

    await expect(progress()).resolves.toMatchObject({
      count: 4,
      trouble: true,
    });
  });

  it("lets the server's older deletion through for a write it answered and did not keep", async () => {
    const settles = bed.core.module.get(SyncSettleService);
    const at = "2026-11-14T10:00:00.000Z";
    const older = {
      seq: 1,
      table: "comment_thread" as const,
      row: { id: THREAD, updatedAt: "2026-11-14T09:00:00.000Z" },
    };
    const entries = [{ args: { id: THREAD, updatedAt: at }, revision: 1 }];
    const applied = (): Promise<number | null> =>
      settles.applying(member, {
        changes: [older],
        apply: (changes) => Promise.resolve(changes.length),
      });

    await settles.drop(member, { name: "commentThread.resolve", entries });
    const afterDrop = await applied();
    await settles.acknowledge(member, {
      name: "commentThread.resolve",
      entries,
    });

    expect([afterDrop, await applied()]).toEqual([1, 0]);
  });

  it("does not let three writes the server always fails on hold back a good one", async () => {
    await tasks(5);
    bed.pushThrough(failingOn(...[1, 2, 3].map(documentTaskId)));

    await rename(1, 2, 3, 4, 5);
    await bed.settle();
    await later(MINUTE_MS);

    expect(titles()).toEqual([
      "Renamed 4",
      "Renamed 5",
      "Task 1",
      "Task 2",
      "Task 3",
    ]);
  });

  it("forgets a write that is not to be sent any more, and all of them once the organisation is left", async () => {
    await tasks(2);
    bed.pushThrough(failingOn(documentTaskId(1), documentTaskId(2)));
    await rename(1, 2);
    await bed.settle();
    await expect(records()).resolves.toHaveLength(2);

    await bed.core.module
      .get(SyncOutboxesService)
      .of("tasks")
      .drop(member, [documentTaskId(1)]);
    await bed.settle();
    await expect(records()).resolves.toEqual([
      `task.save ${documentTaskId(2)} server-error`,
    ]);

    await bed.core.module.get(SyncUnsentService).forget(bed.orgId);
    await expect(records()).resolves.toEqual([]);
  });

  it("withdraws at once a row whose last edit the server refused", async () => {
    await tasks(1);
    bed.pushThrough(REFUSED_AS_INVALID);
    await rename(1);
    await bed.settle();
    const outbox = bed.core.module.get(SyncOutboxesService).of("tasks");
    const [refused] = await outbox.outboxPage(member, 1);
    await outbox.drop(member, [documentTaskId(1)]);
    const at = bed.core.clock.now();
    const withdrawn = {
      ...refused?.args,
      id: documentTaskId(1),
      updatedAt: at.toISOString(),
      deletedAt: at.toISOString(),
    };
    await bed.core.module
      .get(SyncWithdrawalOutboxService)
      .keep(member, { name: "task.save", rows: [withdrawn], at });

    bed.pushThrough(null);
    await idle();

    await expect(outbox.waiting(member)).resolves.toBe(0);
    await expect(records()).resolves.toEqual([]);
  });

  it("keeps a withdrawn row the server refuses, and leaves out one whose parent the server never had", async () => {
    await tasks(1);
    bed.pushThrough(REFUSED);
    await rename(1);
    await bed.settle();

    await expect(records()).resolves.toEqual([
      `task.save ${documentTaskId(1)} parent-missing`,
    ]);
  });

  describe("between two checks that find the server up", () => {
    it.each([
      ["answers every push with an error", { cause: "error" } as const],
      ["cuts every push", null],
    ])(
      "keeps to the pace of the retries when the server %s and its pulls go through",
      async (_name, answer) => {
        await tasks(1);

        const pushed = leavePushesUnanswered(bed, answer);
        await rename(1);
        for (let passed = 0; passed < 600; passed += 2) {
          await later(2 * SECOND_MS);
        }
        const pushes = pushed().filter((name) => name === "task.save").length;

        expect(pushes).toBeGreaterThanOrEqual(5);
        expect(pushes).toBeLessThanOrEqual(24);
      },
    );
  });

  it("ends the first upload past a write the server fails on, and pulls nothing before the rows a pull could overwrite are up", async () => {
    await tasks(3);
    await bed.endSession();
    bed.tick(SECOND_MS);
    await rename(1, 2, 3);
    const pulled = bed.pulls.length;
    const pulledAtEachPush: number[] = [];
    bed.pushThrough((batch, deliver) => {
      if (batch.mutations.some(({ name }) => name === "task.save")) {
        pulledAtEachPush.push(bed.pulls.length - pulled);
      }
      return failingOn(documentTaskId(2))(batch, deliver);
    });

    await bed.connect();
    await bed.settle();

    expect(titles()).toEqual(["Renamed 1", "Renamed 3", "Task 2"]);
    expect(pulledAtEachPush[0]).toBe(0);
    expect(bed.pulls.length).toBeGreaterThan(pulled);
    await expect(records()).resolves.toEqual([
      `task.save ${documentTaskId(2)} server-error`,
    ]);

    bed.pushThrough(null);
    await later(MINUTE_MS);

    expect(titles()).toEqual(["Renamed 1", "Renamed 2", "Renamed 3"]);
  });

  it("tries again at once when the network or the app comes back", async () => {
    await tasks(1);
    bed.pushThrough(NOTHING_REACHES);
    bed.outOfReach.add(bed.orgId);
    await rename(1);
    await bed.settle();
    const retries = bed.core.module.get(SyncRetryService);
    expect(retries.sendsHeld(bed.orgId)).toBe(true);

    bed.outOfReach.clear();
    bed.pushThrough(null);
    await bed.core.commands.execute(new WakeSyncCommand({ orgId: null }));

    await vi.waitFor(() => {
      expect(titles()).toEqual(["Renamed 1"]);
    });
  });
});
