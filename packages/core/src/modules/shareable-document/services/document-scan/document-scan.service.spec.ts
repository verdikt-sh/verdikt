import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

import { ofType } from "@nestjs/cqrs";
import type { SyncOutbox } from "@repo/core/libs/sync/sync-outbox";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import {
  DOCUMENT_REPOSITORY,
  type DocumentRepositoryPort,
} from "@repo/core/modules/shareable-document/database/document/document.repository.port";
import { DocumentSavedEvent } from "@repo/core/modules/shareable-document/domain/document/document-saved.event";
import { DocumentFilesService } from "@repo/core/modules/shareable-document/services/document-files/document-files.service";
import { DocumentScanService } from "@repo/core/modules/shareable-document/services/document-scan/document-scan.service";
import { DocumentSharingService } from "@repo/core/modules/shareable-document/services/document-sharing/document-sharing.service";
import { DocumentSourceService } from "@repo/core/modules/shareable-document/services/document-source/document-source.service";
import type { DocumentSaveArgs } from "@repo/core/modules/shareable-document/shareable-document.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  bootDocuments,
  type DocumentBed,
  documentTaskId,
} from "@repo/core/test-utils/document-testing";
import { queriesOn } from "@repo/core/test-utils/query-count";
import { keepRulesFresh } from "@repo/core/test-utils/sending-testing";
import {
  DEFAULT_DOCUMENT_SETTINGS,
  type DocumentSettings,
} from "@repo/server-contract/document-path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = documentTaskId(1);
const SLUG = "fix-the-login";
const ORG_ID = "0190a3c2-7b1e-7c00-8000-00000000a001";
const OTHER_ORG_ID = "0190a3c2-7b1e-7c00-8000-00000000a002";
const OWNER = "0190a3c2-7b1e-7c00-8000-00000000b001";
const PICKED_UP_ID = documentTaskId(9);
const EARLIER = new Date("2026-11-01T10:00:00.000Z");
const LATER = new Date("2026-11-01T11:00:00.000Z");
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x00, 0xff]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff]);
const WITHOUT_PDF: DocumentSettings = {
  keptKinds: ["markdown", "html", "image"],
  maxBytes: 1024,
};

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
    return outbox(0).outboxPage({ orgId: ORG_ID, owner: OWNER }, 100);
  }

  function writeBytes({
    name,
    bytes,
    at = EARLIER,
  }: {
    name: string;
    bytes: Uint8Array;
    at?: Date;
  }): void {
    bed.disk.writeBytes({ path: `${folder}/${name}`, bytes, at });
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
    keepRulesFresh(bed.module);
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
      bed.shareable.inventory({ orgId: ORG_ID, owner: OWNER, since: null }),
    ]);

    expect((await rows()).map(({ path }) => path.split("/").at(-1))).toEqual([
      "task.md",
    ]);
  });

  it("holds a scan asked while the one before it still runs, though an earlier one has ended", async () => {
    await connect();
    const source = bed.module.get(DocumentSourceService);
    const files = source.files.bind(source);
    const second = Promise.withResolvers<void>();
    const reading = vi.spyOn(source, "files").mockImplementation((task) => {
      const asked = reading.mock.calls.length;
      return asked === 2 ? second.promise.then(() => files(task)) : files(task);
    });
    const first = bed.shareable.scan(TASK_ID);
    const held = bed.shareable.scan(TASK_ID);
    await first;
    await vi.waitFor(() => {
      expect(reading).toHaveBeenCalledTimes(2);
    });

    const last = bed.shareable.scan(TASK_ID);
    await delay(20);

    expect(reading).toHaveBeenCalledTimes(2);
    second.resolve();
    await Promise.all([held, last]);
    expect(reading).toHaveBeenCalledTimes(3);
  });

  it("says a task's documents were saved once per scan that wrote one", async () => {
    await connect();
    const saved: string[] = [];
    const following = bed.events
      .pipe(ofType(DocumentSavedEvent))
      .subscribe(({ taskId }) => {
        saved.push(taskId);
      });

    await bed.shareable.scan(TASK_ID);
    expect(saved).toEqual([TASK_ID]);

    await bed.shareable.scan(TASK_ID);
    expect(saved).toEqual([TASK_ID]);
    following.unsubscribe();
  });

  it("sends again the documents it is told to forget, of every task they belong to", async () => {
    await connect();
    await bed.createTask({ index: 2, title: "Fix the logout", orgId: ORG_ID });
    bed.disk.writeFile({
      path: `${bed.taskFolderOf("fix-the-logout")}/plan.md`,
      content: "# Plan",
      at: EARLIER,
    });
    const scanBoth = async (): Promise<void> => {
      await bed.shareable.scan(TASK_ID);
      await bed.shareable.scan(documentTaskId(2));
    };
    await scanBoth();
    const sent = await queued();
    await outbox(0).acknowledge(
      { orgId: ORG_ID, owner: OWNER },
      sent.map(({ args, revision }) => ({ id: args.id, revision })),
    );
    const ids = sent.map(({ args }) => args.id);

    await bed.module.get(DocumentScanService).forget(ids);
    await scanBoth();

    const again = (await queued()).map(({ args }) => args.id);
    expect(new Set(sent.map(({ args }) => args.taskId)).size).toBe(2);
    expect(new Set(again)).toEqual(new Set(ids));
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
      owner: OWNER,
      since: null,
    });

    expect(total).toBe(2);
    expect(await queued()).toEqual([]);
    expect(
      await outbox(1).uploadPage({
        orgId: ORG_ID,
        owner: OWNER,
        since: null,
        after: null,
        limit: 20,
      }),
    ).toHaveLength(2);
  });

  it("shares an image and a PDF the followed settings keep, but not a kind they leave out", async () => {
    await connect();
    await bed.shareable.follow(ORG_ID, DEFAULT_DOCUMENT_SETTINGS);
    writeBytes({ name: "screen.png", bytes: PNG });
    writeBytes({ name: "spec.pdf", bytes: PDF });
    write("data.csv", "a,b");

    await bed.shareable.scan(TASK_ID);

    expect(Object.keys(await live()).toSorted()).toEqual([
      "screen.png",
      "spec.pdf",
      "task.md",
    ]);
  });

  it("holds back a PDF the settings do not keep, and says why", async () => {
    await connect();
    await bed.shareable.follow(ORG_ID, WITHOUT_PDF);
    writeBytes({ name: "spec.pdf", bytes: PDF });
    write("big.md", "x".repeat(2048));

    await bed.shareable.scan(TASK_ID);

    expect(Object.keys(await live())).toEqual(["task.md"]);
    await expect(
      bed.module.get(DocumentSharingService).heldBack(TASK_ID),
    ).resolves.toEqual([
      { name: "big.md", kind: "markdown", notShared: "size", maxBytes: 1024 },
      { name: "spec.pdf", kind: "pdf", notShared: "kind", maxBytes: 1024 },
    ]);
  });

  it("says nothing is held back while the settings of the organisation are not known yet", async () => {
    await connect();
    writeBytes({ name: "spec.pdf", bytes: PDF });

    await expect(
      bed.module.get(DocumentSharingService).heldBack(TASK_ID),
    ).resolves.toEqual([]);
  });

  it("forgets what it held back once the settings change, and shares it at a new scan", async () => {
    await connect();
    await bed.shareable.follow(ORG_ID, WITHOUT_PDF);
    writeBytes({ name: "spec.pdf", bytes: PDF });
    await bed.shareable.scan(TASK_ID);

    await bed.shareable.follow(ORG_ID, DEFAULT_DOCUMENT_SETTINGS);

    expect(Object.keys(await live()).toSorted()).toEqual([
      "spec.pdf",
      "task.md",
    ]);
    await expect(
      bed.module.get(DocumentSharingService).heldBack(TASK_ID),
    ).resolves.toEqual([]);
  });

  it("asks once whose the tasks with a held back file are, and forgets only those of the organisation", async () => {
    await connect();
    await bed.shareable.follow(ORG_ID, WITHOUT_PDF);
    await bed.shareable.follow(OTHER_ORG_ID, WITHOUT_PDF);
    const others = [2, 3, 4, 5].map((index) => ({
      index,
      title: `Task ${String(index)}`,
      orgId: index === 5 ? OTHER_ORG_ID : ORG_ID,
    }));
    for (const task of others) {
      await bed.createTask(task);
    }
    const scan = bed.module.get(DocumentScanService);
    const refused = [1, 2, 3, 4, 5].map((index) => documentTaskId(index));
    for (const taskId of refused) {
      await bed.module
        .get(DocumentFilesService)
        .stamp(taskId, [{ path: "spec.pdf", stamp: "1", state: "refused" }]);
    }
    const rescan = vi.spyOn(scan, "rescan").mockResolvedValue();

    const asked = await queriesOn("task", () =>
      scan.follow(ORG_ID, DEFAULT_DOCUMENT_SETTINGS),
    );

    expect(asked).toHaveLength(2);
    expect(rescan.mock.calls).toEqual(
      refused.slice(0, 4).map((taskId) => [taskId]),
    );
  });

  it("shares a file the new settings keep when they change while the task is scanned", async () => {
    await connect();
    await bed.shareable.follow(ORG_ID, WITHOUT_PDF);
    writeBytes({ name: "spec.pdf", bytes: PDF });
    const reading = Promise.withResolvers<void>();
    const read = Promise.withResolvers<void>();
    const readFile = bed.disk.readFile.bind(bed.disk);
    vi.spyOn(bed.disk, "readFile").mockImplementation(async (input) => {
      if (input.maxBytes > 0) {
        reading.resolve();
        await read.promise;
      }
      return readFile(input);
    });
    const scanned = bed.shareable.scan(TASK_ID);
    await reading.promise;

    await bed.shareable.follow(ORG_ID, DEFAULT_DOCUMENT_SETTINGS);
    read.resolve();
    await scanned;
    await bed.shareable.scan(TASK_ID);

    expect(Object.keys(await live()).toSorted()).toEqual([
      "spec.pdf",
      "task.md",
    ]);
  });

  it("shares a file it held back for its size once the settings raise the limit", async () => {
    await connect();
    await bed.shareable.follow(ORG_ID, WITHOUT_PDF);
    write("big.md", "x".repeat(2048));
    await bed.shareable.scan(TASK_ID);

    await bed.shareable.follow(ORG_ID, { ...WITHOUT_PDF, maxBytes: 4096 });

    expect(Object.keys(await live()).toSorted()).toEqual(["big.md", "task.md"]);
    await expect(
      bed.module.get(DocumentSharingService).heldBack(TASK_ID),
    ).resolves.toEqual([]);
  });

  it("does not scan again when the settings it follows do not change", async () => {
    await connect();
    await bed.shareable.follow(ORG_ID, WITHOUT_PDF);
    writeBytes({ name: "spec.pdf", bytes: PDF });
    await bed.shareable.scan(TASK_ID);
    vi.spyOn(bed.disk, "readFile");

    await bed.shareable.follow(ORG_ID, { ...WITHOUT_PDF });

    expect(bed.disk.readFile).not.toHaveBeenCalled();
  });

  it("does not send again a shared file whose kind the settings no longer keep", async () => {
    await connect();
    await bed.shareable.follow(ORG_ID, DEFAULT_DOCUMENT_SETTINGS);
    writeBytes({ name: "spec.pdf", bytes: PDF });
    await bed.shareable.scan(TASK_ID);
    const [shared] = (await rows()).filter(({ path }) =>
      path.endsWith("spec.pdf"),
    );

    await bed.shareable.follow(ORG_ID, WITHOUT_PDF);
    writeBytes({
      name: "spec.pdf",
      bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
      at: LATER,
    });
    await bed.shareable.scan(TASK_ID);

    const [after] = (await rows()).filter(({ path }) =>
      path.endsWith("spec.pdf"),
    );
    expect(after?.contentHash).toBe(shared?.contentHash);
    const entry = (await queued()).find(({ args }) => args.id === after?.id);
    expect(entry?.revision).toBe(1);
  });

  it("uploads each kind in its own outbox, and only the kinds and sizes the settings keep", async () => {
    await connect();
    await bed.shareable.follow(ORG_ID, DEFAULT_DOCUMENT_SETTINGS);
    writeBytes({ name: "screen.PNG", bytes: PNG });
    writeBytes({ name: "spec.pdf", bytes: PDF });
    write("notes.html", "<p>Notes</p>");
    await bed.shareable.scan(TASK_ID);
    await bed.shareable.follow(ORG_ID, WITHOUT_PDF);

    const names = async (index: number) =>
      (
        await outbox(index).uploadPage({
          orgId: ORG_ID,
          owner: OWNER,
          since: null,
          after: null,
          limit: 20,
        })
      ).map(({ path }) => path.split("/").at(-1));

    expect(bed.shareable.syncOutboxes()).toHaveLength(6);
    await expect(names(1)).resolves.toEqual(["task.md"]);
    await expect(names(2)).resolves.toEqual(["notes.html"]);
    await expect(names(3)).resolves.toEqual(["screen.PNG"]);
    await expect(names(4)).resolves.toEqual([]);
    await expect(names(5)).resolves.toEqual([]);
    await expect(
      outbox(4).uploadCount({ orgId: ORG_ID, owner: OWNER, since: null }),
    ).resolves.toBe(0);
  });
});
