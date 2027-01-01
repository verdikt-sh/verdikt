import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { isSideFilePath } from "@repo/server-contract/conversations.contract";
import { z } from "zod";

export const CONVERSATION_MANIFEST_VERSION = 2;

const sourceSchema = z.object({ size: z.number(), mtimeMs: z.number() });

const keptSideSchema = z.object({
  path: z.string().refine(isSideFilePath),
  bytes: z.number(),
  stored: z.number(),
  hash: z.string(),
  isDatabase: z.boolean(),
  source: sourceSchema,
});

const besideSchema = z.object({
  conversation: z.object({ bytes: z.number() }),
  files: z.array(keptSideSchema),
  folders: z.record(z.string(), z.string()),
  mentioned: z.array(z.string()),
  leftBehind: z.array(
    z.object({ path: z.string(), why: z.enum(["too-large", "unreadable"]) }),
  ),
});

export type KeptSide = z.infer<typeof keptSideSchema>;

export type KeptBeside = z.infer<typeof besideSchema>;

const manifestSchema = z.object({
  version: z.literal(CONVERSATION_MANIFEST_VERSION),
  conversationId: z.string(),
  file: z.string(),
  copy: z.string().regex(/^[\w-]+$/u),
  copiedAt: z.iso.datetime(),
  source: sourceSchema,
  bytes: z.number(),
  beside: besideSchema.nullable(),
});

const firstManifestSchema = manifestSchema
  .extend({ version: z.literal(1), beside: besideSchema.optional() })
  .transform(({ beside, ...manifest }): ConversationManifest => ({
    ...manifest,
    version: CONVERSATION_MANIFEST_VERSION,
    beside: beside ?? null,
  }));

export const conversationManifestSchema = z.union([
  manifestSchema,
  firstManifestSchema,
]);

export type ConversationManifest = z.infer<typeof manifestSchema>;

const leavingFilesSchema = z.object({
  sessionId: z.string(),
  files: z.array(z.object({ from: z.string(), to: z.string() })),
  folders: z.array(z.string()),
});

export const leavingFilesJson = versionedJson(leavingFilesSchema);

export type LeavingFiles = z.infer<typeof leavingFilesSchema>;
