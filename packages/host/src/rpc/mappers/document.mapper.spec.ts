import { DeleteDocumentCommand } from "@repo/core/modules/document/commands/delete-document/delete-document.command";
import { CheckPathsQuery } from "@repo/core/modules/document/queries/check-paths/check-paths.query";
import type { CheckPathsResponseDto } from "@repo/core/modules/document/queries/check-paths/check-paths.response.dto";
import type { ListDocumentsResponseDto } from "@repo/core/modules/document/queries/list-documents/list-documents.response.dto";
import { ListWorktreeFilesQuery } from "@repo/core/modules/document/queries/list-worktree-files/list-worktree-files.query";
import type { WorktreeFileListResponseDto } from "@repo/core/modules/document/queries/list-worktree-files/list-worktree-files.response.dto";
import { ReadDocumentQuery } from "@repo/core/modules/document/queries/read-document/read-document.query";
import type { FileContentResponseDto } from "@repo/core/modules/document/queries/read-document/read-document.response.dto";
import { ReadWorktreeFileQuery } from "@repo/core/modules/document/queries/read-worktree-file/read-worktree-file.query";
import {
  toCheckedPaths,
  toCheckPathsQuery,
  toDeleteDocumentCommand,
  toDocumentDone,
  toDocumentList,
  toFileRead,
  toListWorktreeFilesQuery,
  toReadDocumentQuery,
  toReadWorktreeFileQuery,
  toWorktreeFileList,
} from "@repo/host/rpc/mappers/document.mapper";
import type {
  CheckedPaths,
  DocumentList,
  FileRead,
  WorktreeFileList,
} from "@repo/sdk";
import { expect, expectTypeOf, it } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";

const CONTENT: FileContentResponseDto = {
  kind: "markdown",
  size: 6,
  modifiedAt: "2026-11-10T08:00:00.000Z",
  content: "# Plan",
  fingerprint: "1ee55b7a",
  tooLarge: false,
};

it("describes a file read and checked paths the same way in core and in the contract", () => {
  expectTypeOf<FileRead>().toEqualTypeOf<FileContentResponseDto | null>();
  expectTypeOf<CheckedPaths>().toEqualTypeOf<CheckPathsResponseDto>();
});

it("asks for the document or the file the page names", () => {
  const document = toReadDocumentQuery({ taskId: TASK_ID, name: "plan.md" });
  const file = toReadWorktreeFileQuery({ taskId: TASK_ID, path: "src/a.ts" });
  const checked = toCheckPathsQuery({ taskId: TASK_ID, paths: ["a", "b"] });

  expect(document).toBeInstanceOf(ReadDocumentQuery);
  expect(document.props).toEqual({ taskId: TASK_ID, name: "plan.md" });
  expect(file).toBeInstanceOf(ReadWorktreeFileQuery);
  expect(file.props).toEqual({ taskId: TASK_ID, path: "src/a.ts" });
  expect(checked).toBeInstanceOf(CheckPathsQuery);
  expect(checked.props).toEqual({ taskId: TASK_ID, paths: ["a", "b"] });
});

it("passes a file read through, or none", () => {
  expect(toFileRead(CONTENT)).toEqual(CONTENT);
  expect(toFileRead(null)).toBeNull();
});

it("passes each checked path through, in order", () => {
  const paths = [
    { path: "b.md", kind: "markdown" as const },
    { path: "a.ts", kind: null },
  ];

  expect(toCheckedPaths({ paths })).toEqual({ paths });
});

it("asks for a worktree's files and passes the list through", () => {
  expectTypeOf<WorktreeFileList>().toEqualTypeOf<WorktreeFileListResponseDto>();
  const query = toListWorktreeFilesQuery({ taskId: TASK_ID });
  const list = { files: ["src/a.ts"], truncated: true, next: 3 };

  expect(query).toBeInstanceOf(ListWorktreeFilesQuery);
  expect(query.props).toEqual({ taskId: TASK_ID });
  expect(toWorktreeFileList(list)).toEqual(list);
});

it("passes the documents with their paths through", () => {
  expectTypeOf<DocumentList>().toEqualTypeOf<ListDocumentsResponseDto>();
  const list: ListDocumentsResponseDto = {
    documents: [
      {
        name: "plan.md",
        path: ".verdikt/tasks/fix-the-login/plan.md",
        kind: "markdown",
        title: "Plan",
        excerpt: "",
        modifiedAt: "2026-11-10T08:00:00.000Z",
        initialPrompt: false,
        fingerprint: null,
      },
    ],
    variantDocuments: [
      {
        name: "plan.md",
        path: ".verdikt/runs/r1/try/terse/plan.md",
        kind: "markdown",
        title: "Terse plan",
        excerpt: "",
        modifiedAt: "2026-11-10T08:00:00.000Z",
        initialPrompt: false,
        fingerprint: "f1",
      },
    ],
  };

  expect(toDocumentList(list)).toEqual(list);
});

it("asks to delete a document of the task folder, and answers nothing", () => {
  const command = toDeleteDocumentCommand({
    taskId: TASK_ID,
    paths: [".verdikt/tasks/fix-the-login/plan.md"],
  });

  expect(command).toBeInstanceOf(DeleteDocumentCommand);
  expect(command.props).toEqual({
    taskId: TASK_ID,
    paths: [".verdikt/tasks/fix-the-login/plan.md"],
  });
  expect(toDocumentDone(undefined)).toBeNull();
});
