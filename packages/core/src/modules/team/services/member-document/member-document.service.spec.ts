import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import type { DocumentContent } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  ServerSessionEndedException,
  ServerTooOldException,
  ServerUnreachableException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import {
  MEMBER_DOCUMENT_COPIES,
  type MemberDocumentCopiesPort,
} from "@repo/core/modules/team/adapters/member-document-copies/member-document-copies.port";
import { NodeMemberDocumentCopiesAdapter } from "@repo/core/modules/team/adapters/member-document-copies/node-member-document-copies.adapter";
import {
  MEMBER_DOCUMENT_COPY_REPOSITORY,
  type MemberDocumentCopyRepositoryPort,
} from "@repo/core/modules/team/database/member-document-copy/member-document-copy.repository.port";
import type { MemberDocumentFacts } from "@repo/core/modules/team/domain/board/board.types";
import { MemberDocumentCopyAggregate } from "@repo/core/modules/team/domain/member-document-copy/member-document-copy.aggregate";
import { GetBoardQuery } from "@repo/core/modules/team/queries/get-board/get-board.query";
import { GetMemberTaskQuery } from "@repo/core/modules/team/queries/get-member-task/get-member-task.query";
import { ReadMemberDocumentQuery } from "@repo/core/modules/team/queries/read-member-document/read-member-document.query";
import type { ReadMemberDocumentResponseDto } from "@repo/core/modules/team/queries/read-member-document/read-member-document.response.dto";
import { BoardService } from "@repo/core/modules/team/services/board/board.service";
import { MemberDocumentService } from "@repo/core/modules/team/services/member-document/member-document.service";
import type { MemberDocumentKeepOutcome } from "@repo/core/modules/team/services/member-document/member-document.types";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import {
  bootTeam,
  holdBackgroundCopies,
  connectTeam,
  pullTheirs,
  scriptedMember,
  shelveTheirDocument,
  TEAM_ME,
  TEAM_ORG,
  type TeamBed,
  THEIR_OWNER,
  theirDocument,
  theirTask,
  theirTaskId,
} from "@repo/core/test-utils/team-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const PLAN = "# Ship the sync\n\nThe server keeps every member's documents.\n";

const NEW_PLAN = "# Ship the sync\n\nThe server keeps every document.\n";

const EDITED = "2026-11-03T09:00:00.000Z";

const EDITED_AGAIN = "2026-11-04T09:00:00.000Z";

const FIVE_MIB = 5 * 1024 * 1024;

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const PDF = new TextEncoder().encode("%PDF-1.7\n%%EOF\n");

const PLAN_PLACE = {
  orgId: TEAM_ORG,
  taskId: theirTaskId(1),
  file: "repo/plan.md",
};

const TASK_FOLDER_PLAN = `.verdikt/tasks/${theirTaskId(1)}/plan.md`;

