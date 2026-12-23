import { oc } from "@orpc/contract";
import { z } from "zod";

export const notificationKindSchema = z.enum([
  "reply-finished",
  "needs-you",
  "step-failed",
  "comment",
  "storage",
]);

export const sessionNotificationTargetSchema = z.strictObject({
  kind: z.literal("session"),
  taskId: z.uuid(),
  sessionId: z.uuid(),
});

export const threadNotificationTargetSchema = z.strictObject({
  kind: z.literal("thread"),
  orgId: z.uuid(),
  taskId: z.uuid(),
  memberTask: z.boolean(),
  path: z.string().min(1),
  threadId: z.uuid(),
});

export const stepNotificationTargetSchema = z.strictObject({
  kind: z.literal("step"),
  taskId: z.uuid(),
  runId: z.uuid(),
  seq: z.number().int().nonnegative(),
});

export const storageNotificationTargetSchema = z.strictObject({
  kind: z.literal("storage"),
  orgId: z.uuid(),
});

export const notificationTargetSchema = z.discriminatedUnion("kind", [
  sessionNotificationTargetSchema,
  threadNotificationTargetSchema,
  stepNotificationTargetSchema,
  storageNotificationTargetSchema,
]);

export const notificationSchema = z.strictObject({
  id: z.string().min(1).max(200),
  kind: notificationKindSchema,
  title: z.string().max(2000),
  subtitle: z.string().max(2000),
  body: z.string().max(2000),
  target: notificationTargetSchema,
  sound: z.boolean(),
});

export const notificationScopeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("notification"), id: z.string().min(1) }),
  z.strictObject({ kind: z.literal("session"), sessionId: z.string().min(1) }),
  z.strictObject({
    kind: z.literal("failed-steps"),
    runId: z.string().min(1),
  }),
  z.strictObject({ kind: z.literal("run"), runId: z.string().min(1) }),
  z.strictObject({ kind: z.literal("task"), taskId: z.string().min(1) }),
]);

export const notificationPermissionSchema = z.enum([
  "unknown",
  "allowed",
  "blocked",
]);

export const notificationPermissionAnswerSchema = z.strictObject({
  permission: notificationPermissionSchema,
});

export const notificationDoneSchema = z.null();

export const notificationContract = {
  permission: oc.output(notificationPermissionAnswerSchema),
  test: oc.output(notificationPermissionAnswerSchema),
  openSystemSettings: oc.output(notificationDoneSchema),
};

export type NotificationKind = z.infer<typeof notificationKindSchema>;
export type SessionNotificationTarget = z.infer<
  typeof sessionNotificationTargetSchema
>;
export type ThreadNotificationTarget = z.infer<
  typeof threadNotificationTargetSchema
>;
export type StepNotificationTarget = z.infer<
  typeof stepNotificationTargetSchema
>;
export type StorageNotificationTarget = z.infer<
  typeof storageNotificationTargetSchema
>;
export type NotificationTarget = z.infer<typeof notificationTargetSchema>;
export type Notification = z.infer<typeof notificationSchema>;
export type NotificationScope = z.infer<typeof notificationScopeSchema>;
export type NotificationPermission = z.infer<
  typeof notificationPermissionSchema
>;
export type NotificationPermissionAnswer = z.infer<
  typeof notificationPermissionAnswerSchema
>;
export type NotificationDone = z.infer<typeof notificationDoneSchema>;
