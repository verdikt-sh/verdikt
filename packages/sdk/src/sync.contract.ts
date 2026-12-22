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

export const syncStatusSnapshotSchema = z.strictObject({
  status: syncStatusSchema,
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

export const syncDoneSchema = z.null();

export const watchSyncStatusInputSchema = z.object({
  after: z.number().int().nonnegative(),
});

export const disconnectInputSchema = z.object({ orgId: z.uuid() });

export const wakeSyncInputSchema = z.object({ orgId: z.uuid().nullable() });

export const syncContract = {
  status: oc.output(syncStatusSnapshotSchema),
  watchStatus: oc
    .input(watchSyncStatusInputSchema)
    .output(eventIterator(syncStatusSnapshotSchema)),
  watchRefusalNotices: oc.output(eventIterator(refusalNoticeSchema)),
  announcement: oc.output(syncAnnouncementSchema),
  disconnect: oc.input(disconnectInputSchema).output(syncDoneSchema),
  wake: oc.input(wakeSyncInputSchema).output(syncDoneSchema),
};

export type DisconnectInput = z.infer<typeof disconnectInputSchema>;
export type WakeSyncInput = z.infer<typeof wakeSyncInputSchema>;
export type SyncAnnouncement = z.infer<typeof syncAnnouncementSchema>;
export type SyncDone = z.infer<typeof syncDoneSchema>;
export type RefusalNotice = z.infer<typeof refusalNoticeSchema>;
export type SyncSent = z.infer<typeof syncSentSchema>;
export type SyncStatus = z.infer<typeof syncStatusSchema>;
export type SyncStatusSnapshot = z.infer<typeof syncStatusSnapshotSchema>;
export type WatchSyncStatusInput = z.infer<typeof watchSyncStatusInputSchema>;
