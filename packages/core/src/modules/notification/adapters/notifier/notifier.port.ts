export const NOTIFIER_PORT = Symbol("NOTIFIER_PORT");

export const NOTIFICATION_PERMISSIONS = [
  "unknown",
  "allowed",
  "blocked",
] as const;

export type NotificationPermission = (typeof NOTIFICATION_PERMISSIONS)[number];

export type NotificationTarget =
  | { kind: "session"; taskId: string; sessionId: string }
  | {
      kind: "thread";
      orgId: string;
      taskId: string;
      memberTask: boolean;
      path: string;
      threadId: string;
    };

export interface Notification {
  id: string;
  kind: "reply-finished" | "needs-you" | "comment";
  title: string;
  subtitle: string;
  body: string;
  target: NotificationTarget;
  sound: boolean;
}

export interface NotifierPort {
  notify(notification: Notification): Promise<void>;
  test(): Promise<NotificationPermission>;
  openSystemSettings(): Promise<void>;
  clearSession(sessionId: string): Promise<void>;
  permission(): NotificationPermission;
}
