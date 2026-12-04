import { setTimeout as delay } from "node:timers/promises";

import { AddDocumentCommand } from "@repo/core/modules/document/commands/add-document/add-document.command";
import { DismissDocumentOfferCommand } from "@repo/core/modules/document/commands/dismiss-document-offer/dismiss-document-offer.command";
import {
  OUTSIDE_DOCUMENT_REPOSITORY,
  type OutsideDocumentRepositoryPort,
} from "@repo/core/modules/document/database/outside-document/outside-document.repository.port";
import type { DocumentListChangeResponseDto } from "@repo/core/modules/document/document.service";
import { OutsideDocumentAggregate } from "@repo/core/modules/document/domain/outside-document/outside-document.aggregate";
import type { WorktreeFileListResponseDto } from "@repo/core/modules/document/queries/list-worktree-files/list-worktree-files.response.dto";
import { OutsideDocumentService } from "@repo/core/modules/document/services/outside-document/outside-document.service";
import { SessionFileWrittenEvent } from "@repo/core/modules/session/domain/session/session-file-written.event";
import { SessionReplyEndedEvent } from "@repo/core/modules/session/domain/session/session-reply-ended.event";
import { TaskService } from "@repo/core/modules/task/task.service";
import { WorktreeReadyEvent } from "@repo/core/modules/worktree/domain/worktree/worktree-ready.event";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootDocuments,
  type DocumentBed,
  documentTaskId,
} from "@repo/core/test-utils/document-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = documentTaskId(1);
const SLUG = "fix-the-login";
const QUIET_MS = 30;
const PLAN_AT = new Date("2026-11-01T08:00:00.000Z");
const REVIEW_AT = new Date("2026-11-01T09:00:00.000Z");

type Changes = AsyncIterator<DocumentListChangeResponseDto>;

async function take(changes: Changes): Promise<DocumentListChangeResponseDto> {
  const { done, value } = await changes.next();
  if (done === true) {
    throw new Error("the stream ended");
  }
  return value;
}

function namesOf(change: DocumentListChangeResponseDto): string[] {
  return change.documents.map((document) => document.name);
}

