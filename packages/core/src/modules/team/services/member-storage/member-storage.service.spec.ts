import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ClockService } from "@repo/core/modules/clock/clock.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  MEMBER_DOCUMENT_COPY_REPOSITORY,
  type MemberDocumentCopyRepositoryPort,
} from "@repo/core/modules/team/database/member-document-copy/member-document-copy.repository.port";
import type { MemberDocumentFacts } from "@repo/core/modules/team/domain/board/board.types";
import { SMALL_DOCUMENT_BYTES } from "@repo/core/modules/team/domain/services/document-keeping/document-keeping.domain-service";
import { BoardService } from "@repo/core/modules/team/services/board/board.service";
import { MemberDocumentCopyService } from "@repo/core/modules/team/services/member-document-copy/member-document-copy.service";
import { MemberDocumentReaderService } from "@repo/core/modules/team/services/member-document-reader/member-document-reader.service";
import { MemberDocumentService } from "@repo/core/modules/team/services/member-document/member-document.service";
import { MemberTaskWarmingService } from "@repo/core/modules/team/services/member-task-warming/member-task-warming.service";
import { removalsOf } from "@repo/core/test-utils/device-storage-testing";
import {
  changeStorageChoices,
  keepByDefault as keep,
  measureStorage,
  storedKind,
} from "@repo/core/test-utils/storage-choice-testing";
import {
  boardCards,
  bootTeam,
  connectTeam,
  mirroredTaskIds,
  pullTheirs,
  shelveTheirDocument,
  TEAM_ORG,
  type TeamBed,
  THEIR_OWNER,
  theirTask,
  theirTaskId,
} from "@repo/core/test-utils/team-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const DAY_MS = 24 * 60 * 60 * 1000;

const LARGE_TEXT = "x".repeat(SMALL_DOCUMENT_BYTES + 1);

const SMALL_ID = "0193f5a0-7c1e-7d00-8000-000000000001";

const LARGE_ID = "0193f5a0-7c1e-7d00-8000-000000000002";

const OTHER_ALEX = "0190a3c2-7b1e-7c00-8000-0000000000e3";

const freely = () => Promise.resolve(true);

