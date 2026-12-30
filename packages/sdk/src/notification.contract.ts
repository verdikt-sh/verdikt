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

export const taskNotificationTargetSchema = z.strictObject({
  kind: z.literal("task"),
  taskId: z.uuid(),
});

export const storageNotificationTargetSchema = z.strictObject({
  kind: z.literal("storage"),
  orgId: z.uuid(),
});

export const agentsNotificationTargetSchema = z.strictObject({
  kind: z.literal("agents"),
});

export const unsentNotificationTargetSchema = z.strictObject({
  kind: z.literal("unsent"),
  orgId: z.uuid(),
});

export const organisationNotificationTargetSchema = z.strictObject({
  kind: z.literal("organisation"),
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
  taskNotificationTargetSchema,
  storageNotificationTargetSchema,
  agentsNotificationTargetSchema,
  unsentNotificationTargetSchema,
  organisationNotificationTargetSchema,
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

export const notificationEventNameSchema = z.enum([
  "agent-ask",
  "step-ask",
  "tool-ask",
  "automation-held",
  "flow-stuck",
  "agent-signed-out",
  "flow-failed",
  "flow-interrupted",
  "agent-failed",
  "task-not-started",
  "automation-missed",
  "budget-reached",
  "reply-finished",
  "flow-finished",
  "automation-finished",
  "comment",
  "storage-low",
  "work-unsent",
  "server-unreachable",
]);

export const offeredNotifierToolSchema = z.strictObject({
  name: z.string(),
  description: z.string().nullable(),
  trust: z.enum(["trusted", "new", "changed"]),
  problem: z.string().nullable(),
  fingerprint: z.string(),
  secrets: z.array(z.string()),
  canChoose: z.boolean(),
  canReply: z.boolean(),
});

export const notifierToolSchema = z.strictObject({
  name: z.string(),
  sends: z.enum(["always", "away"]),
  answers: z.boolean(),
  replies: z.boolean(),
  mutedRepos: z.array(z.string()),
  events: z.array(notificationEventNameSchema),
  found: offeredNotifierToolSchema.nullable(),
  lastFailure: z
    .strictObject({
      at: z.iso.datetime(),
      reason: z.string().nullable(),
      isTest: z.boolean(),
    })
    .nullable(),
});

export const notificationPlacesSchema = z.strictObject({
  deviceEvents: z.array(notificationEventNameSchema),
  tools: z.array(notifierToolSchema),
  offered: z.array(offeredNotifierToolSchema),
});

export const sentNotificationSchema = z.strictObject({
  callId: z.string(),
  event: z.string(),
  isTest: z.boolean(),
  title: z.string(),
  sentAt: z.iso.datetime(),
  endedAt: z.iso.datetime().nullable(),
  outcome: z.enum([
    "sending",
    "waiting",
    "sent",
    "failed",
    "stopped",
    "interrupted",
  ]),
  failure: z.string().nullable(),
  choice: z.string().nullable(),
  reply: z.string().nullable(),
});

export const sentNotificationsSchema = z.strictObject({
  sent: z.array(sentNotificationSchema),
});

export const addedNotifierToolSchema = z.strictObject({
  outcome: z.enum(["added", "changed"]),
});

export const notifierToolNameSchema = z.string().min(1);

export const chooseNotificationEventInputSchema = z.strictObject({
  tool: notifierToolNameSchema.nullable(),
  event: notificationEventNameSchema,
  isOn: z.boolean(),
});

export const addNotifierToolInputSchema = z.strictObject({
  name: notifierToolNameSchema,
  fingerprint: z.string().min(1),
});

export const changeNotifierToolInputSchema = z.strictObject({
  name: notifierToolNameSchema,
  settings: z
    .object({
      sends: z.enum(["always", "away"]),
      answers: z.boolean(),
      replies: z.boolean(),
      mutedRepos: z.array(z.uuid()),
    })
    .partial(),
});

export const notifierToolRefSchema = z.strictObject({
  name: notifierToolNameSchema,
});

export const notificationContract = {
  places: oc.output(notificationPlacesSchema),
  choose: oc
    .input(chooseNotificationEventInputSchema)
    .output(notificationDoneSchema),
  addTool: oc.input(addNotifierToolInputSchema).output(addedNotifierToolSchema),
  changeTool: oc
    .input(changeNotifierToolInputSchema)
    .output(notificationDoneSchema),
  removeTool: oc.input(notifierToolRefSchema).output(notificationDoneSchema),
  testTool: oc.input(notifierToolRefSchema).output(notificationDoneSchema),
  sent: oc.input(notifierToolRefSchema).output(sentNotificationsSchema),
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
export type NotificationEventName = z.infer<typeof notificationEventNameSchema>;
export type OfferedNotifierTool = z.infer<typeof offeredNotifierToolSchema>;
export type NotifierTool = z.infer<typeof notifierToolSchema>;
export type NotificationPlaces = z.infer<typeof notificationPlacesSchema>;
export type SentNotification = z.infer<typeof sentNotificationSchema>;
export type SentNotifications = z.infer<typeof sentNotificationsSchema>;
export type AddedNotifierTool = z.infer<typeof addedNotifierToolSchema>;
export type ChooseNotificationEventInput = z.infer<
  typeof chooseNotificationEventInputSchema
>;
export type AddNotifierToolInput = z.infer<typeof addNotifierToolInputSchema>;
export type ChangeNotifierToolInput = z.infer<
  typeof changeNotifierToolInputSchema
>;
export type NotifierToolRef = z.infer<typeof notifierToolRefSchema>;
export type NotificationDone = z.infer<typeof notificationDoneSchema>;
