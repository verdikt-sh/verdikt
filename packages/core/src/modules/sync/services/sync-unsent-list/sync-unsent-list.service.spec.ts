import type { WriteIdentity } from "@repo/core/modules/preference/preference.service";
import type { UnsentItemResponseDto } from "@repo/core/modules/sync/queries/list-unsent/list-unsent.response.dto";
import { SyncOutboxesService } from "@repo/core/modules/sync/services/sync-outboxes/sync-outboxes.service";
import { SyncProgressService } from "@repo/core/modules/sync/services/sync-progress/sync-progress.service";
import { SyncUnsentListService } from "@repo/core/modules/sync/services/sync-unsent-list/sync-unsent-list.service";
import { writeCommentThread } from "@repo/core/test-utils/comment-testing";
import { documentTaskId } from "@repo/core/test-utils/document-testing";
import {
  REFUSED_AS_INVALID,
  SERVER_ERROR,
} from "@repo/core/test-utils/sync-delivery-carriers";
import {
  bootSyncDelivery,
  CONTOSO_ID,
  type SyncDeliveryBed,
} from "@repo/core/test-utils/sync-delivery-testing";
import { DEFAULT_DOCUMENT_SETTINGS } from "@repo/server-contract/document-path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const THREAD = "0190a3c2-7b1e-7c00-8000-000000010001";
const COMMENT = "0190a3c2-7b1e-7c00-8000-000000020001";
const TASK = documentTaskId(1);
const LIMIT = DEFAULT_DOCUMENT_SETTINGS.maxBytes;
const PLAN = ".verdikt/tasks/fix-the-login/plan.md";

