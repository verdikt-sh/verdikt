import { createHash } from "node:crypto";

import type { SyncOutbox } from "@repo/core/libs/sync/sync-outbox";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import {
  DOCUMENT_REPOSITORY,
  type DocumentRepositoryPort,
} from "@repo/core/modules/shareable-document/database/document/document.repository.port";
import { DocumentScanService } from "@repo/core/modules/shareable-document/services/document-scan/document-scan.service";
import type { DocumentSaveArgs } from "@repo/core/modules/shareable-document/shareable-document.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  bootDocuments,
  type DocumentBed,
  documentTaskId,
} from "@repo/core/test-utils/document-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = documentTaskId(1);
const SLUG = "fix-the-login";
const ORG_ID = "0190a3c2-7b1e-7c00-8000-00000000a001";
const OWNER = "0190a3c2-7b1e-7c00-8000-00000000b001";
const PICKED_UP_ID = documentTaskId(9);
const EARLIER = new Date("2026-11-01T10:00:00.000Z");
const LATER = new Date("2026-11-01T11:00:00.000Z");

function hashOf(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

describe("DocumentScanService", () => {
  let bed: DocumentBed;
  let folder: string;

  function write(name: string, content: string): void {
    bed.disk.writeFile({ path: `${folder}/${name}`, content, at: EARLIER });
  }

  function rewrite(name: string, content: string): void {
    bed.disk.writeFile({ path: `${folder}/${name}`, content, at: LATER });
  }

  function rows() {
    return bed.module
      .get<DocumentRepositoryPort>(DOCUMENT_REPOSITORY)
      .findByTask(TASK_ID);
  }

  async function live(): Promise<Record<string, string>> {
    const all = await rows();
    return Object.fromEntries(
      all
        .filter(({ deleted }) => !deleted)
        .map(({ path, contentHash }) => [path.split("/").at(-1), contentHash]),
    );
  }

  function outbox(index: number): SyncOutbox<DocumentSaveArgs> {
    const found = bed.shareable.syncOutboxes()[index];
    if (found === undefined) {
      throw new Error(`no document outbox at ${String(index)}`);
    }
    return found;
  }

  function queued() {
    return outbox(0).outboxPage(ORG_ID, 100);
  }

  function contentReads(): number {
    return vi
      .mocked(bed.disk.readFile)
      .mock.calls.filter(([input]) => input.maxBytes > 0).length;
  }

  async function connect(): Promise<void> {
    await outbox(0).open(ORG_ID);
  }

  beforeEach(async () => {
    bed = await bootDocuments();
    folder = bed.taskFolderOf(SLUG);
    await bed.module
      .get(PreferenceService)
      .attachOrganisation({ orgId: ORG_ID, owner: OWNER });
    await bed.createTask({ index: 1, title: "Fix the login", orgId: ORG_ID });
    write("task.md", "# Fix the login");
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("writes nothing while the app works solo", async () => {
    write("plan.md", "# Plan");

    await bed.shareable.scan(TASK_ID);

    expect(await rows()).toEqual([]);
  });

  it("writes nothing for a picked up task, whose task folder holds another member's copies", async () => {
    await connect();
    const repo = await bed.addRepo({ root: "/code/other" });
    await bed.module.get(TaskService).pickUp({
      taskId: PICKED_UP_ID,
      repoId: repo.id,
      orgId: ORG_ID,
      memberId: OWNER,
      memberName: "Grace",
      title: "Their plan",
      taskFolder: null,
      memberTaskState: "on",
      lockedCopies: () => Promise.resolve(null),
    });
    bed.disk.writeFile({
      path: `${bed.taskFolderOf("their-plan")}/plan.md`,
      content: "# Their plan",
      at: EARLIER,
    });

    await bed.shareable.scan(PICKED_UP_ID);

    expect(
      await bed.module
        .get<DocumentRepositoryPort>(DOCUMENT_REPOSITORY)
        .findByTask(PICKED_UP_ID),
    ).toEqual([]);
  });

  it("writes a row per Markdown and HTML file and queues it", async () => {
    await connect();
    write("plan.md", "# Plan");
    write("report.html", "<p>Report</p>");
    write("notes.txt", "notes");

    await bed.shareable.scan(TASK_ID);

    expect(await live()).toEqual({
      "task.md": hashOf("# Fix the login"),
      "plan.md": hashOf("# Plan"),
      "report.html": hashOf("<p>Report</p>"),
    });
    const entries = await queued();
    expect(entries).toHaveLength(3);
    expect(entries[0]?.args).toMatchObject({ visibility: "organization" });
  });

  it("writes one row per file when two scans of a task run at once", async () => {
    await connect();
    write("plan.md", "# Plan");

    await Promise.all([
      bed.shareable.scan(TASK_ID),
      bed.shareable.scan(TASK_ID),
    ]);

    expect(
      (await rows())
        .map(({ path }) => path.split("/").at(-1) ?? "")
        .toSorted((a, b) => a.localeCompare(b)),
    ).toEqual(["plan.md", "task.md"]);
  });

  it("writes one row per file when the inventory meets a scan of the same task", async () => {
    await connect();

    await Promise.all([
      bed.shareable.scan(TASK_ID),
      bed.shareable.inventory({ orgId: ORG_ID, since: null }),
    ]);

    expect((await rows()).map(({ path }) => path.split("/").at(-1))).toEqual([
      "task.md",
    ]);
  });

  it("finishes the scan a new task started before the app closes", async () => {
    await connect();
    const scans = bed.module.get(DocumentScanService);
    const rescan = scans.rescan.bind(scans);
    const started: Promise<void>[] = [];
    vi.spyOn(scans, "rescan").mockImplementation((taskId) => {
      const scanned = rescan(taskId);
      started.push(scanned);
      return scanned;
    });
    await bed.createTask({ index: 2, title: "Fix the logout" });

    await bed.module.close();
    await Promise.all(started);

    expect(started).toHaveLength(1);
    expect(bed.logger.messages("error")).toEqual([]);
  });

  it("does not read again a file whose stamp did not move", async () => {
    await connect();
    write("plan.md", "# Plan");
    await bed.shareable.scan(TASK_ID);
    vi.spyOn(bed.disk, "readFile");

    await bed.shareable.scan(TASK_ID);

    expect(contentReads()).toBe(0);
  });

  it("refuses a file that is not text, once", async () => {
    await connect();
    bed.disk.writeBytes({
      path: `${folder}/binary.md`,
      bytes: new Uint8Array([35, 0, 1]),
      at: EARLIER,
    });

    await bed.shareable.scan(TASK_ID);
    vi.spyOn(bed.disk, "readFile");
    await bed.shareable.scan(TASK_ID);

    expect(Object.keys(await live())).toEqual(["task.md"]);
    expect(contentReads()).toBe(0);
  });

  it("keeps the row of a rewritten file and queues a new revision", async () => {
    await connect();
    write("plan.md", "# Plan");
    await bed.shareable.scan(TASK_ID);
    const [before] = (await rows()).filter(({ path }) =>
      path.endsWith("plan.md"),
    );

    rewrite("plan.md", "# Plan, again");
    await bed.shareable.scan(TASK_ID);

    const [after] = (await rows()).filter(({ path }) =>
      path.endsWith("plan.md"),
    );
    expect(after?.id).toBe(before?.id);
    expect(after?.contentHash).toBe(hashOf("# Plan, again"));
    const entry = (await queued()).find(({ args }) => args.id === after?.id);
    expect(entry?.revision).toBe(2);
  });

  it("deletes softly a file that left, and takes its row back when it returns", async () => {
    await connect();
    write("plan.md", "# Plan");
    await bed.shareable.scan(TASK_ID);
    const [first] = (await rows()).filter(({ path }) =>
      path.endsWith("plan.md"),
    );

    bed.disk.files.delete(`${folder}/plan.md`);
    await bed.shareable.scan(TASK_ID);
    const gone = (await rows()).find(({ id }) => id === first?.id);
    rewrite("plan.md", "# Plan");
    await bed.shareable.scan(TASK_ID);

    expect(gone?.deleted).toBe(true);
    expect(await live()).toHaveProperty("plan.md", hashOf("# Plan"));
    expect(
      (await rows()).filter(({ path }) => path.endsWith("plan.md")),
    ).toEqual([expect.objectContaining({ id: first?.id, deleted: false })]);
  });

  it("takes a vanished task folder for nothing, not for deleted files", async () => {
    await connect();
    write("plan.md", "# Plan");
    await bed.shareable.scan(TASK_ID);

    bed.disk.dropFolder(bed.worktreeOf(SLUG));
    await bed.shareable.scan(TASK_ID);

    expect(Object.keys(await live()).toSorted()).toEqual([
      "plan.md",
      "task.md",
    ]);
  });

  it("takes a vanished task folder inside its worktree for nothing", async () => {
    await connect();
    write("plan.md", "# Plan");
    await bed.shareable.scan(TASK_ID);

    bed.disk.dropFolder(folder);
    await bed.shareable.scan(TASK_ID);

    expect(Object.keys(await live()).toSorted()).toEqual([
      "plan.md",
      "task.md",
    ]);
  });

  it("deletes softly every row of a task folder that is still there but empty", async () => {
    await connect();
    write("plan.md", "# Plan");
    await bed.shareable.scan(TASK_ID);

    bed.disk.files.delete(`${folder}/plan.md`);
    bed.disk.files.delete(`${folder}/task.md`);
    bed.disk.makeFolder(folder);
    await bed.shareable.scan(TASK_ID);

    expect(await live()).toEqual({});
    expect((await rows()).map(({ deleted }) => deleted)).toEqual([true, true]);
  });

  it("counts every shareable document at the inventory, without queueing them", async () => {
    await connect();
    write("plan.md", "# Plan");

    const total = await bed.shareable.inventory({
      orgId: ORG_ID,
      since: null,
    });

    expect(total).toBe(2);
    expect(await queued()).toEqual([]);
    expect(
      await outbox(1).uploadPage({
        orgId: ORG_ID,
        since: null,
        after: null,
        limit: 20,
      }),
    ).toHaveLength(2);
  });
});
