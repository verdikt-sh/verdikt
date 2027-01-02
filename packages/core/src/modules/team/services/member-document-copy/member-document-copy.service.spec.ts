import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { EventBus } from "@nestjs/cqrs";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { CommentService } from "@repo/core/modules/comment/comment.service";
import { CommentThreadSavedEvent } from "@repo/core/modules/comment/domain/comment-thread/comment-thread-saved.event";
import type { SyncMutation } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import { ServerUnreachableException } from "@repo/core/modules/server/domain/server/server.exceptions";
import { DocumentSavedEvent } from "@repo/core/modules/shareable-document/domain/document/document-saved.event";
import { TaskSavedEvent } from "@repo/core/modules/task/domain/task/task-saved.event";
import {
  MEMBER_DOCUMENT_COPIES,
  type MemberDocumentCopiesPort,
} from "@repo/core/modules/team/adapters/member-document-copies/member-document-copies.port";
import { NodeMemberDocumentCopiesAdapter } from "@repo/core/modules/team/adapters/member-document-copies/node-member-document-copies.adapter";
import {
  MEMBER_DOCUMENT_COPY_REPOSITORY,
  type MemberDocumentCopyRepositoryPort,
} from "@repo/core/modules/team/database/member-document-copy/member-document-copy.repository.port";
import { MemberDocumentCopyAggregate } from "@repo/core/modules/team/domain/member-document-copy/member-document-copy.aggregate";
import { BoardService } from "@repo/core/modules/team/services/board/board.service";
import { DueMemberDocumentsService } from "@repo/core/modules/team/services/member-document-copy/due-member-documents.service";
import {
  BACKGROUND_COPIES_AT_ONCE,
  BACKGROUND_COPY_BYTES,
  MemberDocumentCopyService,
} from "@repo/core/modules/team/services/member-document-copy/member-document-copy.service";
import { MemberDocumentReaderService } from "@repo/core/modules/team/services/member-document-reader/member-document-reader.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { CONNECTED_ORGANISATION_ID } from "@repo/core/test-utils/server-testing";
import {
  bootTeam,
  connectTeam,
  pullTheirs,
  shelveTheirDocument,
  TEAM_ORG,
  type TeamBed,
  theirDocument,
  theirTask,
  theirTaskId,
} from "@repo/core/test-utils/team-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ARCHIVED = "2026-11-04T09:00:00.000Z";

const AT = new Date("2026-11-03T09:00:00.000Z");

const OTHER_ORG = "0193f5a0-7c1e-7a00-8000-0000000000ff";

const BYTES = new TextEncoder().encode("# Plan\n");

function pathsOf(...indexes: number[]): string[] {
  return indexes.map((index) => `doc-${String(index)}.md`).toSorted();
}

async function settle(): Promise<void> {
  for (let turn = 0; turn < 50; turn += 1) {
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
  }
}

async function filesUnder(folder: string): Promise<string[]> {
  const entries = await readdir(folder, {
    recursive: true,
    withFileTypes: true,
  });
  return entries.filter((entry) => entry.isFile()).map(({ name }) => name);
}

