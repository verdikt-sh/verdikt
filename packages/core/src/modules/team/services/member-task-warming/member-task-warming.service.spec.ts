import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ServerUnreachableException } from "@repo/core/modules/server/domain/server/server.exceptions";
import {
  MEMBER_DOCUMENT_COPY_REPOSITORY,
  type MemberDocumentCopyRepositoryPort,
} from "@repo/core/modules/team/database/member-document-copy/member-document-copy.repository.port";
import { MemberDocumentReaderService } from "@repo/core/modules/team/services/member-document-reader/member-document-reader.service";
import { MemberTaskWarmingService } from "@repo/core/modules/team/services/member-task-warming/member-task-warming.service";
import {
  changeStorageChoices,
  keepByDefault,
} from "@repo/core/test-utils/storage-choice-testing";
import {
  boardCards,
  bootTeam,
  connectTeam,
  pullTheirs,
  shelveTheirDocument,
  type TeamBed,
  THEIR_OWNER,
  theirTask,
  theirTaskId,
} from "@repo/core/test-utils/team-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = { taskId: theirTaskId(1) };

describe("MemberTaskWarmingService", () => {
  let directory: string;
  let bed: TeamBed;
  let warming: MemberTaskWarmingService;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-warming-"));
    bed = await bootTeam({ directory });
    warming = bed.module.get(MemberTaskWarmingService);
    await connectTeam(bed);
    await changeStorageChoices(bed.module, [keepByDefault({ ahead: "none" })]);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  async function pull(count: number): Promise<void> {
    const documents: Record<string, unknown>[] = [];
    for (let index = 1; index <= count; index += 1) {
      documents.push(
        await shelveTheirDocument(bed, {
          index,
          text: `# ${"x".repeat(count - index)}${String(index)}\n`,
          path: `doc-${String(index)}.md`,
        }),
      );
    }
    await pullTheirs(bed, { tasks: [theirTask(1)], documents });
  }

  async function copied(): Promise<string[]> {
    const rows = await bed.module
      .get<symbol, MemberDocumentCopyRepositoryPort>(
        MEMBER_DOCUMENT_COPY_REPOSITORY,
      )
      .findAll();
    return rows.map(({ path }) => path).toSorted();
  }

  function heldReads(): {
    reads: ReturnType<typeof vi.spyOn>;
    answer: () => void;
  } {
    const { promise, resolve } = Promise.withResolvers<void>();
    const readDocument = bed.server.readDocument.bind(bed.server);
    const reads = vi
      .spyOn(bed.server, "readDocument")
      .mockImplementation(async (input) => {
        await promise;
        return readDocument(input);
      });
    return { reads, answer: resolve };
  }

  async function isLoading(): Promise<boolean | undefined> {
    return (await boardCards(bed))[0]?.documents.isLoading;
  }

  it("downloads what the task misses, once however many ask, and shows it on the card", async () => {
    await pull(3);
    const { reads, answer } = heldReads();

    const asked = [warming.onHover(TASK), warming.onHover(TASK)];
    await vi.waitFor(async () => {
      await expect(isLoading()).resolves.toBe(true);
    });
    answer();

    await expect(Promise.all(asked)).resolves.toEqual([
      { downloaded: 3, away: 0 },
      { downloaded: 3, away: 0 },
    ]);
    expect(reads).toHaveBeenCalledTimes(3);
    await expect(isLoading()).resolves.toBe(false);
    await expect(warming.onHover(TASK)).resolves.toEqual({
      downloaded: 0,
      away: 0,
    });
  });

  it("stops at the document under way once every caller has left", async () => {
    await pull(4);
    const { reads, answer } = heldReads();
    const left = new AbortController();
    const asked = warming.onOpen(TASK, { signal: left.signal });
    await vi.waitFor(() => {
      expect(reads).toHaveBeenCalledTimes(2);
    });

    left.abort();
    await asked;
    answer();
    await warming.settled();

    expect(reads).toHaveBeenCalledTimes(2);
    await expect(copied()).resolves.toEqual(["doc-3.md", "doc-4.md"]);
    await expect(isLoading()).resolves.toBe(false);
  });

  it("stops warming a hovered task once another one is hovered", async () => {
    await pull(4);
    const { reads, answer } = heldReads();
    const first = warming.onHover(TASK);
    await vi.waitFor(() => {
      expect(reads).toHaveBeenCalledTimes(2);
    });

    const other = warming.onHover({ taskId: theirTaskId(2) });
    await first;
    answer();
    await other;
    await warming.settled();

    expect(reads).toHaveBeenCalledTimes(2);
    await expect(warming.onHover(TASK)).resolves.toEqual({
      downloaded: 2,
      away: 0,
    });
  });

  it("goes on while one caller stays", async () => {
    await pull(3);
    const { reads, answer } = heldReads();
    const left = new AbortController();
    const gone = warming.onOpen(TASK, { signal: left.signal });
    const stays = warming.onOpen(TASK);
    await vi.waitFor(() => {
      expect(reads).toHaveBeenCalledTimes(2);
    });

    left.abort();
    await gone;
    answer();

    await expect(stays).resolves.toEqual({ downloaded: 3, away: 0 });
  });

  it("downloads nothing for a caller already gone", async () => {
    await pull(1);
    const reads = vi.spyOn(bed.server, "readDocument");

    await expect(
      warming.onOpen(TASK, { signal: AbortSignal.abort() }),
    ).resolves.toEqual({ downloaded: 0, away: 0 });

    expect(reads).not.toHaveBeenCalled();
  });

  it("lets a document being read go first", async () => {
    await pull(2);
    const { reads, answer } = heldReads();
    const read = bed.module
      .get(MemberDocumentReaderService)
      .read({ ...TASK, path: "doc-1.md" });
    await vi.waitFor(() => {
      expect(reads).toHaveBeenCalledTimes(1);
    });

    const warmed = warming.onHover(TASK);
    await vi.waitFor(async () => {
      await expect(isLoading()).resolves.toBe(true);
    });
    expect(reads).toHaveBeenCalledTimes(1);
    answer();
    await read;
    await warmed;

    await expect(copied()).resolves.toEqual(["doc-1.md", "doc-2.md"]);
  });

  it("does nothing on hover when the choice turns it off, and still downloads on opening", async () => {
    await pull(1);
    await changeStorageChoices(bed.module, [
      { type: "device", settings: { loadOnHover: false } },
    ]);

    await expect(warming.onHover(TASK)).resolves.toEqual({
      downloaded: 0,
      away: 0,
    });
    await expect(warming.onOpen(TASK)).resolves.toEqual({
      downloaded: 1,
      away: 0,
    });
  });

  it("downloads the documents never brought ahead only on opening, even while the task is hovered", async () => {
    await pull(1);
    await changeStorageChoices(bed.module, [
      {
        type: "except",
        exception: {
          subject: { type: "member", id: THEIR_OWNER, name: "Grace" },
          act: "never-ahead",
        },
      },
    ]);

    const [hovered, opened] = await Promise.all([
      warming.onHover(TASK),
      warming.onOpen(TASK),
    ]);

    expect(hovered).toEqual({ downloaded: 0, away: 0 });
    expect(opened).toEqual({ downloaded: 1, away: 0 });
  });

  it("stops and says what stays away when the server cannot be reached", async () => {
    await pull(4);
    const reads = vi
      .spyOn(bed.server, "readDocument")
      .mockRejectedValue(new ServerUnreachableException("the server is down"));

    await expect(warming.onHover(TASK)).resolves.toEqual({
      downloaded: 0,
      away: 4,
    });

    expect(reads.mock.calls.length).toBeLessThanOrEqual(2);
  });
});