describe("DocumentService", () => {
  let bed: DocumentBed;
  let folder: string;
  let controller: AbortController;

  function open(after = 0, signal = controller.signal): Changes {
    const stream = bed.documents.watchList(
      { taskId: TASK_ID, after },
      { signal },
    );
    return stream[Symbol.asyncIterator]();
  }

  function write(name: string): void {
    bed.disk.writeFile({ path: `${folder}/${name}`, content: `# ${name}` });
    bed.watcher.write(`${folder}/${name}`);
  }

  beforeEach(async () => {
    bed = await bootDocuments();
    folder = bed.taskFolderOf(SLUG);
    controller = new AbortController();
  });

  afterEach(async () => {
    controller.abort();
    await bed.module.close();
  });

  it("sends the whole list first to a stream that starts from 0, then each list that changed", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    const changes = open();

    const first = await take(changes);
    write("plan.md");
    const second = await take(changes);

    expect(namesOf(first)).toEqual(["task.md"]);
    expect(first.next).toBeGreaterThan(0);
    expect(namesOf(second)).toEqual(["task.md", "plan.md"]);
    expect(second.next).toBeGreaterThan(first.next);
    expect(bed.watcher.watched).toEqual([folder]);
  });

  it("sends nothing when a rescan finds the same list, and nothing to a stream already at the last cursor", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    const changes = open();
    const first = await take(changes);
    const caughtUp = open(first.next);
    const waiting = take(caughtUp);

    await bed.documents.rescan(TASK_ID);
    bed.watcher.write(`${folder}/task.md`);
    write("plan.md");

    expect(namesOf(await take(changes))).toEqual(["task.md", "plan.md"]);
    expect(namesOf(await waiting)).toEqual(["task.md", "plan.md"]);
  });

  it("rescans the folder once for many changes that come while it reads", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    const changes = open();
    await changes.next();
    const reads = vi.spyOn(bed.module.get(WorktreeService), "readTaskFolder");

    for (const name of ["a.md", "b.md", "c.md", "d.md"]) {
      write(name);
    }

    await vi.waitFor(() => {
      expect(reads).toHaveBeenCalledTimes(2);
    });
    expect(namesOf(await take(changes))).toHaveLength(5);
    expect(reads).toHaveBeenCalledTimes(2);
  });

  it("rescans the folder and watches it again once when the watch is lost", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    const changes = open();
    await changes.next();
    bed.disk.writeFile({ path: `${folder}/plan.md`, content: "# Plan" });

    bed.watcher.emit(folder, "lost");

    expect(namesOf(await take(changes))).toEqual(["task.md", "plan.md"]);
    expect(bed.watcher.started.map((watch) => watch.stopped)).toEqual([
      true,
      false,
    ]);
    expect(bed.watcher.watched).toEqual([folder]);
  });

  it("keeps no watch it could not make, and makes it on the next rescan", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    bed.watcher.absent.add(folder);
    const changes = open();
    await changes.next();

    expect(bed.watcher.watched).toEqual([]);

    bed.watcher.absent.delete(folder);
    await bed.documents.rescan(TASK_ID);

    expect(bed.watcher.watched).toEqual([folder]);
  });

  it("stops watching a task turned off, keeps its stream open, and watches again when it is turned on", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    const changes = open();
    await changes.next();

    await bed.turnTask({ index: 1, state: "off" });
    await vi.waitFor(() => {
      expect(bed.watcher.watched).toEqual([]);
    });
    await bed.turnTask({ index: 1, state: "on" });
    await vi.waitFor(() => {
      expect(bed.watcher.watched).toEqual([folder]);
    });
    write("plan.md");

    expect(namesOf(await take(changes))).toEqual(["task.md", "plan.md"]);
  });

  it("watches the task folder of a stream opened before the worktree was ready", async () => {
    const changes = open();
    const empty = await take(changes);

    await bed.createTask({ index: 1, title: "Fix the login" });

    expect(namesOf(empty)).toEqual([]);
    expect(namesOf(await take(changes))).toEqual(["task.md"]);
    expect(bed.watcher.watched).toEqual([folder]);
  });

  it("ends a stream as soon as its viewer leaves, and stops the watch when the last one leaves", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    const other = new AbortController();
    const first = open();
    const second = open(0, other.signal);
    await first.next();
    await second.next();
    expect(bed.watcher.started).toHaveLength(1);

    const leaving = first.next();
    controller.abort();

    await expect(leaving).resolves.toEqual({ done: true, value: undefined });
    expect(bed.watcher.watched).toEqual([folder]);

    const last = second.next();
    other.abort();

    await expect(last).resolves.toEqual({ done: true, value: undefined });
    expect(bed.watcher.watched).toEqual([]);
  });

  it("watches again a folder lost before its watch was known", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    const release = bed.watcher.hold("watch");
    const changes = open();
    const first = changes.next();
    await vi.waitFor(() => {
      expect(bed.watcher.started).toHaveLength(1);
    });

    bed.watcher.emit(folder, "lost");
    release();
    await first;

    await vi.waitFor(() => {
      expect(bed.watcher.calls).toEqual(["watch", "stop", "stopped", "watch"]);
    });
    expect(bed.watcher.watched).toEqual([folder]);
  });

  it("waits for a lost watch to stop before a rescan watches the folder again", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    const changes = open();
    await changes.next();
    const release = bed.watcher.hold("stop");

    bed.watcher.emit(folder, "lost");
    const rescanned = bed.documents.rescan(TASK_ID);
    await delay(QUIET_MS);
    release();
    await rescanned;

    await vi.waitFor(() => {
      expect(bed.watcher.calls).toEqual(["watch", "stop", "stopped", "watch"]);
    });
    expect(bed.watcher.watched).toEqual([folder]);
  });

  it("waits for the watch of a task turned off to stop before it is turned on again", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    const changes = open();
    await changes.next();
    const release = bed.watcher.hold("stop");

    await bed.turnTask({ index: 1, state: "off" });
    await bed.turnTask({ index: 1, state: "on" });
    await delay(QUIET_MS);
    release();

    await vi.waitFor(() => {
      expect(bed.watcher.calls).toEqual(["watch", "stop", "stopped", "watch"]);
    });
    expect(bed.watcher.watched).toEqual([folder]);
  });

  it("waits for the watch the last viewer left to stop before a new viewer watches the folder", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    const first = open();
    await first.next();
    const release = bed.watcher.hold("stop");

    const leaving = first.next();
    controller.abort();
    await vi.waitFor(() => {
      expect(bed.watcher.calls).toContain("stop");
    });
    const other = new AbortController();
    const second = open(0, other.signal);
    const received = take(second);
    await delay(QUIET_MS);
    release();

    await expect(leaving).resolves.toEqual({ done: true, value: undefined });
    expect(namesOf(await received)).toEqual(["task.md"]);
    await vi.waitFor(() => {
      expect(bed.watcher.calls).toEqual(["watch", "stop", "stopped", "watch"]);
    });
    expect(bed.watcher.watched).toEqual([folder]);
    other.abort();
  });

  it("keeps no watch made for a task turned off while it was being made", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    const release = bed.watcher.hold("watch");
    const changes = open();
    const first = changes.next();
    await vi.waitFor(() => {
      expect(bed.watcher.started).toHaveLength(1);
    });

    await bed.turnTask({ index: 1, state: "off" });
    release();

    await vi.waitFor(() => {
      expect(bed.watcher.calls).toEqual(["watch", "stop", "stopped"]);
    });
    expect(bed.watcher.watched).toEqual([]);
    controller.abort();
    await expect(first).resolves.toEqual({ done: true, value: undefined });
  });

  it("watches again a task turned off then on while its watch was being made", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    const release = bed.watcher.hold("watch");
    const changes = open();
    const first = changes.next();
    await vi.waitFor(() => {
      expect(bed.watcher.started).toHaveLength(1);
    });

    await bed.turnTask({ index: 1, state: "off" });
    await bed.turnTask({ index: 1, state: "on" });
    await delay(QUIET_MS);
    release();

    await vi.waitFor(() => {
      expect(bed.watcher.calls).toEqual(["watch", "stop", "stopped", "watch"]);
    });
    expect(bed.watcher.watched).toEqual([folder]);
    expect(namesOf((await first).value ?? { documents: [], next: 0 })).toEqual([
      "task.md",
    ]);
  });

  it("keeps no watch made for a viewer that left while it was being made", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    const release = bed.watcher.hold("watch");
    const changes = open();
    const first = changes.next();
    await vi.waitFor(() => {
      expect(bed.watcher.started).toHaveLength(1);
    });

    controller.abort();
    release();

    await expect(first).resolves.toEqual({ done: true, value: undefined });
    await vi.waitFor(() => {
      expect(bed.watcher.calls).toEqual(["watch", "stop", "stopped"]);
    });
    expect(bed.watcher.watched).toEqual([]);
  });

  it("neither watches, rescans nor sends anything for a task turned off", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    const changes = open();
    await changes.next();
    await bed.turnTask({ index: 1, state: "off" });
    await vi.waitFor(() => {
      expect(bed.watcher.watched).toEqual([]);
    });

    bed.disk.writeFile({
      path: `${folder}/plan.md`,
      content: "# Plan",
      at: PLAN_AT,
    });
    await bed.documents.rescan(TASK_ID);
    bed.events.publish(
      new WorktreeReadyEvent(TASK_ID, "/code/platform", folder),
    );
    await bed.settled();
    bed.disk.writeFile({
      path: `${folder}/review.md`,
      content: "# Review",
      at: REVIEW_AT,
    });
    await bed.turnTask({ index: 1, state: "on" });

    expect(namesOf(await take(changes))).toEqual([
      "task.md",
      "review.md",
      "plan.md",
    ]);
    expect(bed.watcher.calls).toEqual(["watch", "stop", "stopped", "watch"]);
  });

  it("logs a watch it could not make and still sends the list", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    bed.watcher.breakDown(true);

    expect(namesOf(await take(open()))).toEqual(["task.md"]);
    expect(bed.logger.messages("error")).toContain(
      "the folder of a task could not be watched",
    );
  });

  it("logs a rescan that failed and sends the list on the next one", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    const changes = open();
    await changes.next();
    bed.disk.failReads(true);

    await bed.documents.rescan(TASK_ID);
    bed.disk.failReads(false);
    write("plan.md");

    expect(bed.logger.messages("error")).toContain(
      "the documents of a task could not be read",
    );
    expect(namesOf(await take(changes))).toEqual(["task.md", "plan.md"]);
  });

  it("logs a task whose state could not be read, and neither watches nor rescans it", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    vi.spyOn(bed.module.get(TaskService), "stateOf").mockRejectedValue(
      new Error("database locked"),
    );

    await bed.documents.rescan(TASK_ID);
    const changes = open();
    await delay(QUIET_MS);

    expect(bed.watcher.calls).toEqual([]);
    expect(bed.files.calls).toEqual([]);
    expect(bed.logger.messages("error")).toContain(
      "the state of a task could not be read",
    );
    controller.abort();
    await expect(changes.next()).resolves.toEqual({
      done: true,
      value: undefined,
    });
  });

  it("logs a watch that failed to stop", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    await open().next();
    bed.watcher.breakDown(true);

    await bed.turnTask({ index: 1, state: "off" });

    await vi.waitFor(() => {
      expect(bed.logger.messages("error")).toContain(
        "the watch of a task folder could not be stopped",
      );
    });
  });

  it("ignores what a watch it let go still signals", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    const changes = open();
    await changes.next();
    await bed.turnTask({ index: 1, state: "off" });
    await vi.waitFor(() => {
      expect(bed.watcher.watched).toEqual([]);
    });
    const [letGo] = bed.watcher.started;

    bed.disk.writeFile({
      path: `${folder}/plan.md`,
      content: "# Plan",
      at: PLAN_AT,
    });
    letGo?.input.onSignal("changed");
    letGo?.input.onSignal("lost");
    await bed.settled();
    bed.disk.writeFile({
      path: `${folder}/review.md`,
      content: "# Review",
      at: REVIEW_AT,
    });
    await bed.turnTask({ index: 1, state: "on" });

    expect(namesOf(await take(changes))).toEqual([
      "task.md",
      "review.md",
      "plan.md",
    ]);
    expect(bed.watcher.calls).toEqual(["watch", "stop", "stopped", "watch"]);
  });

  it("watches nothing when a task nobody looks at is turned off or rescanned", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });

    await bed.turnTask({ index: 1, state: "off" });
    await bed.documents.rescan(TASK_ID);

    expect(bed.watcher.calls).toEqual([]);
  });

  it("watches nothing for a task turned off while its folder waited to be watched again", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    const changes = open();
    await changes.next();
    const release = bed.watcher.hold("stop");

    bed.watcher.emit(folder, "lost");
    const rescanned = bed.documents.rescan(TASK_ID);
    await bed.turnTask({ index: 1, state: "off" });
    release();
    await rescanned;

    await vi.waitFor(() => {
      expect(bed.watcher.watched).toEqual([]);
    });
    expect(bed.watcher.calls).toEqual(["watch", "stop", "stopped"]);
  });

  it("ends at once a stream whose viewer left before it started", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    controller.abort();

    await expect(open().next()).resolves.toEqual({
      done: true,
      value: undefined,
    });
    expect(bed.watcher.watched).toEqual([]);
  });

  it("stops the watch of a stream with no signal once its viewer returns", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    const stream = bed.documents.watchList({ taskId: TASK_ID, after: 0 }, {});
    const changes = stream[Symbol.asyncIterator]();
    await changes.next();

    await changes.return?.(undefined);

    expect(bed.watcher.watched).toEqual([]);
  });

  it("stops every watch when the module stops", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    await open().next();

    await bed.module.close();

    expect(bed.watcher.watched).toEqual([]);
  });
});