describe("MemberDocumentCopyService", () => {
  let directory: string;
  let bed: TeamBed;
  let copies: MemberDocumentCopiesPort;
  let copyRows: MemberDocumentCopyRepositoryPort;
  let service: MemberDocumentCopyService;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-member-copies-"));
    bed = await bootTeam({ directory });
    copies = bed.module.get<symbol, MemberDocumentCopiesPort>(
      MEMBER_DOCUMENT_COPIES,
    );
    copyRows = bed.module.get<symbol, MemberDocumentCopyRepositoryPort>(
      MEMBER_DOCUMENT_COPY_REPOSITORY,
    );
    service = bed.module.get(MemberDocumentCopyService);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  async function keep(index: number, orgId = TEAM_ORG): Promise<void> {
    await copies.write(
      { orgId, taskId: theirTaskId(index), file: "plan.md" },
      BYTES,
    );
    await copyRows.save(
      MemberDocumentCopyAggregate.keep({
        orgId,
        taskId: theirTaskId(index),
        path: "plan.md",
        contentHash: "a".repeat(64),
        at: AT,
      }),
    );
  }

  async function keepAt(path: string): Promise<void> {
    await copies.write(
      { orgId: TEAM_ORG, taskId: theirTaskId(1), file: `repo/${path}` },
      BYTES,
    );
    await copyRows.save(
      MemberDocumentCopyAggregate.keep({
        orgId: TEAM_ORG,
        taskId: theirTaskId(1),
        path,
        contentHash: "a".repeat(64),
        at: AT,
      }),
    );
  }

  async function keptTasks(): Promise<string[]> {
    return (await copies.kept()).map(({ taskId }) => taskId).toSorted();
  }

  async function rowTasks(): Promise<string[]> {
    return (await copyRows.findAll()).map(({ taskId }) => taskId);
  }

  it("removes the copies of an archived task, a deleted task and a task gone from the mirror, and keeps a live one", async () => {
    await connectTeam(bed);
    await pullTheirs(bed, {
      tasks: [theirTask(1), theirTask(2), theirTask(3)],
      documents: [theirDocument(1)],
    });
    await keep(1);
    await keep(2);
    await keep(3);
    await keep(4);

    await pullTheirs(bed, {
      tasks: [
        theirTask(2, { archivedAt: ARCHIVED, updatedAt: ARCHIVED }),
        theirTask(3, { deletedAt: ARCHIVED, updatedAt: ARCHIVED }),
      ],
    });
    await service.wake();

    await expect(keptTasks()).resolves.toEqual([theirTaskId(1)]);
    await expect(rowTasks()).resolves.toEqual([theirTaskId(1)]);
  });

  it("removes the folders on the disk that no live task holds, on the first pass only", async () => {
    await copies.write(
      { orgId: OTHER_ORG, taskId: theirTaskId(7), file: "plan.md" },
      BYTES,
    );
    await connectTeam(bed);
    await pullTheirs(bed, { tasks: [theirTask(1)] });
    await copies.write(
      { orgId: TEAM_ORG, taskId: theirTaskId(1), file: "plan.md" },
      BYTES,
    );

    await service.wake();

    await expect(keptTasks()).resolves.toEqual([theirTaskId(1)]);

    await copies.write(
      { orgId: OTHER_ORG, taskId: theirTaskId(8), file: "plan.md" },
      BYTES,
    );
    await service.wake();

    await expect(keptTasks()).resolves.toEqual([
      theirTaskId(1),
      theirTaskId(8),
    ]);
  });

  it("removes the copy of a document removed or renamed in a live task, and keeps the others", async () => {
    await connectTeam(bed);
    await pullTheirs(bed, {
      tasks: [theirTask(1)],
      documents: [
        theirDocument(1, { path: "plan.md" }),
        theirDocument(2, { path: "notes.md" }),
        theirDocument(3, { path: "design.md" }),
      ],
    });
    for (const path of ["plan.md", "notes.md", "design.md"]) {
      await keepAt(path);
    }

    await pullTheirs(bed, {
      tasks: [],
      documents: [
        theirDocument(1, { path: "plan-v2.md", updatedAt: ARCHIVED }),
        theirDocument(2, { deletedAt: ARCHIVED, updatedAt: ARCHIVED }),
      ],
    });
    await service.wake();

    await expect(
      copies.read({
        orgId: TEAM_ORG,
        taskId: theirTaskId(1),
        file: "repo/plan.md",
      }),
    ).resolves.toBeNull();
    await expect(
      copies.read({
        orgId: TEAM_ORG,
        taskId: theirTaskId(1),
        file: "repo/notes.md",
      }),
    ).resolves.toBeNull();
    await expect(
      copies.read({
        orgId: TEAM_ORG,
        taskId: theirTaskId(1),
        file: "repo/design.md",
      }),
    ).resolves.toEqual(BYTES);
    expect((await copyRows.findAll()).map(({ path }) => path)).toEqual([
      "design.md",
    ]);
  });

  it("sweeps the folders on the disk again on the next pass when a removal failed", async () => {
    await copies.write(
      { orgId: OTHER_ORG, taskId: theirTaskId(7), file: "plan.md" },
      BYTES,
    );
    vi.spyOn(copies, "removeTask").mockRejectedValueOnce(
      Object.assign(new Error("permission denied"), { code: "EACCES" }),
    );

    await service.wake();

    await expect(keptTasks()).resolves.toEqual([theirTaskId(7)]);

    await service.wake();

    await expect(keptTasks()).resolves.toEqual([]);
  });

  it("runs one more pass, not one per call, when woken during a pass", async () => {
    await service.wake();
    const { promise: gate, resolve: release } = Promise.withResolvers<void>();
    const find = copyRows.findStale.bind(copyRows);
    const passes = vi
      .spyOn(copyRows, "findStale")
      .mockImplementationOnce(async () => {
        await gate;
        return find();
      });

    const first = service.wake();
    const others = [service.wake(), service.wake(), service.wake()];
    release();
    await Promise.all([first, ...others]);

    expect(passes).toHaveBeenCalledTimes(2);
  });

  it("does not throw when the disk refuses to remove a copy, and leaves its row to the next pass", async () => {
    await connectTeam(bed);
    await service.wake();
    await keep(4);
    vi.spyOn(copies, "removeTask").mockRejectedValue(
      Object.assign(new Error("permission denied"), { code: "EACCES" }),
    );

    await expect(service.wake()).resolves.toBeUndefined();

    await expect(rowTasks()).resolves.toEqual([theirTaskId(4)]);
  });

  it("tidies the copies when the server is reached again", async () => {
    await connectTeam(bed);
    await service.wake();
    await keep(4);
    const passes = vi.spyOn(copyRows, "findStale");

    bed.module
      .get(EventBus)
      .publish(new ServerStateChangedEvent(CONNECTED_ORGANISATION_ID, true));

    await vi.waitFor(async () => {
      await expect(rowTasks()).resolves.toEqual([]);
    });
    expect(passes).toHaveBeenCalled();
  });
});