describe("SyncUnsentListService", () => {
  let bed: SyncDeliveryBed;
  let member: WriteIdentity;
  let list: SyncUnsentListService;

  beforeEach(async () => {
    bed = await bootSyncDelivery({ restarts: true, keepsDisk: true });
    member = await bed.connect();
    await bed.createTask(1, "Fix the login");
    await bed.settle();
    bed.pushThrough(REFUSED_AS_INVALID);
    list = bed.core.module.get(SyncUnsentListService);
  });

  afterEach(async () => {
    await bed.close();
  });

  async function only(
    kind: string,
    title?: string,
  ): Promise<UnsentItemResponseDto> {
    await bed.settle();
    const items = await list.list(bed.orgId);
    const item = items.find(
      (each) => each.kind === kind && each.title === (title ?? each.title),
    );
    if (item === undefined) {
      throw new Error(`no ${kind} among ${JSON.stringify(items)}`);
    }
    return item;
  }

  function textOf({ id }: UnsentItemResponseDto): Promise<string | null> {
    return list.textOf({ orgId: bed.orgId, id });
  }

  it("names a task by its title, which is what there is to copy", async () => {
    await bed.rename(1, "Fix the sign-in");

    const item = await only("task");

    expect(item).toMatchObject({
      taskId: TASK,
      title: "Fix the sign-in",
      reason: "invalid",
      nextAttemptAt: null,
      retries: false,
      copies: true,
    });
    await expect(textOf(item)).resolves.toBe("Fix the sign-in");
  });

  it("names a thread by its first comment, and copies its passage with it", async () => {
    await writeCommentThread(bed.core.commands, {
      threadId: THREAD,
      taskId: TASK,
      path: PLAN,
      commentIds: [COMMENT],
    });

    const thread = await only("thread");
    const comment = await only("comment");

    expect(thread).toMatchObject({
      taskId: TASK,
      taskTitle: "Fix the login",
      title: comment.title,
      path: PLAN,
      threadId: THREAD,
      copies: true,
    });
    const text = await textOf(thread);
    expect(text?.startsWith("> ")).toBe(true);
    expect(text?.endsWith(`\n\n${comment.title}`)).toBe(true);
  });

  it("names a document by its file, which the disk already keeps", async () => {
    bed.core.disk.writeFile({
      path: `${bed.core.taskFolderOf("fix-the-login")}/plan.md`,
      content: "# Plan",
      at: bed.core.clock.now(),
    });
    await bed.core.shareable.scan(TASK);

    const item = await only("document", "plan.md");

    expect(item).toMatchObject({
      taskId: TASK,
      title: "plan.md",
      threadId: null,
      copies: false,
    });
    await expect(textOf(item)).resolves.toBeNull();
  });

  function writePlan(bytes: number): void {
    bed.tick(5000);
    bed.core.disk.writeFile({
      path: `${bed.core.taskFolderOf("fix-the-login")}/plan.md`,
      content: "x".repeat(bytes),
      at: bed.core.clock.now(),
    });
  }

  async function counted(): Promise<{ count: number; version: number }> {
    const { unsent } = await list.counts(member);
    return { count: unsent.count, version: unsent.version };
  }

  it("lists and counts a document larger than its organisation keeps, with its size and the limit, until it is small enough", async () => {
    bed.pushThrough(null);
    await bed.settle();
    const before = await counted();
    writePlan(LIMIT + 1);
    await bed.core.shareable.scan(TASK);

    const item = await only("document", "plan.md");

    expect(item).toMatchObject({
      taskId: TASK,
      taskTitle: "Fix the login",
      path: PLAN,
      reason: "too-large",
      since: bed.core.clock.now().toISOString(),
      retries: false,
      retryable: false,
      tooLarge: { size: LIMIT + 1, maxBytes: LIMIT },
    });
    const held = await counted();
    expect(held.count).toBe(before.count + 1);
    expect(held.version).toBeGreaterThan(before.version);
    await expect(list.failuresOf(member)).resolves.toBe(held.count);

    writePlan(LIMIT + 2);
    await bed.core.shareable.scan(TASK);
    const rewritten = await counted();
    expect(rewritten.count).toBe(held.count);
    expect(rewritten.version).toBeGreaterThan(held.version);

    writePlan(10);
    await bed.core.shareable.scan(TASK);
    await bed.settle();
    await expect(counted()).resolves.toMatchObject({ count: before.count });
    expect(bed.documentsOnServer()).toContainEqual({
      name: "plan.md",
      deleted: false,
    });
  });

  it("lists the writes that failed while the server is in trouble, and counts the others as waiting", async () => {
    for (const task of [2, 3, 4, 5]) {
      await bed.createTask(task, `Task ${String(task)}`);
    }
    await bed.settle();
    const listed = await list.list(bed.orgId);
    bed.pushThrough(SERVER_ERROR);
    for (const task of [1, 2, 3, 4, 5]) {
      await bed.rename(task, `Renamed ${String(task)}`);
      bed.tick();
    }
    await bed.settle();

    const { unsent, waiting, pending } = await list.counts(member);
    const rows = await list.list(bed.orgId);

    expect(listed).not.toEqual([]);
    expect(rows).not.toEqual([]);
    expect(unsent).toMatchObject({ trouble: true, count: rows.length });
    expect(unsent.count + unsent.waiting).toBe(waiting);
    expect(pending).toBe(false);
    await expect(list.failuresOf(member)).resolves.toBe(waiting);
  });

  it("counts what an organisation the screen does not show could not send, and no count for one that sent all", async () => {
    await bed.rename(1, "Fix the sign-in");
    await only("task");
    await bed.connectToContoso();
    await bed.settle();
    const progress = bed.core.module.get(SyncProgressService);
    const { count } = await counted();

    const [contoso, personal, northwind] = await Promise.all(
      [CONTOSO_ID, null, bed.orgId].map(
        async (shown) => (await progress.progress(shown)).unsentElsewhere,
      ),
    );

    expect(contoso).toEqual([{ orgId: bed.orgId, count }]);
    expect(personal).toEqual(contoso);
    expect(northwind).toEqual([]);
  });

  it("lists nothing of a write that left its outbox, nor of an organisation this device is not attached to", async () => {
    await bed.rename(1, "Fix the sign-in");
    await only("task");
    const outboxes = bed.core.module.get(SyncOutboxesService);
    await outboxes.named("task.save").drop(member, [TASK]);

    await expect(list.list(bed.orgId)).resolves.toEqual([]);
    await expect(
      list.list("0193f5a0-7c1e-7a00-8000-0000000000ff"),
    ).resolves.toEqual([]);
    await expect(
      list.textOf({ orgId: bed.orgId, id: "gone" }),
    ).resolves.toBeNull();
  });
});
