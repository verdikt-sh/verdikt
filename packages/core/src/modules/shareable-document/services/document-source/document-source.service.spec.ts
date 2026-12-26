import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { DocumentSourceService } from "@repo/core/modules/shareable-document/services/document-source/document-source.service";
import {
  bootDocuments,
  type DocumentBed,
  documentRowsOf,
  documentTaskId,
} from "@repo/core/test-utils/document-testing";
import { documentContentHash } from "@repo/server-contract/document-content";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = documentTaskId(1);
const SLUG = "fix-the-login";
const ORG_ID = "0190a3c2-7b1e-7c00-8000-00000000a001";
const OWNER = "0190a3c2-7b1e-7c00-8000-00000000b001";
const AT = new Date("2026-11-01T10:00:00.000Z");

describe("DocumentSourceService", () => {
  let bed: DocumentBed;
  let folder: string;

  beforeEach(async () => {
    bed = await bootDocuments();
    folder = bed.taskFolderOf(SLUG);
    await bed.module
      .get(PreferenceService)
      .attachOrganisation({ orgId: ORG_ID, owner: OWNER });
    await bed.createTask({ index: 1, title: "Fix the login", orgId: ORG_ID });
    await bed.shareable.syncOutboxes()[0]?.open(ORG_ID);
    bed.disk.writeFile({
      path: `${folder}/plan.md`,
      content: "# Plan",
      at: AT,
    });
    await bed.shareable.scan(TASK_ID);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
  });

  async function livePaths(): Promise<string[]> {
    return (await documentRowsOf(bed, TASK_ID))
      .filter(({ deleted }) => !deleted)
      .map(({ path }) => path.slice(path.lastIndexOf("/") + 1));
  }

  it("keeps every document shared when the worktree goes while a scan lists its task folder", async () => {
    const taskFolderNames = bed.disk.taskFolderNames.bind(bed.disk);
    vi.spyOn(bed.disk, "taskFolderNames").mockImplementationOnce((input) => {
      bed.disk.dropFolder(bed.worktreeOf(SLUG));
      return taskFolderNames(input);
    });

    await bed.shareable.scan(TASK_ID);

    await expect(livePaths()).resolves.toEqual(["plan.md", "task.md"]);
  });

  it("keeps every document shared when the task folder goes while a scan reads its files", async () => {
    const readFile = bed.disk.readFile.bind(bed.disk);
    vi.spyOn(bed.disk, "readFile").mockImplementationOnce((input) => {
      bed.disk.dropFolder(folder);
      return readFile(input);
    });

    await bed.shareable.scan(TASK_ID);

    await expect(livePaths()).resolves.toEqual(["plan.md", "task.md"]);
  });

  it("says documents are here while their folder is, or a kept copy of each with the same content", async () => {
    const source = bed.module.get(DocumentSourceService);
    const bytes = new TextEncoder().encode("# Plan");
    const plan = {
      path: `.verdikt/tasks/${SLUG}/plan.md`,
      contentHash: await documentContentHash(bytes),
      size: bytes.byteLength,
    };
    const rewritten = {
      ...plan,
      contentHash: await documentContentHash(
        new TextEncoder().encode("# New!"),
      ),
    };
    await expect(source.placeOf(TASK_ID, [plan])).resolves.toBe("here");

    bed.disk.dropFolder(bed.worktreeOf(SLUG));
    await expect(source.placeOf(TASK_ID, [])).resolves.toBe("here");
    await expect(source.placeOf(TASK_ID, [plan])).resolves.toBe("missing");

    vi.spyOn(bed.disk, "readKeptDocument").mockResolvedValue(bytes);
    await expect(source.placeOf(TASK_ID, [plan])).resolves.toBe("here");
    await expect(source.placeOf(TASK_ID, [plan, rewritten])).resolves.toBe(
      "missing",
    );
  });

  it("lists nothing for an archived task, and only the paths of the task folder to restore", async () => {
    const source = bed.module.get(DocumentSourceService);
    const own = { path: `.verdikt/tasks/${SLUG}/plan.md` };

    await expect(
      source.files({ taskId: TASK_ID, archived: true }),
    ).resolves.toBeNull();
    await expect(
      source.restorable(TASK_ID, [
        own,
        { path: `.verdikt/tasks/${SLUG}/deep/plan.md` },
        { path: `.verdikt/tasks/another/plan.md` },
        { path: "plan.md" },
      ]),
    ).resolves.toEqual([own]);
    await expect(
      source.restorable(documentTaskId(7), [own]),
    ).resolves.toBeNull();
  });
});