describe("MemberDocumentCopyService, copying the documents in the background", () => {
  let directory: string;
  let bed: TeamBed;
  let copyRows: MemberDocumentCopyRepositoryPort;
  let service: MemberDocumentCopyService;
  let due: DueMemberDocumentsService;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-member-downloads-"));
    bed = await bootTeam({ directory });
    copyRows = bed.module.get<symbol, MemberDocumentCopyRepositoryPort>(
      MEMBER_DOCUMENT_COPY_REPOSITORY,
    );
    service = bed.module.get(MemberDocumentCopyService);
    due = bed.module.get(DueMemberDocumentsService);
    await connectTeam(bed);
  });

  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  async function shelve(
    count: number,
    change: (index: number) => Record<string, unknown> = () => ({}),
  ): Promise<Record<string, unknown>[]> {
    const shelved: Record<string, unknown>[] = [];
    for (let index = 1; index <= count; index += 1) {
      const document = await shelveTheirDocument(bed, {
        index,
        text: `# Document ${String(index)}\n`,
        path: `doc-${String(index)}.md`,
      });
      shelved.push({ ...document, ...change(index) });
    }
    return shelved;
  }

  async function pull(documents: Record<string, unknown>[]): Promise<void> {
    await pullTheirs(bed, { tasks: [theirTask(1)], documents });
  }

  async function copiedPaths(): Promise<string[]> {
    return (await copyRows.findAll()).map(({ path }) => path).toSorted();
  }

  it("copies every due document, never more than two at once", async () => {
    const documents = await shelve(5);
    const readDocument = bed.server.readDocument.bind(bed.server);
    let inFlight = 0;
    let most = 0;
    const reads = vi
      .spyOn(bed.server, "readDocument")
      .mockImplementation(async (id) => {
        inFlight += 1;
        most = Math.max(most, inFlight);
        try {
          await settle();
          return await readDocument(id);
        } finally {
          inFlight -= 1;
        }
      });

    await pull(documents);
    await service.wake();

    expect(reads).toHaveBeenCalledTimes(5);
    expect(most).toBe(BACKGROUND_COPIES_AT_ONCE);
    await expect(copiedPaths()).resolves.toEqual(pathsOf(1, 2, 3, 4, 5));
  });

  it("starts no copy while a document is read on demand, then copies the others", async () => {
    const documents = await shelve(3);
    const { promise: listed, resolve: list } = Promise.withResolvers<void>();
    const findDue = due.findDue.bind(due);
    vi.spyOn(due, "findDue").mockImplementationOnce(async (options) => {
      await listed;
      return findDue(options);
    });
    await pull(documents);
    const { promise: answered, resolve: answer } =
      Promise.withResolvers<void>();
    const readDocument = bed.server.readDocument.bind(bed.server);
    const reads = vi
      .spyOn(bed.server, "readDocument")
      .mockImplementationOnce(async (id) => {
        await answered;
        return readDocument(id);
      });
    const demand = bed.module
      .get(MemberDocumentReaderService)
      .read({ taskId: theirTaskId(1), path: "doc-1.md" });
    await vi.waitFor(() => {
      expect(reads).toHaveBeenCalledTimes(1);
    });

    list();
    await settle();

    expect(reads).toHaveBeenCalledTimes(1);
    answer();
    await expect(demand).resolves.toMatchObject({ content: "# Document 1\n" });
    await service.wake();
    expect(reads).toHaveBeenCalledTimes(3);
    await expect(copiedPaths()).resolves.toEqual(pathsOf(1, 2, 3));
  });

  it("copies a document again when removing the copy it replaced took its file", async () => {
    const [before] = await shelve(1, () => ({
      path: ".verdikt/tasks/ship/plan.md",
    }));
    const [, after] = await shelve(2, () => ({
      path: ".verdikt/tasks/ship-2/plan.md",
    }));
    if (before === undefined || after === undefined) {
      throw new Error("the documents were not shelved");
    }
    await pull([before]);
    await service.wake();
    await pull([after]);
    await service.wake();

    await pull([{ ...before, deletedAt: ARCHIVED, updatedAt: ARCHIVED }]);
    await service.wake();

    await expect(copiedPaths()).resolves.toEqual([
      ".verdikt/tasks/ship-2/plan.md",
    ]);
    await expect(
      bed.module
        .get<symbol, MemberDocumentCopiesPort>(MEMBER_DOCUMENT_COPIES)
        .read({ orgId: TEAM_ORG, taskId: theirTaskId(1), file: "plan.md" }),
    ).resolves.toEqual(new TextEncoder().encode("# Document 2\n"));
  });

  it("skips a document gone from the server or whose content does not match, and copies the others", async () => {
    const documents = await shelve(3, (index) =>
      index === 3 ? { contentHash: "f".repeat(64) } : {},
    );
    const readDocument = bed.server.readDocument.bind(bed.server);
    vi.spyOn(bed.server, "readDocument").mockImplementation(async (input) =>
      input.id === documents[1]?.id ? null : readDocument(input),
    );

    await pull(documents);
    await service.wake();

    await expect(copiedPaths()).resolves.toEqual(pathsOf(1));
  });

  it("stops the pass and its rerun when the server cannot be reached, and resumes on the next wake", async () => {
    const documents = await shelve(4);
    const { promise: refused, resolve: refuse } = Promise.withResolvers<void>();
    const readDocument = bed.server.readDocument.bind(bed.server);
    const reads = vi
      .spyOn(bed.server, "readDocument")
      .mockImplementation(async (id) => {
        await refused;
        if (reads.mock.calls[0]?.[0] === id) {
          throw new ServerUnreachableException("the server is down");
        }
        return readDocument(id);
      });

    await pull(documents);
    await vi.waitFor(() => {
      expect(reads).toHaveBeenCalledTimes(BACKGROUND_COPIES_AT_ONCE);
    });
    const rerun = service.wake();
    refuse();
    await rerun;
    await settle();

    expect(reads).toHaveBeenCalledTimes(BACKGROUND_COPIES_AT_ONCE);

    reads.mockImplementation(readDocument);
    await service.wake();

    await expect(copiedPaths()).resolves.toEqual(pathsOf(1, 2, 3, 4));
  });

  it("still removes the copies of a task archived while the server could not be reached, without asking it anything", async () => {
    const documents = await shelve(3);
    const copies = bed.module.get<symbol, MemberDocumentCopiesPort>(
      MEMBER_DOCUMENT_COPIES,
    );
    await pullTheirs(bed, {
      tasks: [theirTask(2)],
      documents: [
        theirDocument(9, {
          taskId: theirTaskId(2),
          contentHash: "a".repeat(64),
        }),
      ],
    });
    await copies.write(
      { orgId: TEAM_ORG, taskId: theirTaskId(2), file: "plan.md" },
      BYTES,
    );
    await copyRows.save(
      MemberDocumentCopyAggregate.keep({
        orgId: TEAM_ORG,
        taskId: theirTaskId(2),
        path: "plan.md",
        contentHash: "a".repeat(64),
        at: AT,
      }),
    );
    await service.wake();
    const { promise: refused, resolve: refuse } = Promise.withResolvers<void>();
    const reads = vi
      .spyOn(bed.server, "readDocument")
      .mockImplementation(async () => {
        await refused;
        throw new ServerUnreachableException("the server is down");
      });

    await pull(documents);
    await vi.waitFor(() => {
      expect(reads).toHaveBeenCalledTimes(BACKGROUND_COPIES_AT_ONCE);
    });
    await pullTheirs(bed, {
      tasks: [theirTask(2, { archivedAt: ARCHIVED, updatedAt: ARCHIVED })],
    });
    refuse();

    await vi.waitFor(async () => {
      await expect(copies.kept()).resolves.toEqual([]);
    });
    await settle();
    await expect(copyRows.findAll()).resolves.toEqual([]);
    expect(reads).toHaveBeenCalledTimes(BACKGROUND_COPIES_AT_ONCE);
  });

  async function pullInto(orgId: string, index: number): Promise<void> {
    const [document] = await shelve(1);
    const taskId = theirTaskId(index);
    const id = `0193f5a0-7c1e-7d00-8000-${String(index).padStart(12, "0")}`;
    const applied = await bed.team.applyRemote({
      orgId,
      tasks: [theirTask(index)],
      documents: [{ ...document, id, taskId }],
    });
    bed.team.touched([...applied.touched]);
  }

  function serversOf(away: Set<string>): string[] {
    const asked: string[] = [];
    vi.spyOn(bed.server, "readDocument").mockImplementation(({ orgId }) => {
      asked.push(orgId);
      return away.has(orgId)
        ? Promise.reject(new ServerUnreachableException("the server is down"))
        : Promise.resolve({
            kind: "markdown",
            bytes: new TextEncoder().encode("# Document 1\n"),
          });
    });
    return asked;
  }

  it.each([
    { pulled: "first", gone: TEAM_ORG, there: OTHER_ORG },
    { pulled: "last", gone: OTHER_ORG, there: TEAM_ORG },
  ])(
    "goes on copying the documents of an organisation while the server of the one pulled $pulled is away, then copies those of both",
    async ({ gone, there }) => {
      const away = new Set([gone]);
      const asked = serversOf(away);
      for (const index of [11, 12, 13]) {
        await pullInto(TEAM_ORG, index);
        await pullInto(OTHER_ORG, index + 10);
      }
      await service.wake();
      asked.length = 0;

      await service.wake();
      await service.run();

      const copied = await copyRows.findAll();
      expect(copied.map(({ orgId }) => orgId)).toEqual([there, there, there]);
      expect(asked.length).toBeLessThanOrEqual(BACKGROUND_COPIES_AT_ONCE);
      expect(new Set(asked)).toEqual(new Set([gone]));

      away.clear();
      await service.wake();

      await expect(copyRows.findAll()).resolves.toHaveLength(6);
    },
  );

  it("stops copying when this device cannot write a copy, logs it once per refused write, and resumes on the next wake", async () => {
    const documents = await shelve(4);
    const copies = bed.module.get<symbol, MemberDocumentCopiesPort>(
      MEMBER_DOCUMENT_COPIES,
    );
    const writes = vi
      .spyOn(copies, "write")
      .mockRejectedValue(
        Object.assign(new Error("no space left on device"), { code: "ENOSPC" }),
      );
    const reads = vi.spyOn(bed.server, "readDocument");

    await pull(documents);
    await service.wake();

    expect(writes).toHaveBeenCalled();
    expect(reads.mock.calls.length).toBeLessThanOrEqual(
      BACKGROUND_COPIES_AT_ONCE,
    );
    expect(
      bed.logger
        .messages("warn")
        .filter(
          (message) =>
            message === "a member document could not be copied to this device",
        ),
    ).toHaveLength(writes.mock.calls.length);
    await expect(copiedPaths()).resolves.toEqual([]);

    writes.mockRestore();
    await service.wake();

    await expect(copiedPaths()).resolves.toEqual(pathsOf(1, 2, 3, 4));
  });

  it("skips a document the server refuses for another reason, and copies the others", async () => {
    const documents = await shelve(2);
    const readDocument = bed.server.readDocument.bind(bed.server);
    vi.spyOn(bed.server, "readDocument").mockImplementation(async (input) => {
      if (input.id === documents[0]?.id) {
        throw new Error("the answer could not be parsed");
      }
      return readDocument(input);
    });

    await pull(documents);
    await service.wake();

    await expect(copiedPaths()).resolves.toEqual(pathsOf(2));
  });

  it("skips a document this device cannot hold under its path, logs it once per pass, and copies the others", async () => {
    const documents = await shelve(4);
    const copies = bed.module.get<symbol, MemberDocumentCopiesPort>(
      MEMBER_DOCUMENT_COPIES,
    );
    const write = copies.write.bind(copies);
    const writes = vi
      .spyOn(copies, "write")
      .mockImplementation((place, bytes) =>
        place.file.endsWith("doc-1.md")
          ? Promise.reject(new ArgumentInvalidException("the name is too long"))
          : write(place, bytes),
      );

    await pull(documents);
    await service.wake();

    await expect(copiedPaths()).resolves.toEqual(pathsOf(2, 3, 4));
    const refused = writes.mock.calls.filter(([place]) =>
      place.file.endsWith("doc-1.md"),
    );
    expect(refused.length).toBeGreaterThan(0);
    expect(
      bed.logger
        .messages("warn")
        .filter(
          (message) =>
            message === "a member document could not be copied to this device",
        ),
    ).toHaveLength(refused.length);
  });

  it("asks the server nothing when the due documents cannot be listed", async () => {
    vi.spyOn(due, "findDue").mockRejectedValue(new Error("the disk is full"));
    const reads = vi.spyOn(bed.server, "readDocument");

    await pull(await shelve(1));

    await expect(service.wake()).resolves.toBeUndefined();
    expect(reads).not.toHaveBeenCalled();
  });

  it("asks the server nothing when no document is due", async () => {
    await pull(await shelve(2));
    await service.wake();
    const reads = vi.spyOn(bed.server, "readDocument");

    await service.wake();

    expect(reads).not.toHaveBeenCalled();
  });

  it("never asks for a document above 1 MiB, and keeps it once read on demand", async () => {
    const large = await shelveTheirDocument(bed, {
      index: 1,
      text: "x".repeat(BACKGROUND_COPY_BYTES + 1),
      path: "large.md",
    });
    const reads = vi.spyOn(bed.server, "readDocument");

    await pull([large]);
    await service.wake();

    expect(reads).not.toHaveBeenCalled();
    await expect(copiedPaths()).resolves.toEqual([]);

    await bed.module
      .get(MemberDocumentReaderService)
      .read({ taskId: theirTaskId(1), path: "large.md" });

    await expect(copiedPaths()).resolves.toEqual(["large.md"]);
  });

  it("follows a pull that changed something without holding it, and not a pull that changed nothing", async () => {
    const documents = await shelve(1);
    await pull(documents);
    await service.wake();
    const wakes = vi.spyOn(service, "wake");
    const reads = vi.spyOn(bed.server, "readDocument");

    bed.team.touched([]);
    bed.team.touched([theirTaskId(1)]);

    expect(reads).not.toHaveBeenCalled();
    expect(wakes).toHaveBeenCalledTimes(1);
  });

  it("is not woken by a task, a document or a comment saved on this device", async () => {
    await pull(await shelve(1));
    await service.wake();
    const wakes = vi.spyOn(service, "wake");
    const edits = vi.spyOn(bed.module.get(BoardService), "edited");
    vi.spyOn(bed.module.get(CommentService), "taskOfThread").mockResolvedValue(
      theirTaskId(1),
    );
    const events = bed.module.get(EventBus);

    events.publish(new TaskSavedEvent([theirTaskId(1)]));
    events.publish(new DocumentSavedEvent(theirTaskId(1)));
    events.publish(new CommentThreadSavedEvent(randomUUID()));

    await vi.waitFor(() => {
      expect(edits).toHaveBeenCalledTimes(3);
    });
    expect(wakes).not.toHaveBeenCalled();
  });

  it("leaves no timer behind once a pass is done", async () => {
    const documents = await shelve(3);
    vi.useFakeTimers({ toFake: ["setTimeout", "setInterval"] });

    await pull(documents);
    await service.wake();

    await expect(copiedPaths()).resolves.toEqual(pathsOf(1, 2, 3));
    expect(vi.getTimerCount()).toBe(0);
  });
});

