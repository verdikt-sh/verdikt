import { DeleteDocumentCommand } from "@repo/core/modules/document/commands/delete-document/delete-document.command";
import { CheckPathsQuery } from "@repo/core/modules/document/queries/check-paths/check-paths.query";
import type { CheckPathsResponseDto } from "@repo/core/modules/document/queries/check-paths/check-paths.response.dto";
import { ListDocumentsQuery } from "@repo/core/modules/document/queries/list-documents/list-documents.query";
import type {
  DocumentResponseDto,
  ListDocumentsResponseDto,
} from "@repo/core/modules/document/queries/list-documents/list-documents.response.dto";
import { ListWorktreeFilesQuery } from "@repo/core/modules/document/queries/list-worktree-files/list-worktree-files.query";
import type { WorktreeFileListResponseDto } from "@repo/core/modules/document/queries/list-worktree-files/list-worktree-files.response.dto";
import { ReadDocumentBytesQuery } from "@repo/core/modules/document/queries/read-document-bytes/read-document-bytes.query";
import type { DocumentBytesResponseDto } from "@repo/core/modules/document/queries/read-document-bytes/read-document-bytes.response.dto";
import { ReadDocumentQuery } from "@repo/core/modules/document/queries/read-document/read-document.query";
import type { FileContentResponseDto } from "@repo/core/modules/document/queries/read-document/read-document.response.dto";
import { ReadWorktreeFileQuery } from "@repo/core/modules/document/queries/read-worktree-file/read-worktree-file.query";
import { DocumentSharingQuery } from "@repo/core/modules/shareable-document/queries/document-sharing/document-sharing.query";
import type { DocumentSharingResponseDto } from "@repo/core/modules/shareable-document/queries/document-sharing/document-sharing.response.dto";
import type {
  CheckedPaths,
  CheckPathsInput,
  DeleteDocumentInput,
  Document,
  DocumentBytes,
  DocumentDone,
  DocumentList,
  DocumentPathInput,
  DocumentSharing,
  DocumentSharingInput,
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

function toDocument(document: DocumentResponseDto): Document {
  return {
    name: document.name,
    path: document.path,
    kind: document.kind,
    title: document.title,
    excerpt: document.excerpt,
    modifiedAt: document.modifiedAt,
    initialPrompt: document.initialPrompt,
    fingerprint: document.fingerprint,
  };
}

export function toDocumentList(list: ListDocumentsResponseDto): DocumentList {
  return {
    documents: list.documents.map(toDocument),
    variantDocuments: list.variantDocuments.map(toDocument),
  };
}

export function toDeleteDocumentCommand(
  input: DeleteDocumentInput,
): DeleteDocumentCommand {
  return new DeleteDocumentCommand({
    taskId: input.taskId,
    paths: input.paths,
  });
}

export function toDocumentDone(_done: void): DocumentDone {
  return null;
}

export function toReadDocumentBytesQuery(
  input: DocumentPathInput,
): ReadDocumentBytesQuery {
  return new ReadDocumentBytesQuery({ taskId: input.taskId, path: input.path });
}

export function toDocumentBytes(
  read: DocumentBytesResponseDto | null,
): DocumentBytes {
  if (read === null) {
    return null;
  }
  return {
    file: new File([Uint8Array.from(read.bytes)], read.name, {
      type: read.mediaType,
    }),
    mediaType: read.mediaType,
    size: read.size,
  };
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

export function toDocumentSharingQuery(
  input: DocumentSharingInput,
): DocumentSharingQuery {
  return new DocumentSharingQuery({ taskId: input.taskId });
}

export function toDocumentSharing(
  sharing: DocumentSharingResponseDto,
): DocumentSharing {
  return {
    items: sharing.items.map(({ name, kind, notShared, maxBytes }) => ({
      name,
      kind,
      notShared,
      maxBytes,
    })),
  };
}
