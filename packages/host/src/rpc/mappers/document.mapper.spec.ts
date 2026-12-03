import { AddDocumentCommand } from "@repo/core/modules/document/commands/add-document/add-document.command";
import { DeleteDocumentCommand } from "@repo/core/modules/document/commands/delete-document/delete-document.command";
import { DismissDocumentOfferCommand } from "@repo/core/modules/document/commands/dismiss-document-offer/dismiss-document-offer.command";
import { RemoveAddedDocumentCommand } from "@repo/core/modules/document/commands/remove-added-document/remove-added-document.command";
import { CheckPathsQuery } from "@repo/core/modules/document/queries/check-paths/check-paths.query";
import type { CheckPathsResponseDto } from "@repo/core/modules/document/queries/check-paths/check-paths.response.dto";
import type { ListDocumentsResponseDto } from "@repo/core/modules/document/queries/list-documents/list-documents.response.dto";
import { ListWorktreeFilesQuery } from "@repo/core/modules/document/queries/list-worktree-files/list-worktree-files.query";
import type { WorktreeFileListResponseDto } from "@repo/core/modules/document/queries/list-worktree-files/list-worktree-files.response.dto";
import { ReadDocumentQuery } from "@repo/core/modules/document/queries/read-document/read-document.query";
import type { FileContentResponseDto } from "@repo/core/modules/document/queries/read-document/read-document.response.dto";
import { ReadWorktreeFileQuery } from "@repo/core/modules/document/queries/read-worktree-file/read-worktree-file.query";
import {
  toAddDocumentCommand,
  toCheckedPaths,
  toCheckPathsQuery,
  toDeleteDocumentCommand,
  toDocumentDone,
  toDocumentList,
  toFileRead,
  toListWorktreeFilesQuery,
  toReadDocumentQuery,
  toReadWorktreeFileQuery,
  toRemoveAddedDocumentCommand,
  toDismissDocumentOfferCommand,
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

it("passes the documents with their paths, and the offers, through", () => {
  expectTypeOf<DocumentList>().toEqualTypeOf<ListDocumentsResponseDto>();
  const list: ListDocumentsResponseDto = {
    documents: [
      {
        name: "docs/rate-limits.md",
        path: "docs/rate-limits.md",
        kind: "markdown",
        title: "Rate limits",
        excerpt: "",
        modifiedAt: "2026-11-10T08:00:00.000Z",
        addedAt: "2026-11-12T08:00:00.000Z",
        initialPrompt: false,
      },
    ],
    offers: [{ path: "docs/b.md", modifiedAt: "2026-11-10T08:00:00.000Z" }],
  };

  expect(toDocumentList(list)).toEqual(list);
});

it("asks to dismiss an offer", () => {
  const dismiss = toDismissDocumentOfferCommand({
    taskId: TASK_ID,
    path: "docs/a.md",
  });

  expect(dismiss).toBeInstanceOf(DismissDocumentOfferCommand);
  expect(dismiss.props).toEqual({ taskId: TASK_ID, path: "docs/a.md" });
});

it("asks to delete a document of the task folder", () => {
  const command = toDeleteDocumentCommand({
    taskId: TASK_ID,
    path: ".verdikt/tasks/fix-the-login/plan.md",
  });

  expect(command).toBeInstanceOf(DeleteDocumentCommand);
  expect(command.props).toEqual({
    taskId: TASK_ID,
    path: ".verdikt/tasks/fix-the-login/plan.md",
  });
});

it("asks to add a file or to undo it, and answers nothing", () => {
  const add = toAddDocumentCommand({ taskId: TASK_ID, path: "docs/a.md" });
  const undo = toRemoveAddedDocumentCommand({
    taskId: TASK_ID,
    path: "docs/a.md",
  });

  expect(add).toBeInstanceOf(AddDocumentCommand);
  expect(add.props).toEqual({ taskId: TASK_ID, path: "docs/a.md" });
  expect(undo).toBeInstanceOf(RemoveAddedDocumentCommand);
  expect(undo.props).toEqual({ taskId: TASK_ID, path: "docs/a.md" });
  expect(toDocumentDone(undefined)).toBeNull();
});
