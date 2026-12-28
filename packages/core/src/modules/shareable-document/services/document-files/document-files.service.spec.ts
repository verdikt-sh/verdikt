import { SHAREABLE_DOCUMENT_DB } from "@repo/core/modules/shareable-document/database/shareable-document.tables";
import { DocumentFilesService } from "@repo/core/modules/shareable-document/services/document-files/document-files.service";
import {
  bootDocuments,
  type DocumentBed,
  documentTaskId,
} from "@repo/core/test-utils/document-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = documentTaskId(1);
const REFUSED = { path: "big.md", stamp: "1:2048", state: "refused" } as const;

describe("DocumentFilesService", () => {
  let bed: DocumentBed;
  let files: DocumentFilesService;

  beforeEach(async () => {
    bed = await bootDocuments();
    files = bed.module.get(DocumentFilesService);
    await bed.createTask({ index: 1, title: "Fix the login", orgId: null });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
  });

  async function refusedPaths(): Promise<string[]> {
    return (await files.refused()).map(({ path }) => path);
  }

  it("reads the refused files once while the registry does not change", async () => {
    await files.stamp(TASK_ID, [REFUSED]);
    const reads = vi.spyOn(bed.module.get(SHAREABLE_DOCUMENT_DB), "selectFrom");

    await expect(refusedPaths()).resolves.toEqual(["big.md"]);
    await expect(refusedPaths()).resolves.toEqual(["big.md"]);

    expect(reads).toHaveBeenCalledOnce();
  });

  it("answers what each write of the registry left", async () => {
    const seen: string[][] = [await refusedPaths()];
    await files.stamp(TASK_ID, [
      REFUSED,
      { path: "plan.md", stamp: "1:10", state: "tracked" },
    ]);
    seen.push(await refusedPaths());
    await files.refuse(TASK_ID, "plan.md");
    seen.push(await refusedPaths());
    await files.forget(TASK_ID, ["big.md"]);
    seen.push(await refusedPaths());
    await files.forgetRefused([TASK_ID]);
    seen.push(await refusedPaths());

    expect(seen).toEqual([
      [],
      ["big.md"],
      ["big.md", "plan.md"],
      ["plan.md"],
      [],
    ]);
  });

  it("keeps no answer that a write overtook, nor one that failed", async () => {
    const overtaken = files.refused();
    await files.stamp(TASK_ID, [REFUSED]);
    await overtaken;
    await expect(refusedPaths()).resolves.toEqual(["big.md"]);

    await files.forget(TASK_ID, ["big.md"]);
    vi.spyOn(
      bed.module.get(SHAREABLE_DOCUMENT_DB),
      "selectFrom",
    ).mockImplementationOnce(() => {
      throw new Error("the disk did not answer");
    });
    await expect(files.refused()).rejects.toThrow("the disk did not answer");
    await expect(refusedPaths()).resolves.toEqual([]);
  });
});