function bytesOf(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function hashOf(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

interface Reading {
  bed: TeamBed;
  read: (
    taskId: string,
    path?: string,
  ) => Promise<ReadMemberDocumentResponseDto | null>;
  goOffline: () => Promise<void>;
  pullShelved: (
    text: string,
    change?: Record<string, unknown>,
  ) => Promise<Record<string, unknown>>;
}

function readingOf(bed: TeamBed): Reading {
  return {
    bed,
    read: (taskId, path = "plan.md") =>
      bed.queries.execute(new ReadMemberDocumentQuery({ taskId, path })),
    goOffline: () =>
      bed.script(
        [
          ...scriptedMember(TEAM_ME, "Alex"),
          ...scriptedMember(THEIR_OWNER, "Grace"),
        ],
        "unreachable",
      ),
    pullShelved: async (text, change = {}) => {
      const document = {
        ...(await shelveTheirDocument(bed, { index: 1, text })),
        ...change,
      };
      await pullTheirs(bed, { tasks: [theirTask(1)], documents: [document] });
      return document;
    },
  };
}

describe("MemberDocumentService, through the read member document query", () => {
  let directory: string;
  let bed: TeamBed;
  let copies: MemberDocumentCopiesPort;
  let copyRows: MemberDocumentCopyRepositoryPort;
  let reading: Reading;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-member-document-"));
    bed = await bootTeam({ directory });
    holdBackgroundCopies(bed.module);
    copies = bed.module.get<symbol, MemberDocumentCopiesPort>(
      MEMBER_DOCUMENT_COPIES,
    );
    copyRows = bed.module.get<symbol, MemberDocumentCopyRepositoryPort>(
      MEMBER_DOCUMENT_COPY_REPOSITORY,
    );
    reading = readingOf(bed);
    await connectTeam(bed);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  function pathOf(path = "plan.md"): Promise<string | null> {
    return bed.module
      .get(MemberDocumentService)
      .pathOf({ taskId: theirTaskId(1), path });
  }

  it("reads a cold document from the server once, keeps it as a copy, then reads the copy", async () => {
    await reading.pullShelved(PLAN);
    const reads = vi.spyOn(bed.server, "readDocument");

    const cold = await reading.read(theirTaskId(1));
    const warm = await reading.read(theirTaskId(1));

    expect(cold).toEqual({
      kind: "markdown",
      size: bytesOf(PLAN).length,
      modifiedAt: EDITED,
      content: PLAN,
      fingerprint: hashOf(bytesOf(PLAN)),
      tooLarge: false,
    });
    expect(warm).toEqual(cold);
    expect(reads).toHaveBeenCalledTimes(1);
    await expect(copies.read(PLAN_PLACE)).resolves.toEqual(bytesOf(PLAN));
  });

  it("keeps a document added to the repository under repo/ and its path", async () => {
    await reading.pullShelved(PLAN, { path: "docs/notes.md" });

    await reading.read(theirTaskId(1), "docs/notes.md");

    await expect(
      copies.read({ ...PLAN_PLACE, file: "repo/docs/notes.md" }),
    ).resolves.toEqual(bytesOf(PLAN));
  });

  it("reads one document asked twice at once from the server once", async () => {
    await reading.pullShelved(PLAN);
    const reads = vi.spyOn(bed.server, "readDocument");
    const writes = vi.spyOn(copies, "write");

    const [one, other] = await Promise.all([
      reading.read(theirTaskId(1)),
      reading.read(theirTaskId(1)),
    ]);

    expect(one).toMatchObject({ content: PLAN });
    expect(other).toEqual(one);
    expect(reads).toHaveBeenCalledTimes(1);
    expect(writes).toHaveBeenCalledTimes(1);
  });

  it("reads again from the server and writes over its copy when the document changed", async () => {
    await reading.pullShelved(PLAN);
    await reading.read(theirTaskId(1));
    const reads = vi.spyOn(bed.server, "readDocument");

    await reading.pullShelved(NEW_PLAN, { updatedAt: EDITED_AGAIN });

    await expect(reading.read(theirTaskId(1))).resolves.toMatchObject({
      content: NEW_PLAN,
    });
    expect(reads).toHaveBeenCalledTimes(1);
    await expect(copies.read(PLAN_PLACE)).resolves.toEqual(bytesOf(NEW_PLAN));
  });

  it("reads again from the server a copy that was damaged, and writes it back", async () => {
    await reading.pullShelved(PLAN);
    await reading.read(theirTaskId(1));
    await copies.write(PLAN_PLACE, bytesOf("# Ship the s"));
    const reads = vi.spyOn(bed.server, "readDocument");

    await expect(reading.read(theirTaskId(1))).resolves.toMatchObject({
      content: PLAN,
    });
    expect(reads).toHaveBeenCalledTimes(1);
    await expect(copies.read(PLAN_PLACE)).resolves.toEqual(bytesOf(PLAN));
  });

  it("reads again from the server a copy that was removed from the disk", async () => {
    await reading.pullShelved(PLAN);
    await reading.read(theirTaskId(1));
    await copies.removeTask(PLAN_PLACE);
    const reads = vi.spyOn(bed.server, "readDocument");

    await expect(reading.read(theirTaskId(1))).resolves.toMatchObject({
      content: PLAN,
    });
    expect(reads).toHaveBeenCalledTimes(1);
    await expect(copies.read(PLAN_PLACE)).resolves.toEqual(bytesOf(PLAN));
  });

  it("reads from the server a document whose copy cannot be read", async () => {
    await reading.pullShelved(PLAN);
    await reading.read(theirTaskId(1));
    vi.spyOn(copies, "read").mockRejectedValue(
      Object.assign(new Error("permission denied"), { code: "EACCES" }),
    );

    await expect(reading.read(theirTaskId(1))).resolves.toMatchObject({
      content: PLAN,
    });
  });

  it("reads a copied document while the server cannot be reached", async () => {
    await reading.pullShelved(PLAN);
    const online = await reading.read(theirTaskId(1));

    await reading.goOffline();

    await expect(reading.read(theirTaskId(1))).resolves.toEqual(online);
  });

  it("refuses with TEAM.DOCUMENT_UNAVAILABLE a document neither copied nor readable on the server", async () => {
    await reading.pullShelved(PLAN);
    await reading.goOffline();

    await expect(reading.read(theirTaskId(1))).rejects.toMatchObject({
      code: "TEAM.DOCUMENT_UNAVAILABLE",
    });
    await expect(pathOf()).resolves.toBeNull();
  });

  it("refuses content that does not match the row's hash, and writes none of it", async () => {
    await reading.pullShelved(PLAN, {
      contentHash: hashOf(bytesOf("# Another plan\n")),
    });

    await expect(reading.read(theirTaskId(1))).rejects.toMatchObject({
      code: "TEAM.DOCUMENT_UNAVAILABLE",
    });
    await expect(pathOf()).resolves.toBeNull();
    await expect(copies.kept()).resolves.toEqual([]);
    await expect(copyRows.findAll()).resolves.toEqual([]);
  });

  async function keep(): Promise<MemberDocumentKeepOutcome> {
    const detail = await bed.module.get(BoardService).task(theirTaskId(1));
    const document = detail?.documents[0];
    if (document === undefined) {
      throw new Error("the pulled document is missing");
    }
    return bed.module
      .get(MemberDocumentService)
      .keep({ orgId: TEAM_ORG, taskId: theirTaskId(1), document });
  }

  it("answers kept once a document is copied, and kept again without asking the server", async () => {
    await reading.pullShelved(PLAN);

    await expect(keep()).resolves.toBe("kept");
    const reads = vi.spyOn(bed.server, "readDocument");
    await expect(keep()).resolves.toBe("kept");

    expect(reads).not.toHaveBeenCalled();
  });

  it("copies again a document its member changed", async () => {
    await reading.pullShelved(PLAN);
    await keep();

    await reading.pullShelved(NEW_PLAN, { updatedAt: EDITED_AGAIN });

    await expect(keep()).resolves.toBe("kept");
    await expect(copies.read(PLAN_PLACE)).resolves.toEqual(bytesOf(NEW_PLAN));
  });

  it("copies each of two documents of the same content read at once", async () => {
    const documents = [
      await shelveTheirDocument(bed, { index: 1, text: PLAN }),
      await shelveTheirDocument(bed, { index: 2, text: PLAN, path: "copy.md" }),
    ];
    await pullTheirs(bed, { tasks: [theirTask(1)], documents });

    await Promise.all([
      reading.read(theirTaskId(1)),
      reading.read(theirTaskId(1), "copy.md"),
    ]);

    await expect(copies.read(PLAN_PLACE)).resolves.toEqual(bytesOf(PLAN));
    await expect(
      copies.read({ ...PLAN_PLACE, file: "repo/copy.md" }),
    ).resolves.toEqual(bytesOf(PLAN));
  });

  it("titles a document from its copy while the server cannot be reached", async () => {
    await reading.pullShelved(PLAN);
    await keep();
    await reading.goOffline();

    await expect(
      bed.queries.execute(new GetMemberTaskQuery({ taskId: theirTaskId(1) })),
    ).resolves.toMatchObject({
      documents: [{ path: "plan.md", title: "Ship the sync" }],
    });
  });

  it("answers skipped for a document gone from the server or whose content does not match", async () => {
    await reading.pullShelved(PLAN, {
      contentHash: hashOf(bytesOf("# Another plan\n")),
    });

    await expect(keep()).resolves.toBe("skipped");
  });

  it("answers write-failed when this device refuses to write the copy, and keeps no row", async () => {
    await reading.pullShelved(PLAN);
    vi.spyOn(copies, "write").mockRejectedValue(
      Object.assign(new Error("no space left on device"), { code: "ENOSPC" }),
    );

    await expect(keep()).resolves.toBe("write-failed");
    await expect(copyRows.findAll()).resolves.toEqual([]);
  });

  it("answers skipped when this device cannot hold a copy under the document's path, and keeps no row", async () => {
    await reading.pullShelved(PLAN);
    vi.spyOn(copies, "write").mockRejectedValue(
      new ArgumentInvalidException("the name is too long"),
    );

    await expect(keep()).resolves.toBe("skipped");
    await expect(copyRows.findAll()).resolves.toEqual([]);
    expect(bed.logger.messages("warn")).toEqual([
      "a member document could not be copied to this device",
    ]);
  });

  it("reads a document of an archived task from the server each time, and keeps no copy of it", async () => {
    await reading.pullShelved(PLAN);
    await pullTheirs(bed, {
      tasks: [
        theirTask(1, { archivedAt: EDITED_AGAIN, updatedAt: EDITED_AGAIN }),
      ],
    });
    const reads = vi.spyOn(bed.server, "readDocument");

    await expect(reading.read(theirTaskId(1))).resolves.toMatchObject({
      content: PLAN,
    });
    await expect(pathOf()).resolves.toBeNull();

    expect(reads).toHaveBeenCalledTimes(1);
    await expect(copies.kept()).resolves.toEqual([]);
    await expect(copyRows.findAll()).resolves.toEqual([]);
  });

  it("gives the path of a document's copy, and copies it first when it has none", async () => {
    await reading.pullShelved(PLAN);

    await expect(pathOf()).resolves.toBe(
      `/fake/shared-documents/${TEAM_ORG}/${theirTaskId(1)}/repo/plan.md`,
    );
    await expect(pathOf("design.md")).resolves.toBeNull();
  });

  it("gives no path when the copy could not be written", async () => {
    await reading.pullShelved(PLAN);
    vi.spyOn(copies, "write").mockRejectedValue(new Error("the disk is full"));

    await expect(reading.read(theirTaskId(1))).resolves.toMatchObject({
      content: PLAN,
    });
    await expect(pathOf()).resolves.toBeNull();
  });

  function holdNextServerRead(): {
    asked: () => boolean;
    release: () => void;
  } {
    const { promise: gate, resolve: release } = Promise.withResolvers<void>();
    const readDocument = bed.server.readDocument.bind(bed.server);
    const reads = vi
      .spyOn(bed.server, "readDocument")
      .mockImplementationOnce(async (...args) => {
        const answer = await readDocument(...args);
        await gate;
        return answer;
      });
    return { asked: () => reads.mock.calls.length > 0, release };
  }

  it("never writes an older content over the copy of a newer one", async () => {
    await reading.pullShelved(PLAN);
    const held = holdNextServerRead();
    const older = reading.read(theirTaskId(1));
    await vi.waitFor(() => {
      expect(held.asked()).toBe(true);
    });

    await reading.pullShelved(NEW_PLAN, { updatedAt: EDITED_AGAIN });
    await reading.read(theirTaskId(1));
    held.release();

    await expect(older).resolves.toMatchObject({ content: PLAN });
    await expect(copies.read(PLAN_PLACE)).resolves.toEqual(bytesOf(NEW_PLAN));
    expect(
      (await copyRows.findAll()).map(({ contentHash }) => contentHash),
    ).toEqual([hashOf(bytesOf(NEW_PLAN))]);
  });

  it.each([
    ["archived", { archivedAt: EDITED_AGAIN, updatedAt: EDITED_AGAIN }],
    ["deleted", { deletedAt: EDITED_AGAIN, updatedAt: EDITED_AGAIN }],
  ])(
    "leaves no copy of a document whose task was %s while it was read",
    async (_name, change) => {
      await reading.pullShelved(PLAN);
      const held = holdNextServerRead();
      const read = reading.read(theirTaskId(1));
      await vi.waitFor(() => {
        expect(held.asked()).toBe(true);
      });

      await pullTheirs(bed, { tasks: [theirTask(1, change)] });
      held.release();

      await expect(read).resolves.toMatchObject({ content: PLAN });
      await expect(copies.read(PLAN_PLACE)).resolves.toBeNull();
      await expect(copyRows.findAll()).resolves.toEqual([]);
    },
  );

  it("takes back the copy it wrote when the task was archived while it wrote it", async () => {
    await reading.pullShelved(PLAN);
    const write = copies.write.bind(copies);
    vi.spyOn(copies, "write").mockImplementationOnce(async (place, bytes) => {
      await write(place, bytes);
      await pullTheirs(bed, {
        tasks: [
          theirTask(1, { archivedAt: EDITED_AGAIN, updatedAt: EDITED_AGAIN }),
        ],
      });
    });

    await expect(reading.read(theirTaskId(1))).resolves.toMatchObject({
      content: PLAN,
    });
    await expect(copies.read(PLAN_PLACE)).resolves.toBeNull();
    await expect(copyRows.findAll()).resolves.toEqual([]);
  });

  it("answers null for a path the task does not hold, a task it does not know, or a document gone from the server", async () => {
    await reading.pullShelved(PLAN);
    await pullTheirs(bed, {
      tasks: [],
      documents: [
        theirDocument(2, {
          path: "notes.md",
          contentHash: hashOf(bytesOf("# Notes\n")),
        }),
      ],
    });

    await expect(reading.read(theirTaskId(1), "design.md")).resolves.toBeNull();
    await expect(reading.read(theirTaskId(9))).resolves.toBeNull();
    await expect(reading.read(theirTaskId(1), "notes.md")).resolves.toBeNull();
  });

  it("gives a member's image and PDF their kind and their file name for a title, without reading them", async () => {
    await shelveTheirDocument(bed, { index: 1, path: "shot.png", text: PNG });
    await shelveTheirDocument(bed, { index: 2, path: "spec.pdf", text: PDF });
    await pullTheirs(bed, {
      tasks: [theirTask(1)],
      documents: [
        theirDocument(1, {
          path: "shot.png",
          contentHash: hashOf(PNG),
          size: PNG.byteLength,
        }),
        theirDocument(2, {
          path: "spec.pdf",
          contentHash: hashOf(PDF),
          size: PDF.byteLength,
        }),
      ],
    });
    const reads = vi.spyOn(bed.server, "readDocument");

    const task = await bed.queries.execute(
      new GetMemberTaskQuery({ taskId: theirTaskId(1) }),
    );

    expect(task?.documents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: "shot.png",
          kind: "image",
          title: "shot.png",
          excerpt: "",
        }),
        expect.objectContaining({
          path: "spec.pdf",
          kind: "pdf",
          title: "spec.pdf",
          excerpt: "",
        }),
      ]),
    );
    expect(reads).not.toHaveBeenCalled();
  });

  it("reads a member's other file whose bytes are not text as an other file, never as text", async () => {
    const bytes = Uint8Array.from([0x00, 0x01, 0xff, 0xfe, 0x00]);
    await pullTheirs(bed, {
      tasks: [theirTask(1)],
      documents: [
        theirDocument(1, {
          path: "data.bin",
          contentHash: hashOf(bytes),
          size: bytes.byteLength,
        }),
      ],
    });
    await copies.write({ ...PLAN_PLACE, file: "repo/data.bin" }, bytes);
    await copyRows.save(
      MemberDocumentCopyAggregate.keep({
        orgId: TEAM_ORG,
        taskId: theirTaskId(1),
        path: "data.bin",
        contentHash: hashOf(bytes),
        at: new Date(EDITED),
      }),
    );

    await expect(
      reading.read(theirTaskId(1), "data.bin"),
    ).resolves.toMatchObject({
      kind: "other",
      content: null,
      fingerprint: null,
    });
  });

  it("lets a server refusal other than unreachable or signed out pass with its own code", async () => {
    await reading.pullShelved(PLAN);
    vi.spyOn(bed.server, "readDocument").mockRejectedValue(
      new Error("the answer could not be parsed"),
    );

    await expect(reading.read(theirTaskId(1))).rejects.toThrow(
      "the answer could not be parsed",
    );
  });

  it("answers a content larger than 5 MiB as too large, as the worktree reader does", async () => {
    const bytes = bytesOf("a".repeat(FIVE_MIB + 1));
    await pullTheirs(bed, {
      tasks: [theirTask(1)],
      documents: [
        theirDocument(1, { contentHash: hashOf(bytes), size: bytes.length }),
      ],
    });
    await copies.write(PLAN_PLACE, bytes);
    await copyRows.save(
      MemberDocumentCopyAggregate.keep({
        orgId: TEAM_ORG,
        taskId: theirTaskId(1),
        path: "plan.md",
        contentHash: hashOf(bytes),
        at: new Date(EDITED),
      }),
    );

    await expect(reading.read(theirTaskId(1))).resolves.toMatchObject({
      kind: "markdown",
      size: bytes.length,
      content: null,
      tooLarge: true,
    });
  });
});

