import { z } from "zod";

import { serverProcedure } from "./access.js";
import { contentHashSchema } from "./documents.contract.js";
import { conversationChunkErrors, conversationReadErrors } from "./errors.js";
import { syncedIdSchema } from "./ids.js";

export const CONVERSATION_CHUNK_LARGEST_BYTES = 1024 * 1024;

export const CONVERSATION_CHUNK_LARGEST_GZIP_BYTES = 2 * 1024 * 1024;

export const CONVERSATION_COPY_LARGEST_BYTES = 256 * 1024 * 1024;

export const CONVERSATION_SIDE_FILE_LARGEST_BYTES =
  CONVERSATION_COPY_LARGEST_BYTES;

export const CONVERSATION_SIDE_FILES_LARGEST_BYTES = 1024 * 1024 * 1024;

export const CONVERSATION_SIDE_FILES_MAX = 5000;

export const CONVERSATION_SIDE_FILES_PAGE = 500;

export const CONVERSATION_COPIES_PAGE = 100;

export const CONVERSATION_COPIES_SESSIONS_MAX = 100;

export const CONVERSATION_COPIES_MARKED_MAX = 500;

export const CONVERSATION_CHUNK_CONTENT_TYPE = "application/gzip";

const SIDE_FILE_PATH_MAX = 1024;

const SIDE_FILE_PATH =
  /^(?!\/)(?!.*\/\/)(?!.*\/$)(?!(?:.*\/)?\.{1,2}(?:\/|$))[^\p{Cc}\\]+$/u;

export function isSideFilePath(path: string): boolean {
  return path.length <= SIDE_FILE_PATH_MAX && SIDE_FILE_PATH.test(path);
}

const sideFilePathSchema = z
  .string()
  .max(SIDE_FILE_PATH_MAX)
  .regex(SIDE_FILE_PATH);

const conversationIdSchema = z.string().min(1).max(200);

const sessionIdSchema = z.uuid();

export const conversationChunkInputSchema = z.object({
  query: z.object({
    copy: z.uuid(),
    conversation: conversationIdSchema,
    session: sessionIdSchema,
    task: syncedIdSchema,
    seq: z.coerce.number().int().min(0),
    start: z.coerce.number().int().min(0),
    hash: contentHashSchema,
  }),
  body: z.file().max(CONVERSATION_CHUNK_LARGEST_GZIP_BYTES),
});

export const conversationChunkStoredSchema = z.object({ stored: z.boolean() });

export const conversationSideChunkInputSchema = z.object({
  query: z.object({
    copy: z.uuid(),
    file: z.uuid(),
    path: sideFilePathSchema,
    seq: z.coerce.number().int().min(0),
    start: z.coerce.number().int().min(0),
    hash: contentHashSchema,
    whole: contentHashSchema.optional(),
  }),
  body: z.file().max(CONVERSATION_CHUNK_LARGEST_GZIP_BYTES),
});

export const conversationSideFilesInputSchema = z.object({
  copy: z.uuid(),
  cursor: z.uuid().optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(CONVERSATION_SIDE_FILES_PAGE)
    .default(CONVERSATION_SIDE_FILES_PAGE),
});

export const conversationSideFilesSchema = z.object({
  files: z.array(
    z.object({
      id: z.uuid(),
      path: sideFilePathSchema,
      chunks: z.number().int().min(0),
      bytes: z.number().int().min(0),
      hash: contentHashSchema,
      complete: z.boolean(),
    }),
  ),
  nextCursor: z.uuid().nullable(),
});

export const conversationCopiesDeletionSchema = z.object({
  taskId: syncedIdSchema,
});

export const conversationCopiesMovedInputSchema = z.object({
  copyIds: z.array(z.uuid()).min(1).max(CONVERSATION_COPIES_MARKED_MAX),
  isMoved: z.boolean(),
});

export const conversationCopiesMovedSchema = z.object({
  copyIds: z.array(z.uuid()),
});

export const conversationCopiesInputSchema = z.object({
  sessions: z
    .array(sessionIdSchema)
    .min(1)
    .max(CONVERSATION_COPIES_SESSIONS_MAX),
  cursor: z.uuid().optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(CONVERSATION_COPIES_PAGE)
    .default(CONVERSATION_COPIES_PAGE),
});

