import { CoreDocumentModule } from "@repo/core/modules/document/document.module";
import { ListDocumentsQuery } from "@repo/core/modules/document/queries/list-documents/list-documents.query";
import { ListDocumentsQueryHandler } from "@repo/core/modules/document/queries/list-documents/list-documents.query-handler";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { inMemoryDiskOf } from "@repo/core/test-utils/variant-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ROOT = "/code/platform";
const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const PROMPT = "Rate limit the public API\n\nUse a token bucket.";
const FOLDER =
  "/fake/home/Verdikt/worktrees/platform/rate-limit-the-public-api/.verdikt/tasks/rate-limit-the-public-api";

describe("ListDocumentsQueryHandler", () => {
  let bed: TaskCreationBed;
  let handler: ListDocumentsQueryHandler;

  beforeEach(async () => {
    bed = await bootTaskCreation({ imports: [CoreDocumentModule] });
    const repo = await bed.addRepo({ root: ROOT, userName: "Ada Lovelace" });
    const worktrees = bed.module.get(WorktreeService);
    await worktrees.create(
      {
        taskId: TASK_ID,
        repoId: repo.id,
        repoRoot: ROOT,
        repoName: "platform",
        title: "Rate limit the public API",
        prompt: PROMPT,
      },
      () => Promise.resolve(),
    );
    handler = bed.module.get(ListDocumentsQueryHandler);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function list() {
    return handler.execute(new ListDocumentsQuery({ taskId: TASK_ID }));
  }

  async function variantDocumentNames(): Promise<string[]> {
    return (await list()).variantDocuments.map(({ name }) => name);
  }

  async function prints(): Promise<(string | null)[]> {
    const { variantDocuments } = await list();
    return variantDocuments.map(({ fingerprint }) => fingerprint);
  }

  it("lists every file of the task folder as a typed document, the most recently written first, with ISO dates", async () => {
    bed.disk.writeFile({
      path: `${FOLDER}/plan.md`,
      content: "# Plan\n\nA bucket per key.",
      at: new Date("2099-01-01T00:00:00.000Z"),
    });
    bed.disk.writeFile({
      path: `${FOLDER}/shot.png`,
      content: "png bytes",
      at: new Date("2098-01-01T00:00:00.000Z"),
    });
    bed.disk.writeFile({
      path: `${FOLDER}/spec.pdf`,
      content: "%PDF-1.7",
      at: new Date("2097-01-01T00:00:00.000Z"),
    });
    bed.disk.writeFile({
      path: `${FOLDER}/notes.txt`,
      content: "a note",
      at: new Date("2096-01-01T00:00:00.000Z"),
    });
    bed.disk.writeFile({
      path: `${FOLDER}/.env`,
      content: "SECRET=1",
    });

    const { documents } = await handler.execute(
      new ListDocumentsQuery({ taskId: TASK_ID }),
    );

    expect(documents).toEqual([
      {
        name: "plan.md",
        path: ".verdikt/tasks/rate-limit-the-public-api/plan.md",
        kind: "markdown",
        title: "Plan",
        excerpt: "A bucket per key.",
        modifiedAt: "2099-01-01T00:00:00.000Z",
        initialPrompt: false,
        fingerprint: null,
      },
      {
        name: "shot.png",
        path: ".verdikt/tasks/rate-limit-the-public-api/shot.png",
        kind: "image",
        title: "shot.png",
        excerpt: "",
        modifiedAt: "2098-01-01T00:00:00.000Z",
        initialPrompt: false,
        fingerprint: null,
      },
      {
        name: "spec.pdf",
        path: ".verdikt/tasks/rate-limit-the-public-api/spec.pdf",
        kind: "pdf",
        title: "spec.pdf",
        excerpt: "",
        modifiedAt: "2097-01-01T00:00:00.000Z",
        initialPrompt: false,
        fingerprint: null,
      },
      {
        name: "notes.txt",
        path: ".verdikt/tasks/rate-limit-the-public-api/notes.txt",
        kind: "other-file",
        title: "notes.txt",
        excerpt: "",
        modifiedAt: "2096-01-01T00:00:00.000Z",
        initialPrompt: false,
        fingerprint: null,
      },
      {
        name: "task.md",
        path: ".verdikt/tasks/rate-limit-the-public-api/task.md",
        kind: "markdown",
        title: "Rate limit the public API",
        excerpt: "Use a token bucket.",
        modifiedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.*Z$/),
        initialPrompt: true,
        fingerprint: null,
      },
    ]);
  });

  it("lists no document for a task it does not know", async () => {
    await expect(
      handler.execute(
        new ListDocumentsQuery({
          taskId: "0190a3c2-7b1e-7c00-8000-000000000009",
        }),
      ),
    ).resolves.toEqual({ documents: [], variantDocuments: [] });
  });

  describe("the documents the variants wrote", () => {
    const WORKTREE = FOLDER.slice(0, FOLDER.indexOf("/.verdikt"));
    const DIR = ".verdikt/runs/r1/try";
    let variantDisk: ReturnType<typeof inMemoryDiskOf>;

    function put(path: string, content: string): void {
      variantDisk.put(`${WORKTREE}/${path}`, content);
      bed.disk.writeFile({ path: `${WORKTREE}/${path}`, content });
    }

    beforeEach(() => {
      variantDisk = inMemoryDiskOf(bed);
      vi.spyOn(
        bed.module.get(FlowService, { strict: false }),
        "variantFolders",
      ).mockResolvedValue([
        { dir: `${DIR}/careful`, kept: null, over: false },
        { dir: `${DIR}/terse`, kept: null, over: false },
        { dir: `${DIR}/broken`, kept: null, over: false },
      ]);
    });

    it("lists them beside the documents, whether a variant wrote its folder or the task's, and leaves out what no list shows", async () => {
      put(`${DIR}/start/documents/plan.md`, "# Plan");
      put(`${DIR}/careful/summary.md`, "# Careful\n\nAll of it.");
      put(`${DIR}/careful/documents/plan.md`, "# Plan");
      put(`${DIR}/careful/documents/summary.md`, "# In the task folder");
      put(`${DIR}/careful/charts/a.html`, "<svg></svg>");
      put(`${DIR}/careful/.hidden`, "x");
      put(`${DIR}/terse/documents/plan.md`, "# A shorter plan");

      const { variantDocuments } = await list();

      expect(
        variantDocuments.map(({ name, path, title, excerpt }) => ({
          name,
          path,
          title,
          excerpt,
        })),
      ).toEqual([
        {
          name: "summary.md",
          path: `${DIR}/careful/summary.md`,
          title: "Careful",
          excerpt: "All of it.",
        },
        {
          name: "summary-2.md",
          path: `${DIR}/careful/documents/summary.md`,
          title: "In the task folder",
          excerpt: "",
        },
        {
          name: "plan.md",
          path: `${DIR}/terse/documents/plan.md`,
          title: "A shorter plan",
          excerpt: "",
        },
      ]);
    });

    it("fingerprints only the files that share a name, again once one changed", async () => {
      put(`${DIR}/careful/summary.md`, "# Same");
      put(`${DIR}/terse/summary.md`, "# Same");
      put(`${DIR}/terse/alone.md`, "# Alone");

      const [careful, ...terse] = await prints();
      expect(careful).toMatch(/^[\da-f]{64}$/u);
      expect(new Set(terse)).toEqual(new Set([careful, null]));

      vi.useFakeTimers({
        toFake: ["Date"],
        now: new Date("2099-01-01T00:00:00.000Z"),
      });
      put(`${DIR}/terse/summary.md`, "# Changed");
      vi.useRealTimers();

      expect(new Set(await prints()).size).toBe(3);
    });

    it("lists what a variant writes after its run ended without a choice, or once its choice is undone", async () => {
      const folders = vi.spyOn(
        bed.module.get(FlowService, { strict: false }),
        "variantFolders",
      );
      folders.mockResolvedValue([
        { dir: `${DIR}/careful`, kept: null, over: true },
      ]);
      await expect(variantDocumentNames()).resolves.toEqual([]);
      put(`${DIR}/careful/late.md`, "# Late");
      await expect(variantDocumentNames()).resolves.toEqual(["late.md"]);

      folders.mockResolvedValue([
        { dir: `${DIR}/careful`, kept: "kept", over: false },
      ]);
      await expect(variantDocumentNames()).resolves.toEqual(["late.md"]);
      folders.mockResolvedValue([
        { dir: `${DIR}/careful`, kept: null, over: false },
      ]);
      await variantDocumentNames();
      put(`${DIR}/careful/replayed.md`, "# Replayed");
      folders.mockResolvedValue([
        { dir: `${DIR}/careful`, kept: "kept", over: false },
      ]);
      await expect(variantDocumentNames()).resolves.toEqual([
        "late.md",
        "replayed.md",
      ]);
    });

    it("fingerprints a numbered copy with the document it was numbered from", async () => {
      put(`${DIR}/careful/summary.md`, "# Same");
      bed.disk.writeFile({
        path: `${FOLDER}/summary-2.md`,
        content: "# Same",
      });

      const { documents, variantDocuments } = await list();

      expect(
        documents.find(({ name }) => name === "summary-2.md")?.fingerprint,
      ).toBe(variantDocuments[0]?.fingerprint);
      expect(variantDocuments[0]?.fingerprint).not.toBeNull();
    });
  });
});
