import type { WriteIdentity } from "@repo/core/modules/preference/preference.service";
import { SyncOutboxesService } from "@repo/core/modules/sync/services/sync-outboxes/sync-outboxes.service";
import { SyncUnsentService } from "@repo/core/modules/sync/services/sync-unsent/sync-unsent.service";
import { writeCommentThread } from "@repo/core/test-utils/comment-testing";
import {
  documentRowsOf,
  documentTaskId,
} from "@repo/core/test-utils/document-testing";
import { labelTask } from "@repo/core/test-utils/label-testing";
import {
  heldSending,
  neverSendDocuments,
  ruleSending,
  backWithRulesUnread,
} from "@repo/core/test-utils/sending-testing";
import { serverApiOf } from "@repo/core/test-utils/server-testing";
import { SERVER_ERROR } from "@repo/core/test-utils/sync-delivery-carriers";
import {
  bootSyncDelivery,
  type SyncDeliveryBed,
} from "@repo/core/test-utils/sync-delivery-testing";
import {
  LABELS_FEATURE,
  SEND_RULES_FEATURE,
} from "@repo/server-contract/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const THREAD = "0190a3c2-7b1e-7c00-8000-000000010001";
const COMMENT = "0190a3c2-7b1e-7c00-8000-000000020001";
const MORE_THAN_A_PAGE = 45;

