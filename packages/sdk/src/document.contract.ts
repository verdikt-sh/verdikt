import { eventIterator, oc } from "@orpc/contract";
import { z } from "zod";

export const documentKindSchema = z.enum(["markdown", "html"]);

export const documentSchema = z.strictObject({
  name: z.string(),
  path: z.string(),
  kind: documentKindSchema,
  title: z.string(),
  excerpt: z.string(),
  modifiedAt: z.iso.datetime(),
  addedAt: z.iso.datetime().nullable(),
  initialPrompt: z.boolean(),
});

export const documentOfferSchema = z.strictObject({
  path: z.string(),
  modifiedAt: z.iso.datetime(),
});

export const documentListSchema = z.strictObject({
  documents: z.array(documentSchema),
  offers: z.array(documentOfferSchema),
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
  offers: z.array(documentOfferSchema),
  next: z.number().int(),
});

export const documentPathInputSchema = z.object({
  taskId: z.uuid(),
  path: z.string().min(1).max(1024),
});

export const documentDoneSchema = z.null();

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
  add: oc.input(documentPathInputSchema).output(documentDoneSchema),
  removeAdded: oc.input(documentPathInputSchema).output(documentDoneSchema),
  dismissOffer: oc.input(documentPathInputSchema).output(documentDoneSchema),
  delete: oc.input(documentPathInputSchema).output(documentDoneSchema),
};

export type DocumentKind = z.infer<typeof documentKindSchema>;
export type Document = z.infer<typeof documentSchema>;
export type DocumentOffer = z.infer<typeof documentOfferSchema>;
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
export type DocumentDone = z.infer<typeof documentDoneSchema>;