describe("MemberDocumentService, on the disk of this device", () => {
  let directory: string;
  let root: string;
  let bed: TeamBed;
  let reading: Reading;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-member-document-"));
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
    holdBackgroundCopies(bed.module);
    reading = readingOf(bed);
    await connectTeam(bed);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("writes a read document of the task folder as a read-only file under its own name, and reads it offline", async () => {
    await reading.pullShelved(PLAN, { path: TASK_FOLDER_PLAN });
    await reading.read(theirTaskId(1), TASK_FOLDER_PLAN);
    const file = join(root, TEAM_ORG, theirTaskId(1), "plan.md");

    await expect(readFile(file, "utf8")).resolves.toBe(PLAN);
    expect((await stat(file)).mode & 0o777).toBe(0o444);
    await expect(
      readdir(join(root, TEAM_ORG, theirTaskId(1))),
    ).resolves.toEqual(["plan.md"]);
    await expect(
      bed.module
        .get(MemberDocumentService)
        .pathOf({ taskId: theirTaskId(1), path: TASK_FOLDER_PLAN }),
    ).resolves.toBe(file);

    await reading.goOffline();
    const reads = vi.spyOn(bed.server, "readDocument");

    await expect(
      reading.read(theirTaskId(1), TASK_FOLDER_PLAN),
    ).resolves.toMatchObject({ content: PLAN });
    expect(reads).not.toHaveBeenCalled();
  });
});

