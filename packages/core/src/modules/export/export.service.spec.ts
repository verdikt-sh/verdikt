import { createHash } from "node:crypto";

import { ARCHIVE_WRITER_PORT } from "@repo/core/modules/export/adapters/archive-writer/archive-writer.port";
import { InMemoryArchiveWriterAdapter } from "@repo/core/modules/export/adapters/archive-writer/in-memory-archive-writer.adapter";
import { CoreExportModule } from "@repo/core/modules/export/export.module";
import { ExportService } from "@repo/core/modules/export/export.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  deleteComment,
  writeCommentThread,
} from "@repo/core/test-utils/comment-testing";
import {
  bootDocuments,
  type DocumentBed,
  documentTaskId,
} from "@repo/core/test-utils/document-testing";
import { fakeOpenInOf } from "@repo/core/test-utils/open-in-testing";
import { soloServerModules } from "@repo/core/test-utils/server-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const NAME = "verdikt-export-2026-11-13.zip";
const SLUG = "fix-the-login";
const TASK_ID = documentTaskId(1);
const ARCHIVED_ID = documentTaskId(2);
const PLAN = `.verdikt/tasks/${SLUG}/plan.md`;

function id(index: number): string {
  return `0190a3c2-7b1e-7c00-8000-${String(index).padStart(12, "0")}`;
}

function hashOf(content: string | Uint8Array): string {
  return createHash("sha256").update(content).digest("hex");
}

