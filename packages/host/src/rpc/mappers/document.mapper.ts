import { AddDocumentCommand } from "@repo/core/modules/document/commands/add-document/add-document.command";
import { DeleteDocumentCommand } from "@repo/core/modules/document/commands/delete-document/delete-document.command";
import { DismissDocumentOfferCommand } from "@repo/core/modules/document/commands/dismiss-document-offer/dismiss-document-offer.command";
import { RemoveAddedDocumentCommand } from "@repo/core/modules/document/commands/remove-added-document/remove-added-document.command";
import { CheckPathsQuery } from "@repo/core/modules/document/queries/check-paths/check-paths.query";
import type { CheckPathsResponseDto } from "@repo/core/modules/document/queries/check-paths/check-paths.response.dto";
import { ListDocumentsQuery } from "@repo/core/modules/document/queries/list-documents/list-documents.query";
import type { ListDocumentsResponseDto } from "@repo/core/modules/document/queries/list-documents/list-documents.response.dto";
import { ListWorktreeFilesQuery } from "@repo/core/modules/document/queries/list-worktree-files/list-worktree-files.query";
import type { WorktreeFileListResponseDto } from "@repo/core/modules/document/queries/list-worktree-files/list-worktree-files.response.dto";
import { ReadDocumentQuery } from "@repo/core/modules/document/queries/read-document/read-document.query";
import type { FileContentResponseDto } from "@repo/core/modules/document/queries/read-document/read-document.response.dto";
import { ReadWorktreeFileQuery } from "@repo/core/modules/document/queries/read-worktree-file/read-worktree-file.query";
import type {
  CheckedPaths,
  CheckPathsInput,
  DocumentDone,
  DocumentList,
  DocumentPathInput,
  FileRead,
  ListDocumentsInput,
  ListWorktreeFilesInput,
  ReadDocumentInput,
  ReadWorktreeFileInput,
  WorktreeFileList,
} from "@repo/sdk";

export function toListDocumentsQuery(
  input: ListDocumentsInput,
): ListDocumentsQuery {
  return new ListDocumentsQuery({ taskId: input.taskId });
}

export function toDocumentList(list: ListDocumentsResponseDto): DocumentList {
  return {
    documents: list.documents.map((document) => ({
      name: document.name,
      path: document.path,
      kind: document.kind,
      title: document.title,
      excerpt: document.excerpt,
      modifiedAt: document.modifiedAt,
      addedAt: document.addedAt,
      initialPrompt: document.initialPrompt,
    })),
    offers: list.offers.map((offer) => ({
      path: offer.path,
      modifiedAt: offer.modifiedAt,
    })),
  };
}

export function toAddDocumentCommand(
  input: DocumentPathInput,
): AddDocumentCommand {
  return new AddDocumentCommand({ taskId: input.taskId, path: input.path });
}

export function toDeleteDocumentCommand(
  input: DocumentPathInput,
): DeleteDocumentCommand {
  return new DeleteDocumentCommand({ taskId: input.taskId, path: input.path });
}

export function toRemoveAddedDocumentCommand(
  input: DocumentPathInput,
): RemoveAddedDocumentCommand {
  return new RemoveAddedDocumentCommand({
    taskId: input.taskId,
    path: input.path,
  });
}

export function toDismissDocumentOfferCommand(
  input: DocumentPathInput,
): DismissDocumentOfferCommand {
  return new DismissDocumentOfferCommand({
    taskId: input.taskId,
    path: input.path,
  });
}

export function toDocumentDone(_done: void): DocumentDone {
  return null;
}

export function toReadDocumentQuery(
  input: ReadDocumentInput,
): ReadDocumentQuery {
  return new ReadDocumentQuery({ taskId: input.taskId, name: input.name });
}

export function toReadWorktreeFileQuery(
  input: ReadWorktreeFileInput,
): ReadWorktreeFileQuery {
  return new ReadWorktreeFileQuery({ taskId: input.taskId, path: input.path });
}

export function toFileRead(file: FileContentResponseDto | null): FileRead {
  if (file === null) {
    return null;
  }
  return {
    kind: file.kind,
    size: file.size,
    modifiedAt: file.modifiedAt,
    content: file.content,
    fingerprint: file.fingerprint,
    tooLarge: file.tooLarge,
  };
}

export function toCheckPathsQuery(input: CheckPathsInput): CheckPathsQuery {
  return new CheckPathsQuery({ taskId: input.taskId, paths: input.paths });
}

export function toCheckedPaths(checked: CheckPathsResponseDto): CheckedPaths {
  return {
    paths: checked.paths.map((path) => ({ path: path.path, kind: path.kind })),
  };
}

export function toListWorktreeFilesQuery(
  input: ListWorktreeFilesInput,
): ListWorktreeFilesQuery {
  return new ListWorktreeFilesQuery({ taskId: input.taskId });
}

export function toWorktreeFileList(
  list: WorktreeFileListResponseDto,
): WorktreeFileList {
  return { files: list.files, truncated: list.truncated, next: list.next };
}
