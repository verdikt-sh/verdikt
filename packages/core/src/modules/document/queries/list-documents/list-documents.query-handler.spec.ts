import { CoreDocumentModule } from "@repo/core/modules/document/document.module";
import { ListDocumentsQuery } from "@repo/core/modules/document/queries/list-documents/list-documents.query";
import { ListDocumentsQueryHandler } from "@repo/core/modules/document/queries/list-documents/list-documents.query-handler";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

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
      },
      {
        name: "shot.png",
        path: ".verdikt/tasks/rate-limit-the-public-api/shot.png",
        kind: "image",
        title: "shot.png",
        excerpt: "",
        modifiedAt: "2098-01-01T00:00:00.000Z",
        initialPrompt: false,
      },
      {
        name: "spec.pdf",
        path: ".verdikt/tasks/rate-limit-the-public-api/spec.pdf",
        kind: "pdf",
        title: "spec.pdf",
        excerpt: "",
        modifiedAt: "2097-01-01T00:00:00.000Z",
        initialPrompt: false,
      },
      {
        name: "notes.txt",
        path: ".verdikt/tasks/rate-limit-the-public-api/notes.txt",
        kind: "other-file",
        title: "notes.txt",
        excerpt: "",
        modifiedAt: "2096-01-01T00:00:00.000Z",
        initialPrompt: false,
      },
      {
        name: "task.md",
        path: ".verdikt/tasks/rate-limit-the-public-api/task.md",
        kind: "markdown",
        title: "Rate limit the public API",
        excerpt: "Use a token bucket.",
        modifiedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.*Z$/),
        initialPrompt: true,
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
    ).resolves.toEqual({ documents: [] });
  });
});