export const listedConversationCopySchema = z.object({
  id: z.uuid(),
  conversation: conversationIdSchema,
  session: sessionIdSchema,
  chunks: z.number().int().min(0),
  bytes: z.number().int().min(0),
  complete: z.boolean(),
  updatedAt: z.iso.datetime(),
});

export const conversationCopiesSchema = z.object({
  copies: z.array(listedConversationCopySchema),
  nextCursor: z.uuid().nullable(),
});

export const conversationChunkReadInputSchema = z.object({
  copy: z.uuid(),
  seq: z.coerce.number().int().min(0),
});

export const conversationChunkContentSchema = z.object({
  headers: z.object({
    "x-content-type-options": z.literal("nosniff"),
    "cache-control": z.literal("no-store"),
    "content-disposition": z.string(),
    "x-verdikt-chunk-hash": contentHashSchema,
  }),
  body: z.file(),
});

export const conversationsContract = {
  appendChunk: serverProcedure
    .meta({ access: "member" })
    .route({
      method: "POST",
      path: "/conversations/chunks",
      inputStructure: "detailed",
    })
    .errors(conversationChunkErrors)
    .input(conversationChunkInputSchema)
    .output(conversationChunkStoredSchema),
  appendSideChunk: serverProcedure
    .meta({ access: "member" })
    .route({
      method: "POST",
      path: "/conversations/side-files/chunks",
      inputStructure: "detailed",
    })
    .errors(conversationChunkErrors)
    .input(conversationSideChunkInputSchema)
    .output(conversationChunkStoredSchema),
  listSideFiles: serverProcedure
    .meta({ access: "member" })
    .route({ method: "GET", path: "/conversations/side-files" })
    .errors(conversationReadErrors)
    .input(conversationSideFilesInputSchema)
    .output(conversationSideFilesSchema),
  deleteCopies: serverProcedure
    .meta({ access: "member" })
    .route({ method: "POST", path: "/conversations/delete" })
    .input(conversationCopiesDeletionSchema)
    .output(z.object({})),
  markMoved: serverProcedure
    .meta({ access: "member" })
    .route({ method: "POST", path: "/conversations/moved" })
    .input(conversationCopiesMovedInputSchema)
    .output(conversationCopiesMovedSchema),
  listCopies: serverProcedure
    .meta({ access: "member" })
    .route({ method: "GET", path: "/conversations/copies" })
    .input(conversationCopiesInputSchema)
    .output(conversationCopiesSchema),
  readChunk: serverProcedure
    .meta({ access: "member" })
    .route({
      method: "GET",
      path: "/conversations/copies/content",
      outputStructure: "detailed",
    })
    .errors(conversationReadErrors)
    .input(conversationChunkReadInputSchema)
    .output(conversationChunkContentSchema),
};

export type ConversationChunkInput = z.infer<
  typeof conversationChunkInputSchema
>;

export type ConversationSideChunkInput = z.infer<
  typeof conversationSideChunkInputSchema
>;

export type ConversationSideFilesInput = z.infer<
  typeof conversationSideFilesInputSchema
>;

export type ConversationSideFiles = z.infer<typeof conversationSideFilesSchema>;

export type ConversationCopiesDeletion = z.infer<
  typeof conversationCopiesDeletionSchema
>;

export type ConversationCopiesMovedInput = z.infer<
  typeof conversationCopiesMovedInputSchema
>;

export type ConversationCopiesMoved = z.infer<
  typeof conversationCopiesMovedSchema
>;

export type ConversationChunkStored = z.infer<
  typeof conversationChunkStoredSchema
>;

export type ConversationCopiesInput = z.infer<
  typeof conversationCopiesInputSchema
>;

export type ConversationCopies = z.infer<typeof conversationCopiesSchema>;

export type ConversationChunkReadInput = z.infer<
  typeof conversationChunkReadInputSchema
>;

export type ConversationChunkContent = z.infer<
  typeof conversationChunkContentSchema
>;