describe("DocumentService's outside documents", () => {
  const PATH = "docs/rate-limits.md";
  let bed: DocumentBed;
  let controller: AbortController;
  let file: string;

  function open(): Changes {
    const stream = bed.documents.watchList(
      { taskId: TASK_ID, after: 0 },
      { signal: controller.signal },
    );
    return stream[Symbol.asyncIterator]();
  }

  beforeEach(async () => {
    bed = await bootDocuments();
    controller = new AbortController();
    await bed.createTask({ index: 1, title: "Fix the login" });
    file = `${bed.worktreeOf(SLUG)}/${PATH}`;
    bed.disk.writeFile({
      path: file,
      content: "# Rate limits\n\nOne bucket per key.",
      at: new Date("2026-11-01T08:00:00.000Z"),
    });
  });

  afterEach(async () => {
    controller.abort();
    await bed.module.close();
  });

  it("sends an added file at the top of the list, by its path, with no signal from the watch", async () => {
    const changes = open();
    await take(changes);

    await bed.commands.execute(
      new AddDocumentCommand({ taskId: TASK_ID, path: PATH }),
    );
    const change = await take(changes);

    expect(change.documents.map((document) => document.path)).toEqual([
      `.verdikt/tasks/${SLUG}/task.md`,
      PATH,
    ]);
    expect(change.documents[1]).toMatchObject({
      name: PATH,
      kind: "markdown",
      title: "Rate limits",
      excerpt: "One bucket per key.",
      modifiedAt: "2026-11-01T08:00:00.000Z",
      addedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.*Z$/),
      initialPrompt: false,
    });
    expect(change.offers).toEqual([]);
  });

  it("counts the documents of the list and names the added paths to archive, not the offers", async () => {
    await bed.commands.execute(
      new AddDocumentCommand({ taskId: TASK_ID, path: PATH }),
    );
    await bed.module
      .get<symbol, OutsideDocumentRepositoryPort>(OUTSIDE_DOCUMENT_REPOSITORY)
      .save(
        OutsideDocumentAggregate.offer({
          taskId: TASK_ID,
          path: "docs/offered.md",
          at: new Date("2026-11-02T08:00:00.000Z"),
        }),
      );

    await expect(bed.documents.archivable(TASK_ID)).resolves.toEqual({
      count: 2,
      outsidePaths: [PATH],
    });
  });

  it("gives no count when the list cannot be read, and still names the added paths", async () => {
    await bed.commands.execute(
      new AddDocumentCommand({ taskId: TASK_ID, path: PATH }),
    );
    bed.disk.failReads(true);

    await expect(bed.documents.archivable(TASK_ID)).resolves.toEqual({
      count: null,
      outsidePaths: [PATH],
    });
    expect(bed.logger.entries).toContainEqual(
      expect.objectContaining({
        message: "the documents of a task could not be counted",
        fields: expect.objectContaining({ taskId: TASK_ID }),
      }),
    );
  });

  it("leaves out an added file once it is gone from the disk", async () => {
    await bed.commands.execute(
      new AddDocumentCommand({ taskId: TASK_ID, path: PATH }),
    );
    const changes = open();
    expect(namesOf(await take(changes))).toEqual(["task.md", PATH]);

    bed.disk.files.delete(file);
    await bed.documents.rescan(TASK_ID);

    expect(namesOf(await take(changes))).toEqual(["task.md"]);
  });

  it("lists a document of the task folder once, even when a row names it", async () => {
    await bed.module
      .get<symbol, OutsideDocumentRepositoryPort>(OUTSIDE_DOCUMENT_REPOSITORY)
      .save(
        OutsideDocumentAggregate.add({
          taskId: TASK_ID,
          path: `.verdikt/tasks/${SLUG}/task.md`,
          at: new Date("2026-11-02T08:00:00.000Z"),
        }),
      );

    const change = await take(open());

    expect(change.documents).toMatchObject([
      { name: "task.md", addedAt: null },
    ]);
  });

  it("sends a file a session wrote as an offer, not as a document", async () => {
    await bed.module
      .get<symbol, OutsideDocumentRepositoryPort>(OUTSIDE_DOCUMENT_REPOSITORY)
      .save(
        OutsideDocumentAggregate.offer({
          taskId: TASK_ID,
          path: PATH,
          at: new Date("2026-11-02T08:00:00.000Z"),
        }),
      );

    const change = await take(open());

    expect(namesOf(change)).toEqual(["task.md"]);
    expect(change.offers).toEqual([
      { path: PATH, modifiedAt: "2026-11-01T08:00:00.000Z" },
    ]);
  });
});

