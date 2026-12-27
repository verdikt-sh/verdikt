import { z } from "zod";

import { serverProcedure } from "./access.js";
import { conversationChunkErrors, conversationReadErrors } from "./errors.js";
import { syncedIdSchema } from "./ids.js";

export const CONVERSATION_CHUNK_LARGEST_BYTES = 1024 * 1024;

export const CONVERSATION_CHUNK_LARGEST_GZIP_BYTES = 2 * 1024 * 1024;

export const CONVERSATION_COPY_LARGEST_BYTES = 256 * 1024 * 1024;

export const CONVERSATION_COPIES_PAGE = 100;

export const CONVERSATION_COPIES_SESSIONS_MAX = 100;

export const CONVERSATION_CHUNK_CONTENT_TYPE = "application/gzip";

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
    hash: z.string().regex(/^[0-9a-f]{64}$/u),
  }),
  body: z.file().max(CONVERSATION_CHUNK_LARGEST_GZIP_BYTES),
});

export const conversationChunkStoredSchema = z.object({ stored: z.boolean() });

export const conversationCopiesDeletionSchema = z.object({
  taskId: syncedIdSchema,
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
    "x-verdikt-chunk-hash": z.string().regex(/^[0-9a-f]{64}$/u),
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
  deleteCopies: serverProcedure
    .meta({ access: "member" })
    .route({ method: "POST", path: "/conversations/delete" })
    .input(conversationCopiesDeletionSchema)
    .output(z.object({})),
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

export type ConversationCopiesDeletion = z.infer<
  typeof conversationCopiesDeletionSchema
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
