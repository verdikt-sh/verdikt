import { eventIterator, oc } from "@orpc/contract";
import { z } from "zod";

export const documentKindSchema = z.enum([
  "markdown",
  "html",
  "image",
  "pdf",
  "other-file",
]);

export const documentSchema = z.strictObject({
  name: z.string(),
  path: z.string(),
  kind: documentKindSchema,
  title: z.string(),
  excerpt: z.string(),
  modifiedAt: z.iso.datetime(),
  initialPrompt: z.boolean(),
  fingerprint: z.string().nullable(),
});

export const documentListSchema = z.strictObject({
  documents: z.array(documentSchema),
  variantDocuments: z.array(documentSchema),
});

export const listDocumentsInputSchema = z.object({
  taskId: z.uuid(),
});

export const watchDocumentListInputSchema = z.object({
  taskId: z.uuid(),
  after: z.number().int().min(0),
});

export const documentListChangeSchema = z.strictObject({
  documents: z.array(documentSchema),
  variantDocuments: z.array(documentSchema),
  next: z.number().int(),
});

export const documentPathInputSchema = z.object({
  taskId: z.uuid(),
  path: z.string().min(1).max(1024),
});

export const deleteDocumentInputSchema = z.object({
  taskId: z.uuid(),
  paths: z.array(z.string().min(1).max(1024)).min(1).max(500),
});

export const documentDoneSchema = z.null();

export const documentBytesSchema = z
  .strictObject({
    file: z.file(),
    mediaType: z.string(),
    size: z.number().int().min(0),
  })
  .nullable();

export const fileKindSchema = z.enum(["markdown", "html", "text", "other"]);

export const fileContentSchema = z.strictObject({
  kind: fileKindSchema,
  size: z.number().int().min(0),
  modifiedAt: z.iso.datetime(),
  content: z.string().nullable(),
  fingerprint: z.string().nullable(),
  tooLarge: z.boolean(),
});

export const fileReadSchema = fileContentSchema.nullable();

export const readDocumentInputSchema = z.object({
  taskId: z.uuid(),
  name: z.string().min(1).max(1024),
});

export const readWorktreeFileInputSchema = z.object({
  taskId: z.uuid(),
  path: z.string().min(1).max(1024),
});

export const checkPathsInputSchema = z.object({
  taskId: z.uuid(),
  paths: z.array(z.string().min(1).max(1024)).max(500),
});

export const checkedPathSchema = z.strictObject({
  path: z.string(),
  kind: fileKindSchema.nullable(),
});

export const checkedPathsSchema = z.strictObject({
  paths: z.array(checkedPathSchema),
});

export const documentSharingInputSchema = z.object({
  taskId: z.uuid(),
});

export const notSharedDocumentSchema = z.strictObject({
  name: z.string(),
  kind: documentKindSchema,
  notShared: z.enum(["kind", "size"]),
  maxBytes: z.number().int().nonnegative(),
});

export const documentSharingSchema = z.strictObject({
  items: z.array(notSharedDocumentSchema),
});

export const listWorktreeFilesInputSchema = z.object({
  taskId: z.uuid(),
});

export const watchWorktreeFilesInputSchema = z.object({
  taskId: z.uuid(),
  after: z.number().int().min(0),
});

export const worktreeFileListSchema = z.strictObject({
  files: z.array(z.string()),
  truncated: z.boolean(),
  next: z.number().int(),
});

export const documentContract = {
  list: oc.input(listDocumentsInputSchema).output(documentListSchema),
  watchList: oc
    .input(watchDocumentListInputSchema)
    .output(eventIterator(documentListChangeSchema)),
  read: oc.input(readDocumentInputSchema).output(fileReadSchema),
  readFile: oc.input(readWorktreeFileInputSchema).output(fileReadSchema),
  checkPaths: oc.input(checkPathsInputSchema).output(checkedPathsSchema),
  listFiles: oc
    .input(listWorktreeFilesInputSchema)
    .output(worktreeFileListSchema),
  watchFiles: oc
    .input(watchWorktreeFilesInputSchema)
    .output(eventIterator(worktreeFileListSchema)),
  delete: oc.input(deleteDocumentInputSchema).output(documentDoneSchema),
  readBytes: oc.input(documentPathInputSchema).output(documentBytesSchema),
  sharing: oc.input(documentSharingInputSchema).output(documentSharingSchema),
};

export type DocumentKind = z.infer<typeof documentKindSchema>;
export type Document = z.infer<typeof documentSchema>;
export type DocumentList = z.infer<typeof documentListSchema>;
export type ListDocumentsInput = z.infer<typeof listDocumentsInputSchema>;
export type WatchDocumentListInput = z.infer<
  typeof watchDocumentListInputSchema
>;
export type DocumentListChange = z.infer<typeof documentListChangeSchema>;
export type FileKind = z.infer<typeof fileKindSchema>;
export type FileContent = z.infer<typeof fileContentSchema>;
export type FileRead = z.infer<typeof fileReadSchema>;
export type ReadDocumentInput = z.infer<typeof readDocumentInputSchema>;
export type ReadWorktreeFileInput = z.infer<typeof readWorktreeFileInputSchema>;
export type CheckPathsInput = z.infer<typeof checkPathsInputSchema>;
export type CheckedPath = z.infer<typeof checkedPathSchema>;
export type CheckedPaths = z.infer<typeof checkedPathsSchema>;
export type ListWorktreeFilesInput = z.infer<
  typeof listWorktreeFilesInputSchema
>;
export type WatchWorktreeFilesInput = z.infer<
  typeof watchWorktreeFilesInputSchema
>;
export type WorktreeFileList = z.infer<typeof worktreeFileListSchema>;
export type DocumentPathInput = z.infer<typeof documentPathInputSchema>;
export type DeleteDocumentInput = z.infer<typeof deleteDocumentInputSchema>;
export type DocumentDone = z.infer<typeof documentDoneSchema>;
export type DocumentBytes = z.infer<typeof documentBytesSchema>;
export type DocumentSharingInput = z.infer<typeof documentSharingInputSchema>;
export type NotSharedDocument = z.infer<typeof notSharedDocumentSchema>;
export type DocumentSharing = z.infer<typeof documentSharingSchema>;