describe("DocumentService and what a session of the task writes", () => {
  const PATH = "docs/rate-limits.md";
  const SESSION_ID = "0190a3c2-7b1e-7c00-9000-000000000001";
  const WRITTEN_AT = new Date("2026-11-01T08:00:00.000Z");
  let bed: DocumentBed;
  let controller: AbortController;
  let rows: OutsideDocumentRepositoryPort;

  function open(): Changes {
    const stream = bed.documents.watchList(
      { taskId: TASK_ID, after: 0 },
      { signal: controller.signal },
    );
    return stream[Symbol.asyncIterator]();
  }

  function absolute(path: string): string {
    return `${bed.worktreeOf(SLUG)}/${path}`;
  }

  function writeFile(path: string): void {
    bed.disk.writeFile({ path, content: "# Written", at: WRITTEN_AT });
  }

  async function wrote(path: string): Promise<void> {
    const written = vi.spyOn(bed.module.get(OutsideDocumentService), "written");
    bed.events.publish(new SessionFileWrittenEvent(TASK_ID, SESSION_ID, path));
    await vi.waitFor(() => {
      expect(written).toHaveBeenCalled();
    });
    await written.mock.results.at(-1)?.value;
    written.mockRestore();
  }

  async function offeredPaths(): Promise<string[]> {
    const outside = await rows.findByTask(TASK_ID);
    return outside
      .filter((document) => document.state === "offered")
      .map((document) => document.path);
  }

  beforeEach(async () => {
    bed = await bootDocuments();
    controller = new AbortController();
    rows = bed.module.get<symbol, OutsideDocumentRepositoryPort>(
      OUTSIDE_DOCUMENT_REPOSITORY,
    );
    await bed.createTask({ index: 1, title: "Fix the login" });
  });

  afterEach(async () => {
    controller.abort();
    await bed.module.close();
  });

  it("offers a Markdown file of the worktree a session wrote, with no signal from the watch", async () => {
    writeFile(absolute(PATH));
    const changes = open();
    await take(changes);

    await wrote(absolute(PATH));

    expect((await take(changes)).offers).toEqual([
      { path: PATH, modifiedAt: WRITTEN_AT.toISOString() },
    ]);
  });

  it("offers a file in a folder under the task folder, which the list does not read", async () => {
    const nested = `.verdikt/tasks/${SLUG}/notes/plan.md`;
    writeFile(absolute(nested));

    await wrote(absolute(nested));

    await expect(offeredPaths()).resolves.toEqual([nested]);
  });

  it.each([
    ["a file that is not a document", "src/app.ts"],
    ["a document of the task folder", `.verdikt/tasks/${SLUG}/plan.md`],
  ])("offers nothing for %s", async (_case, path) => {
    writeFile(absolute(path));

    await wrote(absolute(path));

    await expect(rows.findByTask(TASK_ID)).resolves.toEqual([]);
  });

  it.each([
    ["outside the worktree", "/elsewhere/notes.md"],
    [
      "in a sibling folder whose name starts like the worktree",
      `/fake/home/Verdikt/worktrees/platform/${SLUG}2/notes.md`,
    ],
  ])("offers nothing for a file %s", async (_case, path) => {
    writeFile(path);

    await wrote(path);

    await expect(rows.findByTask(TASK_ID)).resolves.toEqual([]);
  });

  it("keeps a dismissed offer dismissed when the session writes the file again", async () => {
    writeFile(absolute(PATH));
    await wrote(absolute(PATH));

    await bed.commands.execute(
      new DismissDocumentOfferCommand({ taskId: TASK_ID, path: PATH }),
    );
    await wrote(absolute(PATH));

    await expect(offeredPaths()).resolves.toEqual([]);
    expect((await take(open())).offers).toEqual([]);
  });

  it("keeps an added file added, with when it was last written, when the session writes it again", async () => {
    writeFile(absolute(PATH));
    await bed.commands.execute(
      new AddDocumentCommand({ taskId: TASK_ID, path: PATH }),
    );

    await wrote(absolute(PATH));

    const [row] = await rows.findByTask(TASK_ID);
    expect([row?.state, row?.writtenAt]).toEqual(["added", expect.any(Date)]);
  });

  it("logs a written file it could not offer", async () => {
    writeFile(absolute(PATH));
    vi.spyOn(rows, "findByTask").mockRejectedValue(new Error("disk full"));

    bed.events.publish(
      new SessionFileWrittenEvent(TASK_ID, SESSION_ID, absolute(PATH)),
    );

    await vi.waitFor(() => {
      expect(bed.logger.messages("error")).toContain(
        "a file a session wrote could not be offered",
      );
    });
  });

  it("reads the task folder again when a reply ends, so a file the watch missed is listed", async () => {
    const changes = open();
    expect(namesOf(await take(changes))).toEqual(["task.md"]);
    writeFile(`${bed.taskFolderOf(SLUG)}/plan.md`);

    bed.events.publish(
      new SessionReplyEndedEvent(TASK_ID, SESSION_ID, null, null, null, null),
    );

    expect(namesOf(await take(changes))).toEqual(["task.md", "plan.md"]);
  });

  it("reads nothing when a reply of a task turned off ends", async () => {
    const changes = open();
    await take(changes);
    await bed.turnTask({ index: 1, state: "off" });
    const reads = vi.spyOn(bed.module.get(WorktreeService), "readTaskFolder");
    const stateRead = vi.spyOn(bed.module.get(TaskService), "stateOf");

    bed.events.publish(
      new SessionReplyEndedEvent(TASK_ID, SESSION_ID, null, null, null, null),
    );

    await vi.waitFor(() => {
      expect(stateRead).toHaveBeenCalled();
    });
    await stateRead.mock.results.at(-1)?.value;
    await bed.settled();
    expect(reads).not.toHaveBeenCalled();
  });
});

