import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  MEMBER_DOCUMENT_COPIES,
  type MemberDocumentCopiesPort,
} from "@repo/core/modules/team/adapters/member-document-copies/member-document-copies.port";
import {
  MEMBER_DOCUMENT_COPY_REPOSITORY,
  type MemberDocumentCopyRepositoryPort,
} from "@repo/core/modules/team/database/member-document-copy/member-document-copy.repository.port";
import { MemberDocumentCopyAggregate } from "@repo/core/modules/team/domain/member-document-copy/member-document-copy.aggregate";
import { ReadMemberDocumentBytesQuery } from "@repo/core/modules/team/queries/read-member-document-bytes/read-member-document-bytes.query";
import type { ReadMemberDocumentBytesResponseDto } from "@repo/core/modules/team/queries/read-member-document-bytes/read-member-document-bytes.response.dto";
import {
  bootTeam,
  connectTeam,
  holdBackgroundCopies,
  pullTheirs,
  shelveTheirDocument,
  TEAM_ORG,
  type TeamBed,
  theirDocument,
  theirTask,
  theirTaskId,
} from "@repo/core/test-utils/team-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const PDF = Uint8Array.from([
  ...new TextEncoder().encode("%PDF-1.7\n"),
  0xe2,
  0xe3,
  0xcf,
  0xd3,
]);

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const FIFTY_MIB = 50 * 1024 * 1024;

function hashOf(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

describe("ReadMemberDocumentBytesQueryHandler", () => {
  let directory: string;
  let bed: TeamBed;

  function readBytes(
    path: string,
    taskId = theirTaskId(1),
  ): Promise<ReadMemberDocumentBytesResponseDto | null> {
    return bed.queries.execute(
      new ReadMemberDocumentBytesQuery({ taskId, path }),
    );
  }

  async function holdTheir({
    path,
    bytes,
    size = bytes.byteLength,
  }: {
    path: string;
    bytes: Uint8Array;
    size?: number;
  }): Promise<void> {
    await pullTheirs(bed, {
      tasks: [theirTask(1)],
      documents: [theirDocument(1, { path, contentHash: hashOf(bytes), size })],
    });
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-member-bytes-"));
    bed = await bootTeam({ directory });
    holdBackgroundCopies(bed.module);
    await connectTeam(bed);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("reads a member's PDF from its copy on this device, without the server", async () => {
    await holdTheir({ path: "spec.pdf", bytes: PDF });
    await bed.module
      .get<symbol, MemberDocumentCopiesPort>(MEMBER_DOCUMENT_COPIES)
      .write(
        { orgId: TEAM_ORG, taskId: theirTaskId(1), file: "repo/spec.pdf" },
        PDF,
      );
    await bed.module
      .get<symbol, MemberDocumentCopyRepositoryPort>(
        MEMBER_DOCUMENT_COPY_REPOSITORY,
      )
      .save(
        MemberDocumentCopyAggregate.keep({
          orgId: TEAM_ORG,
          taskId: theirTaskId(1),
          path: "spec.pdf",
          contentHash: hashOf(PDF),
          at: new Date("2026-11-03T09:00:00.000Z"),
        }),
      );
    const reads = vi.spyOn(bed.server, "readDocument");

    await expect(readBytes("spec.pdf")).resolves.toEqual({
      name: "spec.pdf",
      bytes: PDF,
      mediaType: "application/pdf",
      size: PDF.byteLength,
    });
    expect(reads).not.toHaveBeenCalled();
  });

  it("reads a member's image from the server when this device holds no copy", async () => {
    await shelveTheirDocument(bed, { index: 1, path: "shot.png", text: PNG });
    await holdTheir({ path: "shot.png", bytes: PNG });

    await expect(readBytes("shot.png")).resolves.toEqual({
      name: "shot.png",
      bytes: PNG,
      mediaType: "image/png",
      size: PNG.byteLength,
    });
  });

  it("refuses a document above 50 MiB before reading it, and one that is not an image or a PDF", async () => {
    await holdTheir({ path: "huge.pdf", bytes: PDF, size: FIFTY_MIB + 1 });
    const reads = vi.spyOn(bed.server, "readDocument");

    await expect(readBytes("huge.pdf")).rejects.toMatchObject({
      code: "DOCUMENT.TOO_LARGE_TO_SHOW",
    });
    expect(reads).not.toHaveBeenCalled();

    await pullTheirs(bed, {
      tasks: [],
      documents: [
        theirDocument(2, { path: "plan.md", contentHash: hashOf(PDF) }),
      ],
    });
    await expect(readBytes("plan.md")).rejects.toMatchObject({
      code: "DOCUMENT.NOT_DRAWN",
    });
  });

  it("refuses a document above 50 MiB that its row says is small, once its bytes are fetched", async () => {
    const huge = new Uint8Array(FIFTY_MIB + 1).fill(0x41);
    await holdTheir({ path: "huge.png", bytes: huge, size: 10 });
    vi.spyOn(bed.server, "readDocument").mockResolvedValue({
      kind: "image",
      bytes: huge,
    });

    await expect(readBytes("huge.png")).rejects.toMatchObject({
      code: "DOCUMENT.TOO_LARGE_TO_SHOW",
    });
  });

  it("answers null for a path the task does not hold or a task it does not know", async () => {
    await holdTheir({ path: "spec.pdf", bytes: PDF });

    await expect(readBytes("gone.pdf")).resolves.toBeNull();
    await expect(readBytes("spec.pdf", theirTaskId(9))).resolves.toBeNull();
  });
});