const MANY_DOCUMENTS = 500;

describe("MemberDocumentCopyService, copying many documents to the disk of this device", () => {
  let directory: string;
  let root: string;
  let bed: TeamBed;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-member-downloads-"));
    root = join(directory, "shared-documents");
    bed = await bootTeam({
      directory,
      overrides: [
        {
          provide: MEMBER_DOCUMENT_COPIES,
          useValue: new NodeMemberDocumentCopiesAdapter({
            root,
            legacyFolder: join(directory, "member-documents"),
            logger: new FakeLoggerAdapter(),
          }),
        },
      ],
    });
    await connectTeam(bed);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  async function shelveMany(count: number): Promise<Record<string, unknown>[]> {
    const row = {
      visibility: "organization",
      createdAt: AT.toISOString(),
      updatedAt: AT.toISOString(),
      deletedAt: null,
    };
    const documents: Record<string, unknown>[] = [];
    const mutations: SyncMutation[] = [
      {
        id: 1,
        name: "task.save",
        args: { ...row, id: theirTaskId(1), title: "Their task 1" },
      },
    ];
    for (let index = 1; index <= count; index += 1) {
      const bytes = new TextEncoder().encode(`# Document ${String(index)}\n`);
      const contentHash = createHash("sha256").update(bytes).digest("hex");
      await bed.server.putDocument({
        orgId: CONNECTED_ORGANISATION_ID,
        upload: { hash: contentHash, kind: "markdown", bytes },
      });
      const document = theirDocument(index, {
        path: `docs/doc-${String(index)}.md`,
        contentHash,
        size: bytes.length,
      });
      documents.push(document);
      mutations.push({
        id: index + 1,
        name: "document.save",
        args: { ...row, ...document },
      });
    }
    await bed.server.pushMutations({
      orgId: CONNECTED_ORGANISATION_ID,
      batch: { clientId: randomUUID(), mutations },
    });
    return documents;
  }

  it("copies 500 documents with one request each, and asks nothing more on the next pass", async () => {
    const documents = await shelveMany(MANY_DOCUMENTS);
    const reads = vi.spyOn(bed.server, "readDocument");

    await pullTheirs(bed, { tasks: [theirTask(1)], documents });
    await bed.module.get(MemberDocumentCopyService).wake();

    expect(reads).toHaveBeenCalledTimes(MANY_DOCUMENTS);
    const files = await filesUnder(join(root, TEAM_ORG, theirTaskId(1)));
    expect(files).toHaveLength(MANY_DOCUMENTS);
    expect(files.filter((name) => name.endsWith(".writing"))).toEqual([]);

    await bed.module.get(MemberDocumentCopyService).wake();

    expect(reads).toHaveBeenCalledTimes(MANY_DOCUMENTS);
  });
});