describe("DocumentService's worktree files", () => {
  let bed: DocumentBed;
  let controller: AbortController;

  type FileChanges = AsyncIterator<WorktreeFileListResponseDto>;

  function openFiles(after = 0): FileChanges {
    const stream = bed.documents.watchFiles(
      { taskId: TASK_ID, after },
      { signal: controller.signal },
    );
    return stream[Symbol.asyncIterator]();
  }

  async function next(
    changes: FileChanges,
  ): Promise<WorktreeFileListResponseDto> {
    const { done, value } = await changes.next();
    if (done === true) {
      throw new Error("the stream ended");
    }
    return value;
  }

  beforeEach(async () => {
    bed = await bootDocuments();
    controller = new AbortController();
  });

  afterEach(async () => {
    controller.abort();
    await bed.module.close();
  });

  it("sends the list once scanned, then a list that changed on a rescan, and nothing for the same one", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    bed.files.plant(bed.worktreeOf(SLUG), ["a.ts"]);
    const changes = openFiles();

    const first = await next(changes);
    await bed.documents.rescan(TASK_ID);
    bed.files.plant(bed.worktreeOf(SLUG), ["a.ts", "b.ts"]);
    await bed.documents.rescan(TASK_ID);
    const second = await next(changes);

    expect(first).toEqual({
      files: ["a.ts"],
      truncated: false,
      next: first.next,
    });
    expect(second.files).toEqual(["a.ts", "b.ts"]);
    expect(second.next).toBeGreaterThan(first.next);
    expect(bed.files.calls).toHaveLength(3);
  });

  it("scans the files again when the task folder signals a change", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    bed.files.plant(bed.worktreeOf(SLUG), ["a.ts"]);
    const documents = bed.documents.watchList(
      { taskId: TASK_ID, after: 0 },
      { signal: controller.signal },
    );
    await documents[Symbol.asyncIterator]().next();
    const changes = openFiles();
    await next(changes);

    bed.files.plant(bed.worktreeOf(SLUG), [
      "a.ts",
      ".verdikt/tasks/fix-the-login/plan.md",
    ]);
    bed.disk.writeFile({
      path: `${bed.taskFolderOf(SLUG)}/plan.md`,
      content: "# Plan",
    });
    bed.watcher.write(`${bed.taskFolderOf(SLUG)}/plan.md`);

    expect((await next(changes)).files).toEqual([
      ".verdikt/tasks/fix-the-login/plan.md",
      "a.ts",
    ]);
  });

  it("sends the list of a worktree that became ready after the stream opened", async () => {
    const changes = openFiles();
    const waiting = next(changes);
    bed.files.answer(TASK_ID, { files: ["a.ts"], truncated: true });

    await bed.createTask({ index: 1, title: "Fix the login" });

    await expect(waiting).resolves.toMatchObject({
      files: ["a.ts"],
      truncated: true,
    });
  });

  it("keeps the stream of a task turned off open, and sends the list again once it is on", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    bed.files.plant(bed.worktreeOf(SLUG), ["a.ts"]);
    const changes = openFiles();
    const first = await next(changes);

    await bed.turnTask({ index: 1, state: "off" });
    await bed.turnTask({ index: 1, state: "on" });
    const again = await next(changes);

    expect(again.files).toEqual(["a.ts"]);
    expect(again.next).toBeGreaterThan(first.next);
  });

  it("neither scans nor sends the list to a stream opened on a task turned off, until it is on", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    bed.files.plant(bed.worktreeOf(SLUG), ["a.ts"]);
    await bed.turnTask({ index: 1, state: "off" });
    const changes = openFiles();
    const waiting = next(changes);

    await bed.documents.rescan(TASK_ID);
    bed.events.publish(
      new WorktreeReadyEvent(TASK_ID, "/code/platform", bed.worktreeOf(SLUG)),
    );
    await bed.settled();
    expect(bed.files.calls).toEqual([]);
    await bed.turnTask({ index: 1, state: "on" });

    expect((await waiting).files).toEqual(["a.ts"]);
  });

  it("ends the stream as soon as its viewer leaves", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    bed.files.plant(bed.worktreeOf(SLUG), ["a.ts"]);
    const changes = openFiles();
    await next(changes);

    const leaving = changes.next();
    controller.abort();

    await expect(leaving).resolves.toEqual({ done: true, value: undefined });
  });
});
