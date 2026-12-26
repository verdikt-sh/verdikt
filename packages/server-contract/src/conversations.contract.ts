import { z } from "zod";

import { serverProcedure } from "./access.js";
import { conversationChunkErrors } from "./errors.js";
import { syncedIdSchema } from "./ids.js";

export const CONVERSATION_CHUNK_LARGEST_BYTES = 1024 * 1024;

export const CONVERSATION_CHUNK_LARGEST_GZIP_BYTES = 2 * 1024 * 1024;

export const CONVERSATION_COPY_LARGEST_BYTES = 256 * 1024 * 1024;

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
