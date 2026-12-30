import type { NotificationEventName } from "@repo/core/modules/notification/domain/notification-event/notification-event.catalog";

export type AutomationNotificationTarget =
  | { kind: "automation"; automationId: string }
  | { kind: "held-run"; automationId: string; occurrenceId: string };

export type NotificationTarget =
  | { kind: "session"; taskId: string; sessionId: string }
  | {
      kind: "thread";
      orgId: string;
      taskId: string;
      memberTask: boolean;
      path: string;
      threadId: string;
    }
  | { kind: "step"; taskId: string; runId: string; seq: number }
  | { kind: "task"; taskId: string }
  | { kind: "storage"; orgId: string }
  | { kind: "agents" }
  | { kind: "unsent"; orgId: string }
  | { kind: "organisation"; orgId: string }
  | AutomationNotificationTarget;

export interface Notification {
  id: string;
  kind: "reply-finished" | "needs-you" | "step-failed" | "comment" | "storage";
  title: string;
  subtitle: string;
  body: string;
  target: NotificationTarget;
  sound: boolean;
}

export type NotificationScope =
  | { kind: "notification"; id: string }
  | { kind: "session"; sessionId: string }
  | { kind: "failed-steps"; runId: string }
  | { kind: "run"; runId: string }
  | { kind: "task"; taskId: string }
  | { kind: "automation"; automationId: string };

export type NotificationAsk =
  | { kind: "step"; runId: string; seq: number; choices: string[] }
  | { kind: "tool-question"; questionId: string; choices: string[] }
  | { kind: "command-question"; questionId: string; choices: string[] }
  | { kind: "test"; choices: string[] }
  | { kind: "reply"; sessionId: string };

export interface ToldNotification {
  event: NotificationEventName;
  notification: Notification;
  detail: string | null;
  ask: NotificationAsk | null;
}
