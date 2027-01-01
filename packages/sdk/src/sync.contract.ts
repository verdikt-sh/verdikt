import { eventIterator, oc } from "@orpc/contract";
import { z } from "zod";

export const syncSentSchema = z.strictObject({
  sent: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
});

export const syncStatusSchema = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("solo") }),
  z.strictObject({
    state: z.literal("uploading"),
    again: z.boolean(),
    tasks: syncSentSchema,
    documents: syncSentSchema,
    percent: z.number().int().min(0).max(100),
  }),
  z.strictObject({ state: z.literal("syncing") }),
  z.strictObject({ state: z.literal("synced") }),
  z.strictObject({
    state: z.literal("offline"),
    waiting: z.number().int().nonnegative(),
    lastSyncedAt: z.iso.datetime().nullable(),
  }),
  z.strictObject({
    state: z.literal("paused"),
    waiting: z.number().int().nonnegative(),
  }),
]);

export const syncUnsentSchema = z.strictObject({
  count: z.number().int().nonnegative(),
  waiting: z.number().int().nonnegative(),
  version: z.number().int().nonnegative(),
  trouble: z.boolean(),
});

export const syncRestoredSchema = z.strictObject({
  orgId: z.uuid(),
  at: z.iso.datetime(),
});

export const unsentElsewhereSchema = z.strictObject({
  orgId: z.uuid(),
  count: z.number().int().positive(),
});

export const syncStatusSnapshotSchema = z.strictObject({
  orgId: z.uuid().nullable(),
  status: syncStatusSchema,
  unsent: syncUnsentSchema,
  unsentElsewhere: z.array(unsentElsewhereSchema),
  live: z.boolean(),
  restored: syncRestoredSchema.nullable(),
  pulled: z.number().int().nonnegative(),
  next: z.number().int().nonnegative(),
});

export const syncAnnouncementSchema = z.strictObject({
  tasks: z.number().int().nonnegative(),
  documents: z.number().int().nonnegative(),
  comments: z.number().int().nonnegative(),
});

export const refusalNoticeSchema = z.strictObject({
  orgId: z.uuid(),
  title: z.string().nullable(),
  refusals: z.number().int().positive(),
});

export const unsentKindSchema = z.enum([
  "task",
  "thread",
  "comment",
  "resolution",
  "document",
  "activity",
  "automation",
  "label",
  "label-name",
]);

export const unsentReasonSchema = z.enum([
  "server-error",
  "timeout",
  "rejected",
  "unreadable",
  "parent-missing",
  "content-missing",
  "not-owner",
  "not-understood",
  "invalid",
  "too-large",
  "overtaken",
]);

export const unsentItemSchema = z.strictObject({
  id: z.string().min(1),
  kind: unsentKindSchema,
  rowId: z.string().min(1),
  taskId: z.string().nullable(),
  taskTitle: z.string().nullable(),
  title: z.string(),
  path: z.string().nullable(),
  threadId: z.string().nullable(),
  deleted: z.boolean(),
  reason: unsentReasonSchema,
  since: z.iso.datetime(),
  nextAttemptAt: z.iso.datetime().nullable(),
  retries: z.boolean(),
  retryable: z.boolean(),
  copies: z.boolean(),
  inside: z.number().int().nonnegative(),
  tooLarge: z
    .strictObject({
      size: z.number().int().nonnegative(),
      maxBytes: z.number().int().nonnegative().nullable(),
    })
    .nullable(),
});

export const unsentTextSchema = z.strictObject({ text: z.string().nullable() });

export const syncDoneSchema = z.null();

export const watchSyncStatusInputSchema = z.object({
  after: z.number().int().nonnegative(),
});

export const disconnectInputSchema = z.object({
  orgId: z.uuid(),
  leavesBehind: z.boolean().optional(),
});

export const wakeSyncInputSchema = z.object({ orgId: z.uuid().nullable() });

export const unsentListSchema = z.strictObject({
  items: z.array(unsentItemSchema),
});

export const listUnsentInputSchema = z.object({ orgId: z.uuid() });

export const unsentTextInputSchema = z.object({
  orgId: z.uuid(),
  id: z.string().min(1),
});

export const dismissUnsentInputSchema = z.object({
  orgId: z.uuid(),
  id: z.string().min(1),
});

export const retryUnsentInputSchema = z.object({
  orgId: z.uuid(),
  ids: z.array(z.string().min(1)).nullable(),
});

export const syncContract = {
  status: oc.output(syncStatusSnapshotSchema),
  watchStatus: oc
    .input(watchSyncStatusInputSchema)
    .output(eventIterator(syncStatusSnapshotSchema)),
  watchRefusalNotices: oc.output(eventIterator(refusalNoticeSchema)),
  announcement: oc.output(syncAnnouncementSchema),
  disconnect: oc.input(disconnectInputSchema).output(syncDoneSchema),
  listUnsent: oc.input(listUnsentInputSchema).output(unsentListSchema),
  unsentText: oc.input(unsentTextInputSchema).output(unsentTextSchema),
  retryUnsent: oc.input(retryUnsentInputSchema).output(syncDoneSchema),
  dismissUnsent: oc.input(dismissUnsentInputSchema).output(syncDoneSchema),
  wake: oc.input(wakeSyncInputSchema).output(syncDoneSchema),
};

export type DisconnectInput = z.infer<typeof disconnectInputSchema>;
export type WakeSyncInput = z.infer<typeof wakeSyncInputSchema>;
export type ListUnsentInput = z.infer<typeof listUnsentInputSchema>;
export type RetryUnsentInput = z.infer<typeof retryUnsentInputSchema>;
export type DismissUnsentInput = z.infer<typeof dismissUnsentInputSchema>;
export type UnsentItem = z.infer<typeof unsentItemSchema>;
export type UnsentList = z.infer<typeof unsentListSchema>;
export type UnsentKind = z.infer<typeof unsentKindSchema>;
export type UnsentReason = z.infer<typeof unsentReasonSchema>;
export type UnsentText = z.infer<typeof unsentTextSchema>;
export type UnsentTextInput = z.infer<typeof unsentTextInputSchema>;
export type SyncRestored = z.infer<typeof syncRestoredSchema>;
export type SyncUnsent = z.infer<typeof syncUnsentSchema>;
export type UnsentElsewhere = z.infer<typeof unsentElsewhereSchema>;
export type SyncAnnouncement = z.infer<typeof syncAnnouncementSchema>;
export type SyncDone = z.infer<typeof syncDoneSchema>;
export type RefusalNotice = z.infer<typeof refusalNoticeSchema>;
export type SyncSent = z.infer<typeof syncSentSchema>;
export type SyncStatus = z.infer<typeof syncStatusSchema>;
export type SyncStatusSnapshot = z.infer<typeof syncStatusSnapshotSchema>;
export type WatchSyncStatusInput = z.infer<typeof watchSyncStatusInputSchema>;
