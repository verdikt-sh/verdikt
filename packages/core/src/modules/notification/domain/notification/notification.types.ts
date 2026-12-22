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
  | { kind: "storage"; orgId: string };

export interface Notification {
  id: string;
  kind: "reply-finished" | "needs-you" | "comment" | "storage";
  title: string;
  subtitle: string;
  body: string;
  target: NotificationTarget;
  sound: boolean;
}
