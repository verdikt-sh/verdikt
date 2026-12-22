import { z } from "zod";

import { serverProcedure } from "./access.js";
import {
  DOCUMENT_KINDS,
  DOCUMENT_UPLOAD_CEILING_BYTES,
} from "./document-path.js";
import { documentReadErrors, documentUploadErrors } from "./errors.js";
import { syncedIdSchema } from "./ids.js";

export const DOCUMENT_CONTENT_TYPE = "text/plain;charset=utf-8";

export const DOCUMENT_CONTENT_SECURITY_POLICY = "sandbox; default-src 'none'";

export const DOCUMENT_BYTES_CONTENT_TYPE = "application/octet-stream";

export const documentKindSchema = z.enum(DOCUMENT_KINDS).catch("other-file");

const DOCUMENT_KIND_NAME_MAX = 32;

const DOCUMENT_KIND_NAMES_MAX = 32;

export const documentKindNamesSchema = z
  .array(z.string().max(DOCUMENT_KIND_NAME_MAX))
  .max(DOCUMENT_KIND_NAMES_MAX);

export const documentSettingsSchema = z.object({
  keptKinds: z.array(z.string()),
  maxBytes: z.number().int().min(0),
});

export const contentHashSchema = z.string().regex(/^[0-9a-f]{64}$/u);

export const documentUploadInputSchema = z.object({
  query: z.object({
    hash: contentHashSchema,
    kind: documentKindSchema.optional(),
  }),
  body: z.file().max(DOCUMENT_UPLOAD_CEILING_BYTES),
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

export const documentReadInputSchema = z.object({
  id: syncedIdSchema,
  kinds: documentKindNamesSchema.optional(),
});

export const documentContentSchema = z.object({
  headers: z.object({
    "x-content-type-options": z.literal("nosniff"),
    "cache-control": z.literal("no-store"),
    "x-verdikt-document-type": documentKindSchema,
    "content-security-policy": z
      .literal(DOCUMENT_CONTENT_SECURITY_POLICY)
      .optional(),
    "content-disposition": z.string().optional(),
  }),
  body: z.file(),
});

export const documentsContract = {
  upload: serverProcedure
    .meta({ access: "member", bodyLimitBytes: DOCUMENT_UPLOAD_CEILING_BYTES })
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
    .input(documentReadInputSchema)
    .output(documentContentSchema),
};

export type DocumentUploadInput = z.infer<typeof documentUploadInputSchema>;

export type ListedDocument = z.infer<typeof listedDocumentSchema>;

export type TaskDocuments = z.infer<typeof taskDocumentsSchema>;

export type DocumentReadInput = z.infer<typeof documentReadInputSchema>;

export type DocumentContent = z.infer<typeof documentContentSchema>;