describe("SyncEngineService sends the documents its organisation and its member let go", () => {
  let bed: SyncDeliveryBed;
  let member: WriteIdentity;

  beforeEach(async () => {
    bed = await bootSyncDelivery({ restarts: true, keepsDisk: true });
  });

  afterEach(async () => {
    await bed.close();
  });

  async function connected(): Promise<void> {
    member = await bed.connect();
    await bed.createTask(1, "Task 1");
    await bed.settle();
    bed.tick();
  }

  function pathOf(name: string): string {
    return `${bed.core.taskFolderOf("task-1")}/${name}`;
  }

  async function write(name: string, content = `# ${name}`): Promise<void> {
    bed.tick();
    bed.core.disk.writeFile({
      path: pathOf(name),
      content,
      at: bed.core.clock.now(),
    });
    await bed.core.shareable.scan(documentTaskId(1));
  }

  async function erase(name: string): Promise<void> {
    bed.tick();
    await bed.core.disk.deleteTaskFile({
      worktree: bed.core.worktreeOf("task-1"),
      slug: "task-1",
      name,
    });
    await bed.core.shareable.scan(documentTaskId(1));
  }

  async function ruled(
    documents: "required" | "choice" | "never",
    full: readonly "documents"[] = [],
  ): Promise<void> {
    await ruleSending(bed.core.module, {
      orgId: bed.orgId,
      rules: { documents },
      full,
    });
    await bed.settle();
  }

  function kept(): string[] {
    return bed
      .documentsOnServer()
      .filter(({ deleted, name }) => !deleted && name !== "task.md")
      .map(({ name }) => name)
      .toSorted((a, b) => a.localeCompare(b));
  }

  function waiting(): Promise<number> {
    return bed.core.module.get(SyncOutboxesService).waitingInAll(member);
  }

  function documentPushes(): string[] {
    return bed.pushes.flatMap(({ mutations }) =>
      mutations
        .filter(({ name }) => name === "document.save")
        .map(({ args }) => `${String(args.id)}:${String(args.updatedAt)}`),
    );
  }

  it("holds a change and a deletion while turned off, withdraws nothing, and sends both once turned on", async () => {
    await connected();
    await write("a.md");
    await write("b.md");
    await bed.settle();
    expect(kept()).toEqual(["a.md", "b.md"]);

    await ruled("never");
    await erase("a.md");
    await write("c.md");
    await bed.rename(1, "Renamed");
    await writeCommentThread(bed.core.commands, {
      threadId: THREAD,
      taskId: documentTaskId(1),
      path: ".verdikt/tasks/task-1/c.md",
      commentIds: [COMMENT],
    });
    await bed.settle();

    expect(kept()).toEqual(["a.md", "b.md"]);
    expect(bed.titlesOn(bed.orgId)).toEqual(["Renamed"]);
    expect(bed.commentsOnServer()).toEqual([COMMENT]);
    await expect(waiting()).resolves.toBe(0);

    await ruled("choice");

    expect(kept()).toEqual(["b.md", "c.md"]);
  });

  it("sends each version once however often the documents are turned off and on", async () => {
    await connected();
    await write("a.md");
    await bed.settle();
    for (let turn = 1; turn <= 4; turn += 1) {
      await ruled("never");
      await write("a.md", `# Turn ${String(turn)}`);
      await ruled("choice");
    }

    expect(kept()).toEqual(["a.md"]);
    const pushes = documentPushes();
    expect(new Set(pushes).size).toBe(pushes.length);
    const stored = await documentRowsOf(bed.core, documentTaskId(1));
    expect(bed.contentHashOnServer("a.md")).toBe(
      stored.find(({ path }) => path.endsWith("a.md"))?.contentHash,
    );
  });

  it("holds the documents while the server has no room for them, but not their deletions", async () => {
    await connected();
    await write("a.md");
    await bed.settle();

    await ruled("choice", ["documents"]);
    await write("b.md");
    await erase("a.md");
    await bed.settle();

    expect(kept()).toEqual([]);
    await expect(
      heldSending(bed.core.module, { orgId: bed.orgId, kind: "documents" }),
    ).resolves.toEqual({ count: 1, bytes: "# b.md".length });

    await ruled("choice");

    expect(kept()).toEqual(["b.md"]);
  });

  it("holds only what a rule of the member never sends, past more than a page of it", async () => {
    await connected();
    await ruled("choice");
    await neverSendDocuments(bed.core.module, "draft-*.md");
    for (let draft = 1; draft <= MORE_THAN_A_PAGE; draft += 1) {
      bed.core.disk.writeFile({
        path: pathOf(`draft-${String(draft)}.md`),
        content: `# Draft ${String(draft)}`,
        at: bed.core.clock.now(),
      });
    }
    await write("a.md");
    await bed.settle();

    expect(kept()).toEqual(["a.md"]);
    await expect(waiting()).resolves.toBe(0);

    await ruled("required");

    expect(kept()).toHaveLength(MORE_THAN_A_PAGE + 1);
  });

  it("sends no row whose content was travelling when the documents were turned off", async () => {
    await connected();
    const { server } = bed;
    const put = server.putDocument.bind(server);
    vi.spyOn(server, "putDocument").mockImplementationOnce(async (input) => {
      await ruleSending(bed.core.module, {
        orgId: bed.orgId,
        rules: { documents: "never" },
      });
      return put(input);
    });
    await write("a.md");
    await bed.settle();
    expect(kept()).toEqual([]);

    await ruled("choice");

    expect(kept()).toEqual(["a.md"]);
  });

  it("forgets the failure of a document it no longer sends, and tries it again once turned on", async () => {
    await connected();
    const unsent = bed.core.module.get(SyncUnsentService);
    bed.pushThrough(SERVER_ERROR);
    await write("a.md");
    await bed.settle();
    await expect(unsent.of(member)).resolves.not.toEqual([]);
    bed.pushThrough(null);

    await ruled("never");

    await expect(unsent.of(member)).resolves.toEqual([]);
    await expect(unsent.nextAttemptAt(member)).resolves.toBeNull();
    expect(kept()).toEqual([]);

    await ruled("choice");

    expect(kept()).toEqual(["a.md"]);
  });

  it.each([
    { rule: "never", leaves: false },
    { rule: "required", leaves: true },
  ] as const)(
    "holds what was done out of reach until the rules are read again, then follows them ($rule)",
    async ({ rule, leaves }) => {
      await connected();
      const read = await backWithRulesUnread({
        module: bed.core.module,
        orgId: bed.orgId,
        kind: "documents",
        features: [],
        was: "required",
        rule,
        script: (changes) => bed.script(changes),
        beforeLeaving: () =>
          vi.waitFor(async () => {
            await bed.settle();
            expect(await waiting()).toBe(0);
          }),
        meanwhile: () => write("a.md"),
      });
      await bed.settle();
      expect(kept()).toEqual([]);
      await expect(waiting()).resolves.toBe(1);

      await read();
      await bed.settle();
      expect(kept()).toEqual(leaves ? ["a.md"] : []);
    },
  );

  it("sends the tasks, their labels and the comments while the rules are unread, and owes the documents through a restart", async () => {
    const features = [LABELS_FEATURE, SEND_RULES_FEATURE];
    await bed.script({ features });
    await connected();
    await bed.server.check(bed.orgId);
    await write("a.md");
    await bed.settle();
    await vi.waitFor(async () => {
      await bed.settle();
      expect(kept()).toEqual(["a.md"]);
    });

    const rules = vi
      .spyOn(serverApiOf(bed.core.module).sending, "rules")
      .mockResolvedValue({
        ok: false,
        failure: "refused",
        reason: "busy",
        retryAfterMs: null,
      });
    await bed.restart();
    await bed.server.check(bed.orgId);
    await write("b.md");
    await bed.rename(1, "Renamed");
    await labelTask(bed.core, {
      taskId: documentTaskId(1),
      texts: ["client=Acme"],
    });
    await writeCommentThread(bed.core.commands, {
      threadId: THREAD,
      taskId: documentTaskId(1),
      path: ".verdikt/tasks/task-1/b.md",
      commentIds: [COMMENT],
    });
    await bed.settle();

    expect(bed.titlesOn(bed.orgId)).toEqual(["Renamed"]);
    expect(bed.rowsOnServer("task")[0]?.labels).toEqual([
      expect.objectContaining({ key: "client", value: "Acme" }),
    ]);
    expect(bed.commentsOnServer()).toEqual([COMMENT]);
    expect(kept()).toEqual(["a.md"]);
    await expect(waiting()).resolves.toBe(1);

    await bed.restart();
    await bed.server.check(bed.orgId);
    await bed.settle();
    expect(kept()).toEqual(["a.md"]);
    await expect(waiting()).resolves.toBe(1);

    rules.mockRestore();
    await bed.server.check(bed.orgId);

    await vi.waitFor(() => {
      expect(kept()).toEqual(["a.md", "b.md"]);
    });
    await vi.waitFor(async () => {
      expect(await waiting()).toBe(0);
    });
  });
});