describe("ExportService", () => {
  let bed: DocumentBed;
  let exports: ExportService;
  let writer: InMemoryArchiveWriterAdapter;

  function writeIn(slug: string, files: Record<string, string>): void {
    for (const [path, content] of Object.entries(files)) {
      bed.disk.writeFile({
        path: `${bed.worktreeOf(slug)}/${path}`,
        content,
        at: bed.clock.now(),
      });
    }
  }

  function write(path: string, content: string): void {
    writeIn(SLUG, { [path]: content });
  }

  function entries(name = NAME): Record<string, string> {
    const decoder = new TextDecoder();
    return Object.fromEntries(
      [...(writer.archive(name) ?? new Map<string, Uint8Array>())].map(
        ([path, bytes]) => [path, decoder.decode(bytes)],
      ),
    );
  }

  beforeEach(async () => {
    bed = await bootDocuments({
      imports: [...soloServerModules(), CoreExportModule],
    });
    bed.clock.set(new Date(2026, 10, 13, 12));
    exports = bed.module.get(ExportService);
    const port = bed.module.get<symbol, unknown>(ARCHIVE_WRITER_PORT, {
      strict: false,
    });
    if (!(port instanceof InMemoryArchiveWriterAdapter)) {
      throw new Error("the export runs without the in-memory archive writer");
    }
    writer = port;
    await bed.createTask({ index: 1, title: "Fix the login" });
    write(`.verdikt/tasks/${SLUG}/task.md`, "# Fix the login\n");
    write(PLAN, "# Plan\n");
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("writes every export folder with its documents, then the manifest, and shows where", async () => {
    write(`.verdikt/tasks/${SLUG}/notes.ts`, "export {};\n");
    await writeCommentThread(bed.commands, {
      threadId: id(10),
      taskId: TASK_ID,
      path: PLAN,
      commentIds: [id(11), id(12)],
    });
    await deleteComment(bed.commands, { threadId: id(10), commentId: id(12) });

    await expect(exports.run()).resolves.toEqual({
      name: NAME,
      shownPath: `~/Downloads/${NAME}`,
    });

    const written = entries();
    expect(Object.keys(written)).toEqual([
      "fix-the-login/task.md",
      "fix-the-login/plan.md",
      "fix-the-login/notes.ts",
      "manifest.json",
    ]);
    expect(written["fix-the-login/plan.md"]).toBe("# Plan\n");
    expect(written["fix-the-login/notes.ts"]).toBe("export {};\n");
    const manifest: unknown = JSON.parse(written["manifest.json"] ?? "null");
    expect(manifest).toMatchObject({
      version: 1,
      tasks: [
        {
          folder: "fix-the-login",
          title: "Fix the login",
          repo: "platform",
          archivedAt: null,
          documents: [
            {
              file: "task.md",
              size: 16,
              sha256: hashOf("# Fix the login\n"),
            },
            { file: "plan.md", size: 7, sha256: hashOf("# Plan\n") },
            { file: "notes.ts", size: 11, sha256: hashOf("export {};\n") },
          ],
          threads: [
            {
              file: "plan.md",
              anchor: "the plan",
              comments: [{ body: "Why now?" }],
            },
          ],
        },
      ],
    });
    expect(written["manifest.json"]).not.toContain("/fake/home");
    expect(written["manifest.json"]).not.toContain(TASK_ID);
  });

  async function keep(taskId: string, slug: string): Promise<void> {
    await bed.module
      .get(WorktreeService)
      .keepDocuments({ taskId, paths: [`.verdikt/tasks/${slug}`] });
  }

  it("exports an archived task with the documents of its kept copy, and leaves the copy as it was", async () => {
    await bed.createTask({ index: 2, title: "Add dark mode" });
    const folder = ".verdikt/tasks/add-dark-mode";
    writeIn("add-dark-mode", {
      [`${folder}/plan.md`]: "# Dark plan\n",
      [`${folder}/notes.ts`]: "export {};\n",
      [`${folder}/research/deep.md`]: "# Deep\n",
    });
    await keep(ARCHIVED_ID, "add-dark-mode");
    await writeCommentThread(bed.commands, {
      threadId: id(20),
      taskId: ARCHIVED_ID,
      path: `${folder}/plan.md`,
      commentIds: [id(21)],
      writtenWith: "Codex",
    });
    await bed.module.get(TaskService).archive(ARCHIVED_ID, { documents: 2 });
    bed.disk.dropFolder(bed.worktreeOf("add-dark-mode"));
    const keptBefore = await bed.disk.keptDocuments(ARCHIVED_ID);

    await exports.run();

    const written = entries();
    expect(Object.keys(written)).toEqual([
      "fix-the-login/task.md",
      "fix-the-login/plan.md",
      "add-dark-mode/notes.ts",
      "add-dark-mode/plan.md",
      "add-dark-mode/task.md",
      "manifest.json",
    ]);
    expect(written["add-dark-mode/plan.md"]).toBe("# Dark plan\n");
    const manifest: unknown = JSON.parse(written["manifest.json"] ?? "null");
    expect(manifest).toMatchObject({
      tasks: [
        { folder: "fix-the-login" },
        {
          folder: "add-dark-mode",
          archivedAt: expect.any(String),
          documents: [
            { file: "notes.ts" },
            { file: "plan.md", size: 12, sha256: hashOf("# Dark plan\n") },
            { file: "task.md" },
          ],
          threads: [
            {
              file: "plan.md",
              comments: [
                {
                  author: expect.stringMatching(/^\S.* via Codex$/u),
                  body: "Why now?",
                },
              ],
            },
          ],
        },
      ],
    });
    await expect(bed.disk.keptDocuments(ARCHIVED_ID)).resolves.toEqual(
      keptBefore,
    );
  });

  it("exports a live task whose folder is gone from its kept copy, or with its comments alone", async () => {
    await keep(TASK_ID, SLUG);
    await bed.createTask({ index: 2, title: "Add dark mode" });
    bed.disk.dropFolder(bed.worktreeOf(SLUG));
    bed.disk.dropFolder(bed.worktreeOf("add-dark-mode"));

    await exports.run();

    expect(Object.keys(entries())).toEqual([
      "fix-the-login/plan.md",
      "fix-the-login/task.md",
      "manifest.json",
    ]);
    const manifest: unknown = JSON.parse(entries()["manifest.json"] ?? "null");
    expect(manifest).toMatchObject({
      tasks: expect.arrayContaining([
        expect.objectContaining({ folder: "fix-the-login" }),
        expect.objectContaining({ folder: "add-dark-mode", documents: [] }),
      ]),
    });
  });

  it("exports an image and a PDF of the task folder byte for byte", async () => {
    const png = Uint8Array.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xff, 0x00, 0xfe,
    ]);
    const pdf = Uint8Array.from([
      ...new TextEncoder().encode("%PDF-1.7\n"),
      0xe2,
      0xe3,
      0xcf,
      0xd3,
      0x00,
    ]);
    const folder = `${bed.worktreeOf(SLUG)}/.verdikt/tasks/${SLUG}`;
    bed.disk.writeBytes({
      path: `${folder}/shot.png`,
      bytes: png,
      at: bed.clock.now(),
    });
    bed.disk.writeBytes({
      path: `${folder}/spec.pdf`,
      bytes: pdf,
      at: bed.clock.now(),
    });

    await exports.run();

    const archive = writer.archive(NAME);
    expect(archive?.get("fix-the-login/shot.png")).toEqual(png);
    expect(archive?.get("fix-the-login/spec.pdf")).toEqual(pdf);
    const manifest: unknown = JSON.parse(entries()["manifest.json"] ?? "null");
    expect(manifest).toMatchObject({
      tasks: [
        {
          documents: expect.arrayContaining([
            { file: "shot.png", size: png.byteLength, sha256: hashOf(png) },
            { file: "spec.pdf", size: pdf.byteLength, sha256: hashOf(pdf) },
          ]),
        },
      ],
    });
  });

  it("names a thread on a document left out of the export with no file", async () => {
    await writeCommentThread(bed.commands, {
      threadId: id(30),
      taskId: TASK_ID,
      path: `.verdikt/tasks/${SLUG}/gone.md`,
      commentIds: [id(31)],
    });

    await exports.run();

    const manifest: unknown = JSON.parse(entries()["manifest.json"] ?? "null");
    expect(manifest).toMatchObject({
      tasks: [{ threads: [{ file: null, comments: [{ body: "Why now?" }] }] }],
    });
  });

  it("leaves out a document it can no longer read", async () => {
    const reads = bed.disk.readFile;
    bed.disk.readFile = (input) =>
      input.path.endsWith("plan.md") && input.maxBytes > 0
        ? Promise.resolve(null)
        : reads.call(bed.disk, input);

    await exports.run();

    expect(Object.keys(entries())).toEqual([
      "fix-the-login/task.md",
      "manifest.json",
    ]);
  });

  it("fails with EXPORT.FAILED and leaves nothing when the archive cannot be written", async () => {
    writer.failNext();

    await expect(exports.run()).rejects.toMatchObject({
      code: "EXPORT.FAILED",
    });

    expect(writer.names()).toEqual([]);
    expect(writer.partials()).toEqual([]);
    expect(bed.logger.messages("error")).toContain(
      "the export could not be written",
    );
  });

  it("shows an export still in Downloads selected in Finder", async () => {
    await exports.run();

    await exports.reveal(NAME);

    expect(fakeOpenInOf(bed.module).launcher.plans).toEqual([
      {
        itemId: "finder",
        program: "open",
        args: ["-R", `/fake/home/Downloads/${NAME}`],
        cwd: "/",
        env: {},
      },
    ]);
  });

  it("says EXPORT.NOT_FOUND for an export no longer in Downloads", async () => {
    await expect(exports.reveal(NAME)).rejects.toMatchObject({
      code: "EXPORT.NOT_FOUND",
    });
  });
});
