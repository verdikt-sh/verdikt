import { z } from "zod";

import { serverProcedure } from "./access.js";
import { SYNC_DOCUMENT_LARGEST_BYTES } from "./document-path.js";
import { documentReadErrors, documentUploadErrors } from "./errors.js";
import { syncedIdSchema } from "./ids.js";

export const DOCUMENT_CONTENT_TYPE = "text/plain;charset=utf-8";

export const contentHashSchema = z.string().regex(/^[0-9a-f]{64}$/u);

export const documentUploadInputSchema = z.object({
  query: z.object({ hash: contentHashSchema }),
  body: z.file().max(SYNC_DOCUMENT_LARGEST_BYTES),
});

export const documentUploadedSchema = z.object({ stored: z.boolean() });

export const listedDocumentSchema = z.object({
  id: syncedIdSchema,
  path: z.string(),
  contentHash: contentHashSchema,
  size: z.number().int().min(0),
  updatedAt: z.iso.datetime(),
});

export const taskDocumentsSchema = z.object({
  documents: z.array(listedDocumentSchema),
});

export const documentContentSchema = z.object({
  headers: z.object({
    "x-content-type-options": z.literal("nosniff"),
    "cache-control": z.literal("no-store"),
    "x-verdikt-document-type": z.enum(["markdown", "html"]).catch("markdown"),
  }),
  body: z.file(),
});

export const documentsContract = {
  upload: serverProcedure
    .meta({ access: "member" })
    .route({
      method: "POST",
      path: "/documents/blobs",
      inputStructure: "detailed",
    })
    .errors(documentUploadErrors)
    .input(documentUploadInputSchema)
    .output(documentUploadedSchema),
  list: serverProcedure
    .meta({ access: "member" })
    .route({ method: "GET", path: "/documents" })
    .input(z.object({ taskId: syncedIdSchema }))
    .output(taskDocumentsSchema),
  read: serverProcedure
    .meta({ access: "member" })
    .route({
      method: "GET",
      path: "/documents/content",
      outputStructure: "detailed",
    })
    .errors(documentReadErrors)
    .input(z.object({ id: syncedIdSchema }))
    .output(documentContentSchema),
};

export type DocumentUploadInput = z.infer<typeof documentUploadInputSchema>;

export type ListedDocument = z.infer<typeof listedDocumentSchema>;

export type TaskDocuments = z.infer<typeof taskDocumentsSchema>;

export type DocumentContent = z.infer<typeof documentContentSchema>;
