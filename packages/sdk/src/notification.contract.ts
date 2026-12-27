import { oc } from "@orpc/contract";
import { z } from "zod";

import {
  NOTIFICATION_ID_MAX_LENGTH,
  NOTIFICATION_KINDS,
  NOTIFICATION_TEXT_MAX_LENGTH,
} from "./electron-bridge.js";

export const notificationKindSchema = z.enum(NOTIFICATION_KINDS);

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

export const automationNotificationTargetSchema = z.strictObject({
  kind: z.literal("automation"),
  automationId: z.uuid(),
});

export const heldRunNotificationTargetSchema = z.strictObject({
  kind: z.literal("held-run"),
  automationId: z.uuid(),
  occurrenceId: z.uuid(),
});

export const notificationTargetSchema = z.discriminatedUnion("kind", [
  sessionNotificationTargetSchema,
  threadNotificationTargetSchema,
  stepNotificationTargetSchema,
  storageNotificationTargetSchema,
  automationNotificationTargetSchema,
  heldRunNotificationTargetSchema,
]);

export const notificationSchema = z.strictObject({
  id: z.string().min(1).max(NOTIFICATION_ID_MAX_LENGTH),
  kind: notificationKindSchema,
  title: z.string().max(NOTIFICATION_TEXT_MAX_LENGTH),
  subtitle: z.string().max(NOTIFICATION_TEXT_MAX_LENGTH),
  body: z.string().max(NOTIFICATION_TEXT_MAX_LENGTH),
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
  z.strictObject({
    kind: z.literal("automation"),
    automationId: z.string().min(1),
  }),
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
export type AutomationNotificationTarget = z.infer<
  typeof automationNotificationTargetSchema
>;
export type HeldRunNotificationTarget = z.infer<
  typeof heldRunNotificationTargetSchema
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
