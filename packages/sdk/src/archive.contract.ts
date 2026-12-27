import { oc } from "@orpc/contract";
import { z } from "zod";

import {
  documentBytesSchema,
  documentKindSchema,
  documentPathInputSchema,
  fileContentSchema,
} from "./document.contract.js";
import { agentNameSchema } from "./flow-run-step.js";

export const readArchivedTaskInputSchema = z.object({ taskId: z.uuid() });

export const readConversationInputSchema = z.object({ sessionId: z.uuid() });

export const archivedTaskSessionSchema = z.strictObject({
  id: z.uuid(),
  title: z.string(),
  agent: agentNameSchema,
  lastActiveAt: z.iso.datetime(),
  hasConversation: z.boolean(),
});

export const archivedConversationSchema = z.strictObject({
  sessionId: z.uuid(),
  flowId: z.string(),
  flowName: z.string(),
  request: z.string(),
});

export const archivedTaskViewSchema = z.strictObject({
  id: z.uuid(),
  title: z.string(),
  repoName: z.string(),
  branch: z.string().nullable(),
  orgId: z.uuid().nullable(),
  files: z.enum(["gone", "here", "checkout"]),
  archivedAt: z.iso.datetime(),
  sessions: z.array(archivedTaskSessionSchema),
  flowConversation: archivedConversationSchema.nullable(),
});

export const archivedTaskReadSchema = archivedTaskViewSchema.nullable();

export const archivedDocumentSchema = z.strictObject({
  path: z.string(),
  kind: documentKindSchema,
  title: z.string(),
  excerpt: z.string(),
  initialPrompt: z.boolean(),
});

export const archivedDocumentsSchema = z.strictObject({
  place: z.enum(["here", "server", "unreachable"]),
  documents: z.array(archivedDocumentSchema),
});

export const archivedFileSchema = fileContentSchema.omit({ modifiedAt: true });

export const archivedDocumentReadSchema = z.strictObject({
  kind: z.enum(["read", "missing", "unreachable"]),
  file: archivedFileSchema.nullable(),
});

export const conversationMessageSchema = z.strictObject({
  from: z.enum(["user", "assistant"]),
  text: z.string(),
});

export const conversationReadSchema = z
  .strictObject({
    messages: z.array(conversationMessageSchema),
    whole: z.boolean(),
  })
  .nullable();

export const archiveContract = {
  task: oc.input(readArchivedTaskInputSchema).output(archivedTaskReadSchema),
  documents: oc
    .input(readArchivedTaskInputSchema)
    .output(archivedDocumentsSchema),
  readDocument: oc
    .input(documentPathInputSchema)
    .output(archivedDocumentReadSchema),
  readDocumentBytes: oc
    .input(documentPathInputSchema)
    .output(documentBytesSchema),
  conversation: oc
    .input(readConversationInputSchema)
    .output(conversationReadSchema),
};

export type ReadArchivedTaskInput = z.infer<typeof readArchivedTaskInputSchema>;
export type ReadConversationInput = z.infer<typeof readConversationInputSchema>;
export type ArchivedTaskSession = z.infer<typeof archivedTaskSessionSchema>;
export type ArchivedConversation = z.infer<typeof archivedConversationSchema>;
export type ArchivedTaskView = z.infer<typeof archivedTaskViewSchema>;
export type ArchivedTaskRead = z.infer<typeof archivedTaskReadSchema>;
export type ArchivedFile = z.infer<typeof archivedFileSchema>;
export type ArchivedDocument = z.infer<typeof archivedDocumentSchema>;
export type ArchivedDocuments = z.infer<typeof archivedDocumentsSchema>;
export type ArchivedDocumentRead = z.infer<typeof archivedDocumentReadSchema>;
export type ConversationMessage = z.infer<typeof conversationMessageSchema>;
export type ConversationRead = z.infer<typeof conversationReadSchema>;
