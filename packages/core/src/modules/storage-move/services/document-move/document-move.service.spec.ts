import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { UPLOAD_TASK } from "@repo/core/test-utils/conversation-upload-testing";
import { DocumentsOnServer } from "@repo/core/test-utils/documents-on-server-testing";
import {
  bootStorageMoves,
  DAY_MS,
  type StorageMoveBed,
} from "@repo/core/test-utils/storage-move-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const PLAN = "docs/plan.md";
const REPORT = "report.md";

describe("DocumentMoveService", () => {
  let directory: string;
  let bed: StorageMoveBed;
  let server: DocumentsOnServer;

  beforeEach(async () => {
    directory = await realpath(await mkdtemp(join(tmpdir(), "verdikt-docs-")));
    bed = await bootStorageMoves(directory);
    server = new DocumentsOnServer(bed.module);
    server.files.set(PLAN, "the plan");
    server.files.set(REPORT, "the report");
    await bed.keepDocuments({ [PLAN]: "the plan", [REPORT]: "the report" });
    await bed.archive();
  });

  afterEach(async () => {
    await bed.side.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("moves the documents of an archived task once each is read back equal, and brings them all back", async () => {
    await bed.moveDocumentsAfter(0);
    expect(await bed.documentStatus()).toMatchObject({ state: "waits" });

    await bed.pass({ days: 7.1 });
    expect(await bed.documentStatus()).toMatchObject({ state: "moved" });
    expect(await bed.keptDocuments()).toBeNull();

    await expect(bed.moves.bringDocumentsBack(UPLOAD_TASK)).resolves.toEqual({
      brought: "back",
      lost: [],
    });
    expect((await bed.keptDocuments())?.toSorted()).toEqual([PLAN, REPORT]);
  });

  it("keeps all of them while one was never sent", async () => {
    server.files.delete(REPORT);
    await bed.moveDocumentsAfter(0);
    await bed.pass({ days: 8 });

    expect(await bed.documentStatus()).toMatchObject({
      state: "stays",
      reason: expect.stringMatching(/^(rest-)?not-sent$/u),
    });
    expect(await bed.keptDocuments()).not.toBeNull();
  });

  it("keeps all of them while the server gives one back changed", async () => {
    await bed.moveDocumentsAfter(0);
    server.files.set(PLAN, "another plan");
    await bed.pass({ days: 8 });

    expect(await bed.documentStatus()).toMatchObject({
      state: "stays",
      reason: "copy-differs",
    });
    expect(await bed.keptDocuments()).not.toBeNull();
  });

  it("keeps them while the server would delete one soon, counting from the day it was last changed there", async () => {
    server.updatedAt = new Date(
      bed.side.uploads.clock.now().getTime() - 80 * DAY_MS,
    ).toISOString();
    bed.rule = { ...bed.rule, maxAgeDays: 90 };
    await bed.moveDocumentsAfter(0);
    await bed.pass({ days: 8 });

    expect(await bed.documentStatus()).toMatchObject({
      state: "stays",
      reason: "about-to-be-deleted",
    });
    expect(await bed.keptDocuments()).not.toBeNull();
  });

  it("brings nothing back half while the server is out of reach", async () => {
    await bed.moveDocumentsAfter(0);
    await bed.pass({ days: 7.1 });

    server.isReachable = false;
    await expect(bed.moves.bringDocumentsBack(UPLOAD_TASK)).resolves.toEqual({
      brought: "unreachable",
      lost: [],
    });
    expect(await bed.keptDocuments()).toBeNull();
    expect(await bed.documentStatus()).toMatchObject({ state: "moved" });
  });

  it("brings back what the server still has once it deleted a part, says a part is lost, and counts it before leaving", async () => {
    await bed.moveDocumentsAfter(0);
    await bed.pass({ days: 7.1 });
    server.files.delete(REPORT);
    await bed.pass({ days: 2 });

    await expect(bed.leave(false)).rejects.toMatchObject({
      code: "SYNC.ONLY_ON_SERVER",
      metadata: { count: 1 },
    });
    await expect(bed.moves.bringDocumentsBack(UPLOAD_TASK)).resolves.toEqual({
      brought: "partly",
      lost: [REPORT],
    });
    expect(await bed.keptDocuments()).toEqual([PLAN]);
  });

  it("says they are gone once the server has none left", async () => {
    await bed.moveDocumentsAfter(0);
    await bed.pass({ days: 7.1 });
    server.files.clear();

    await expect(bed.moves.bringDocumentsBack(UPLOAD_TASK)).resolves.toEqual({
      brought: "gone",
      lost: [PLAN, REPORT],
    });
    expect(await bed.keptDocuments()).toBeNull();
  });
});