const OTHER_ORG = "0193f5a0-7c1e-7a00-8000-0000000000ff";

const FACTS: MemberDocumentFacts = {
  id: "0193f5a0-7c1e-7d00-8000-000000000001",
  path: "plan.md",
  kind: "markdown",
  size: PLAN.length,
  updatedAt: new Date(EDITED),
  openComments: 0,
  contentHash: hashOf(bytesOf(PLAN)),
  title: null,
  excerpt: null,
};

function given(): Promise<DocumentContent> {
  return Promise.resolve({ kind: "markdown", bytes: bytesOf(PLAN) });
}

interface PulledPlan {
  index?: number;
  deletedAt?: string | null;
}

describe("MemberDocumentService, with the documents of two organisations", () => {
  let directory: string;
  let bed: TeamBed;
  let asked: string[];
  let answers: Map<string, () => Promise<DocumentContent | null>>;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-member-document-"));
    bed = await bootTeam({ directory });
    holdBackgroundCopies(bed.module);
    await connectTeam(bed);
    asked = [];
    answers = new Map([[OTHER_ORG, given]]);
    const mine = await bed.server.connections();
    vi.spyOn(bed.server, "connections").mockResolvedValue([
      ...mine,
      ...mine.map((connection) => ({ ...connection, orgId: OTHER_ORG })),
    ]);
    vi.spyOn(bed.server, "readDocument").mockImplementation(({ orgId }) => {
      asked.push(orgId);
      return answers.get(orgId)?.() ?? Promise.resolve(null);
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  async function pullInto(
    orgId: string,
    { index = 1, deletedAt = null }: PulledPlan = {},
  ): Promise<void> {
    await bed.team.applyRemote({
      orgId,
      tasks: [theirTask(index, { deletedAt, updatedAt: deletedAt ?? EDITED })],
      documents: [
        theirDocument(index, {
          taskId: theirTaskId(index),
          contentHash: FACTS.contentHash,
          size: FACTS.size,
          deletedAt,
        }),
      ],
    });
  }

  function obtain(change: Partial<MemberDocumentFacts> = {}): Promise<string> {
    return bed.module
      .get(MemberDocumentService)
      .obtain({ ...FACTS, ...change })
      .then((bytes) =>
        bytes === null ? "nothing" : new TextDecoder().decode(bytes),
      );
  }

  it.each([
    ["is down", () => Promise.reject(new ServerUnreachableException("down"))],
    ["never answers", () => new Promise<never>(() => undefined)],
    [
      "ended the session",
      () => Promise.reject(new ServerSessionEndedException("signed out")),
    ],
    [
      "asks for a newer app",
      () => Promise.reject(new ServerTooOldException("too old")),
    ],
  ])(
    "asks only the document's own organisation while the server of the other one %s",
    async (_name, away) => {
      answers.set(TEAM_ORG, away);
      await pullInto(OTHER_ORG);

      await expect(obtain()).resolves.toBe(PLAN);
      expect(asked).toEqual([OTHER_ORG]);
    },
  );

  it("refuses a document whose own server is away, without asking the other one", async () => {
    answers.set(OTHER_ORG, () =>
      Promise.reject(new ServerUnreachableException("down")),
    );
    answers.set(TEAM_ORG, given);
    await pullInto(OTHER_ORG);

    await expect(obtain()).rejects.toMatchObject({
      code: "TEAM.DOCUMENT_UNAVAILABLE",
    });
    expect(asked).toEqual([OTHER_ORG]);
  });

  it("refuses a document whose organisation is no longer connected, without asking the other one", async () => {
    vi.mocked(bed.server.readDocument).mockRestore();
    await pullInto(OTHER_ORG);

    await expect(obtain()).rejects.toMatchObject({
      code: "TEAM.DOCUMENT_UNAVAILABLE",
    });
  });

  it("does not let a read that hangs in one organisation hold the same content in the other", async () => {
    answers.set(TEAM_ORG, () => new Promise<never>(() => undefined));
    await pullInto(TEAM_ORG);
    await pullInto(OTHER_ORG, { index: 2 });

    void obtain();
    await vi.waitFor(() => {
      expect(asked).toEqual([TEAM_ORG]);
    });

    await expect(
      obtain({ id: "0193f5a0-7c1e-7d00-8000-000000000002" }),
    ).resolves.toBe(PLAN);
    expect(asked).toEqual([TEAM_ORG, OTHER_ORG]);
  });

  it("asks the organisation a task moved to, and nobody once the task is gone", async () => {
    await pullInto(TEAM_ORG);
    await pullInto(TEAM_ORG, { deletedAt: EDITED_AGAIN });
    await expect(obtain()).resolves.toBe("nothing");
    expect(asked).toEqual([]);

    await pullInto(OTHER_ORG);

    await expect(obtain()).resolves.toBe(PLAN);
    expect(asked).toEqual([OTHER_ORG]);
  });
});

describe("MemberDocumentService, on the fake team catalog", () => {
  let directory: string;
  let bed: TeamBed;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-member-document-"));
    bed = await bootTeam({ directory, env: { VERDIKT_FAKE_TEAM: "20" } });
    holdBackgroundCopies(bed.module);
    await connectTeam(bed);
  });

  afterEach(async () => {
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("reads the fixed text of a catalog document, without the server", async () => {
    const reads = vi.spyOn(bed.server, "readDocument");
    const { cards } = await bed.queries.execute(new GetBoardQuery());
    const [card] = cards;

    const plan = await bed.queries.execute(
      new ReadMemberDocumentQuery({
        taskId: card?.taskId ?? "",
        path: "plan.md",
      }),
    );

    expect(plan).toMatchObject({ kind: "markdown", tooLarge: false });
    expect(plan?.content).toMatch(/^# Plan\n/);
    expect(reads).not.toHaveBeenCalled();
  });
});