describe("the copies of members' documents under the storage choices", () => {
  let directory: string;
  let bed: TeamBed;
  let copyRows: MemberDocumentCopyRepositoryPort;
  let service: MemberDocumentCopyService;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-member-storage-"));
    bed = await bootTeam({ directory });
    copyRows = bed.module.get<symbol, MemberDocumentCopyRepositoryPort>(
      MEMBER_DOCUMENT_COPY_REPOSITORY,
    );
    service = bed.module.get(MemberDocumentCopyService);
    await connectTeam(bed);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  function change(
    ...changes: Parameters<typeof changeStorageChoices>[1]
  ): Promise<void> {
    return changeStorageChoices(bed.module, changes);
  }

  async function pullBoth(): Promise<Record<string, unknown>[]> {
    const documents = [
      await shelveTheirDocument(bed, {
        index: 1,
        text: "# Small\n",
        path: "small.md",
      }),
      await shelveTheirDocument(bed, {
        index: 2,
        text: LARGE_TEXT,
        path: "large.md",
      }),
    ];
    await pullTheirs(bed, { tasks: [theirTask(1)], documents });
    await service.wake();
    return documents;
  }

  async function copied(): Promise<string[]> {
    return (await copyRows.findAll()).map(({ path }) => path).toSorted();
  }

  async function smallDocument(): Promise<MemberDocumentFacts> {
    const detail = await bed.module.get(BoardService).task(theirTaskId(1));
    const found = detail?.documents.find(({ id }) => id === SMALL_ID);
    if (found === undefined) {
      throw new Error("the small document is not on the device");
    }
    return found;
  }

  function read(path: string): Promise<unknown> {
    return bed.module
      .get(MemberDocumentReaderService)
      .read({ taskId: theirTaskId(1), path });
  }

  function later(days: number): void {
    const at = new Date(Date.now() + days * DAY_MS);
    vi.spyOn(bed.module.get(ClockService), "now").mockReturnValue(at);
  }

  function preview(rule: { documentDays: 7 } | "given back") {
    const isGivenBack = rule === "given back";
    return removalsOf(bed.module).previewRule({
      scope: "default",
      keep: isGivenBack ? {} : rule,
      inherit: isGivenBack ? ["documentDays"] : [],
    });
  }

  async function namesake(): Promise<void> {
    vi.spyOn(bed.server, "memberNames").mockResolvedValue(
      new Map([
        [THEIR_OWNER, "Alex"],
        [OTHER_ALEX, "Alex"],
      ]),
    );
    const document = await shelveTheirDocument(bed, {
      index: 3,
      text: "# Other\n",
      path: "other.md",
    });
    await pullTheirs(bed, {
      tasks: [theirTask(2, { owner: OTHER_ALEX })],
      documents: [{ ...document, taskId: theirTaskId(2), owner: OTHER_ALEX }],
    });
    await service.wake();
  }

  async function cardDocuments() {
    const [card] = await boardCards(bed);
    return card?.documents;
  }

  it.each([
    { ahead: "none", kept: [] },
    { ahead: "small", kept: ["small.md"] },
    { ahead: "all", kept: ["large.md", "small.md"] },
  ] as const)(
    "copies ahead what the choice says: $ahead",
    async ({ ahead, kept }) => {
      await change(keep({ ahead }));

      await pullBoth();

      await expect(copied()).resolves.toEqual(kept);
    },
  );

  it("follows the choice of the organisation over the default one", async () => {
    await change(keep({ ahead: "all" }), {
      type: "choose",
      scope: TEAM_ORG,
      keep: { ahead: "none" },
      send: {},
    });

    await pullBoth();

    await expect(copied()).resolves.toEqual([]);
  });

  it("copies the rest as soon as the choice allows it", async () => {
    await pullBoth();

    await change(keep({ ahead: "all" }));

    await vi.waitFor(async () => {
      await expect(copied()).resolves.toEqual(["large.md", "small.md"]);
    });
  });

  it("removes a document unopened for its days, keeps its rows, and does not download it again before it is opened", async () => {
    await pullBoth();
    later(8);
    const reads = vi.spyOn(bed.server, "readDocument");

    await service.wake();
    await service.wake();

    await expect(copied()).resolves.toEqual([]);
    expect(reads).not.toHaveBeenCalled();
    await expect(mirroredTaskIds(bed.module)).resolves.toEqual([
      theirTaskId(1),
    ]);
    await expect(read("small.md")).resolves.toMatchObject({
      content: "# Small\n",
    });
    await service.wake();
    await expect(copied()).resolves.toEqual(["small.md"]);
  });

  it("brings a document that left for its age back once its task is hovered", async () => {
    await pullBoth();
    later(8);
    await service.wake();
    await expect(copied()).resolves.toEqual([]);

    await bed.module
      .get(MemberTaskWarmingService)
      .onHover({ taskId: theirTaskId(1) });

    await expect(copied()).resolves.toEqual(["large.md", "small.md"]);
  });

  it("counts the days from the last opening", async () => {
    await pullBoth();
    later(5);
    await read("small.md");
    later(10);

    await service.tidy();

    await expect(copied()).resolves.toEqual(["small.md"]);
    later(13);
    await service.tidy();
    await expect(copied()).resolves.toEqual([]);
  });

  it("never downloads while it tidies on its own", async () => {
    await change(keep({ ahead: "none" }));
    await pullBoth();
    await change(keep({ ahead: "none", documentDays: 1 }));
    const reads = vi.spyOn(bed.server, "readDocument");

    await service.tidy();

    expect(reads).not.toHaveBeenCalled();
  });

  it("removes nothing while the choices cannot be read", async () => {
    await pullBoth();
    later(400);
    vi.spyOn(bed.module.get(PreferenceService), "readable").mockResolvedValue(
      "unreadable",
    );

    await service.wake();

    await expect(copied()).resolves.toEqual(["small.md"]);
  });

  it.each([
    { onArchive: 0, after: 0, kept: [] },
    { onArchive: 7, after: 6, kept: ["small.md"] },
    { onArchive: 7, after: 8, kept: [] },
    { onArchive: 30, after: 29, kept: ["small.md"] },
  ] as const)(
    "keeps the documents of an archived task $onArchive days, $after days after: $kept",
    async ({ onArchive, after, kept }) => {
      await change(keep({ onArchive, documentDays: null }));
      await pullBoth();
      const at = new Date().toISOString();
      await pullTheirs(bed, {
        tasks: [theirTask(1, { archivedAt: at, updatedAt: at })],
      });
      later(after);

      await service.wake();

      await expect(copied()).resolves.toEqual(kept);
    },
  );

  describe("the preview of a rule for the documents", () => {
    beforeEach(async () => {
      await change(keep({ documentDays: null }));
      await pullBoth();
    });

    it("follows the member an exception names, not another of the same name", async () => {
      await namesake();
      await change({
        type: "except",
        exception: {
          subject: { type: "member", id: THEIR_OWNER, name: "Alex" },
          act: "always-keep",
        },
      });
      await vi.waitFor(async () => {
        await expect(copied()).resolves.toEqual([
          "large.md",
          "other.md",
          "small.md",
        ]);
      });
      later(8);

      await expect(preview({ documentDays: 7 })).resolves.toMatchObject({
        count: 1,
        waits: false,
        items: [{ name: "other.md", person: "Alex" }],
      });
      await change(keep({ documentDays: 7 }));
      await service.tidy();
      await expect(copied()).resolves.toEqual(["large.md", "small.md"]);
    });

    it("counts none of a task this device picked up", async () => {
      vi.spyOn(bed.module.get(TaskService), "pickedUp").mockResolvedValue([
        {
          taskId: theirTaskId(1),
          orgId: TEAM_ORG,
          title: "Their task 1",
          taskFolder: null,
        },
      ]);
      later(8);

      await expect(preview({ documentDays: 7 })).resolves.toMatchObject({
        count: 0,
      });
    });

    it("answers for a rule given back too", async () => {
      later(8);

      await expect(preview("given back")).resolves.toMatchObject({
        items: [{ name: "small.md" }],
        waits: false,
      });
    });
  });

  it("copies a pinned document ahead whatever its size and never removes it", async () => {
    await change({
      type: "pin",
      items: [{ kind: "member-documents", id: LARGE_ID }],
    });
    await pullBoth();
    later(30);

    await service.wake();

    await expect(copied()).resolves.toEqual(["large.md"]);
  });

  it("follows the exceptions by member and by repository", async () => {
    await change({
      type: "except",
      exception: {
        subject: { type: "member", id: THEIR_OWNER, name: "Grace" },
        act: "never-ahead",
      },
    });
    await pullBoth();
    await expect(copied()).resolves.toEqual([]);

    await change({
      type: "except",
      exception: {
        subject: { type: "repository", id: "verdikt", name: "verdikt" },
        act: "always-keep",
      },
    });

    await vi.waitFor(async () => {
      await expect(copied()).resolves.toEqual(["large.md", "small.md"]);
    });
  });

  it("opens a document over the limit without keeping it when the limit stops the storage", async () => {
    await measureStorage(bed.module);
    await change({
      type: "device",
      settings: { maxBytes: 1, atLimit: "stop" },
    });
    await pullBoth();

    await expect(read("small.md")).resolves.toMatchObject({
      content: "# Small\n",
    });

    await expect(copied()).resolves.toEqual([]);
  });

  it("keeps nothing ahead before the storage is measured, then what fits, however many download at once", async () => {
    await change({
      type: "device",
      settings: { maxBytes: 50 * 1024 * 1024, atLimit: "stop" },
    });

    await pullBoth();

    await expect(copied()).resolves.toEqual(["small.md"]);
  });

  it("keeps a document opened while the locked copies read it", async () => {
    await pullBoth();
    later(8);
    await service.tidy();
    const { promise, resolve } = Promise.withResolvers<void>();
    const readDocument = bed.server.readDocument.bind(bed.server);
    const reads = vi
      .spyOn(bed.server, "readDocument")
      .mockImplementation(async (input) => {
        await promise;
        return readDocument(input);
      });
    const documents = bed.module.get(MemberDocumentService);
    const locked = documents.bytesOfDocument(await smallDocument());
    await vi.waitFor(() => {
      expect(reads).toHaveBeenCalledTimes(1);
    });

    const opened = read("small.md");
    resolve();
    await Promise.all([locked, opened]);

    expect(reads).toHaveBeenCalledTimes(1);
    await expect(copied()).resolves.toEqual(["small.md"]);
  });

  it("counts the opening of a task as an opening of the documents it loads", async () => {
    await pullBoth();
    later(6);
    const changed = await shelveTheirDocument(bed, {
      index: 1,
      text: "# Small, changed\n",
      path: "small.md",
    });
    await change(keep({ ahead: "none" }));
    await pullTheirs(bed, {
      tasks: [],
      documents: [{ ...changed, updatedAt: "2026-11-05T09:00:00.000Z" }],
    });
    await service.wake();

    await bed.module.get(MemberDocumentService).load([await smallDocument()]);
    later(8);
    await service.tidy();

    await expect(copied()).resolves.toEqual(["small.md"]);
  });

  it("measures the file it holds, not the newer document that is away", async () => {
    await pullBoth();
    await change(keep({ ahead: "none" }));
    const changed = await shelveTheirDocument(bed, {
      index: 1,
      text: LARGE_TEXT,
      path: "small.md",
    });
    await pullTheirs(bed, {
      tasks: [],
      documents: [{ ...changed, updatedAt: "2026-11-05T09:00:00.000Z" }],
    });

    await expect(
      storedKind(bed.module, "member-documents").measure(),
    ).resolves.toMatchObject({ bytes: 8, count: 1 });
  });

  it("removes nothing by hand while the choices cannot be read", async () => {
    await pullBoth();
    vi.spyOn(bed.module.get(PreferenceService), "readable").mockResolvedValue(
      "unreadable",
    );

    await expect(
      storedKind(bed.module, "member-documents").remove?.([SMALL_ID], freely),
    ).resolves.toEqual({ bytes: 0, count: 0 });

    await expect(copied()).resolves.toEqual(["small.md"]);
  });

  it("copies the documents of a task taken back from its archive again", async () => {
    await pullBoth();
    const at = new Date().toISOString();
    await pullTheirs(bed, {
      tasks: [theirTask(1, { archivedAt: at, updatedAt: at })],
    });
    await service.wake();
    await expect(copied()).resolves.toEqual([]);

    await pullTheirs(bed, {
      tasks: [theirTask(1, { updatedAt: new Date().toISOString() })],
    });
    await service.wake();

    await expect(copied()).resolves.toEqual(["small.md"]);
  });

  it("says on the card what is away, and until when the rest stays", async () => {
    await pullBoth();
    const [copy] = await copyRows.findAll();

    await expect(cardDocuments()).resolves.toEqual({
      count: 2,
      awayBytes: LARGE_TEXT.length,
      isLoading: false,
      keptUntil: new Date((copy?.lastOpenedAt.getTime() ?? 0) + 7 * DAY_MS),
      isPinned: false,
    });
  });

  it("says a card is pinned once its task is", async () => {
    await pullBoth();
    await change({
      type: "pin",
      items: [{ kind: "member-documents", id: `task:${theirTaskId(1)}` }],
    });

    await vi.waitFor(async () => {
      await expect(cardDocuments()).resolves.toEqual({
        count: 2,
        awayBytes: 0,
        isLoading: false,
        keptUntil: null,
        isPinned: true,
      });
    });
  });

  it("keeps the documents added to a task after it was pinned", async () => {
    await change({
      type: "pin",
      items: [{ kind: "member-documents", id: `task:${theirTaskId(1)}` }],
    });
    await pullBoth();
    later(30);

    await service.wake();

    await expect(copied()).resolves.toEqual(["large.md", "small.md"]);
    await expect(
      storedKind(bed.module, "member-documents").list(),
    ).resolves.toEqual([
      expect.objectContaining({ id: LARGE_ID, isKept: true, leavesAt: null }),
      expect.objectContaining({ id: SMALL_ID, isKept: true, leavesAt: null }),
    ]);
  });

  it("tells the board only the tasks a pin concerns", async () => {
    await pullBoth();
    await pullTheirs(bed, { tasks: [theirTask(2)] });
    await service.choicesChanged();
    const moved = vi.spyOn(bed.module.get(BoardService), "copiesMoved");

    await change({
      type: "pin",
      items: [{ kind: "member-documents", id: SMALL_ID }],
    });

    await vi.waitFor(() => {
      expect(moved.mock.calls.flatMap(([ids]) => [...ids])).toContain(
        theirTaskId(1),
      );
    });
    expect(moved.mock.calls.flatMap(([ids]) => [...ids])).not.toContain(
      theirTaskId(2),
    );
  });

  it("measures and lists the copies as a kind the server can give back", async () => {
    await pullBoth();
    const kind = storedKind(bed.module, "member-documents");

    await expect(kind.measure()).resolves.toEqual({
      bytes: 8,
      count: 1,
      byScope: [{ scope: TEAM_ORG, bytes: 8, count: 1 }],
    });
    await expect(kind.list()).resolves.toEqual([
      expect.objectContaining({
        id: SMALL_ID,
        name: "small.md",
        person: "Grace",
        repository: "verdikt",
        organisationId: TEAM_ORG,
        where: "both",
        comesBack: "server",
        isKept: false,
        leavesAt: expect.any(Number),
      }),
    ]);
  });

  it("removes the copies asked for, except the pinned ones, and leaves them away", async () => {
    await change(keep({ ahead: "all" }), {
      type: "pin",
      items: [{ kind: "member-documents", id: LARGE_ID }],
    });
    await pullBoth();
    const kind = storedKind(bed.module, "member-documents");

    await expect(kind.remove?.([SMALL_ID, LARGE_ID], freely)).resolves.toEqual({
      bytes: 8,
      count: 1,
    });
    await service.wake();

    await expect(copied()).resolves.toEqual(["large.md"]);
  });

  it("asks for each copy whether it may still leave", async () => {
    await change(keep({ ahead: "all" }));
    await pullBoth();

    await storedKind(bed.module, "member-documents").remove?.(
      [SMALL_ID, LARGE_ID],
      async (id) => {
        if (id === SMALL_ID) {
          return true;
        }
        await expect(copied()).resolves.toEqual(["large.md"]);
        return false;
      },
    );

    await expect(copied()).resolves.toEqual(["large.md"]);
  });

  it("lists the rows of members' tasks, which are never removed", async () => {
    await pullBoth();
    const kind = storedKind(bed.module, "member-rows");

    expect(kind.remove).toBeNull();
    await expect(kind.measure()).resolves.toMatchObject({
      count: 3,
      byScope: [{ scope: TEAM_ORG, count: 3 }],
    });
    await expect(kind.list()).resolves.toEqual([
      expect.objectContaining({
        id: theirTaskId(1),
        name: "Their task 1",
        person: "Grace",
      }),
    ]);
  });
});
