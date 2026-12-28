import type { WriteIdentity } from "@repo/core/modules/preference/preference.service";
import type { UnsentItemResponseDto } from "@repo/core/modules/sync/queries/list-unsent/list-unsent.response.dto";
import { SyncOutboxesService } from "@repo/core/modules/sync/services/sync-outboxes/sync-outboxes.service";
import { SyncUnsentListService } from "@repo/core/modules/sync/services/sync-unsent-list/sync-unsent-list.service";
import { writeCommentThread } from "@repo/core/test-utils/comment-testing";
import { documentTaskId } from "@repo/core/test-utils/document-testing";
import { REFUSED_AS_INVALID } from "@repo/core/test-utils/sync-delivery-carriers";
import {
  bootSyncDelivery,
  type SyncDeliveryBed,
} from "@repo/core/test-utils/sync-delivery-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const THREAD = "0190a3c2-7b1e-7c00-8000-000000010001";
const COMMENT = "0190a3c2-7b1e-7c00-8000-000000020001";
const TASK = documentTaskId(1);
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
