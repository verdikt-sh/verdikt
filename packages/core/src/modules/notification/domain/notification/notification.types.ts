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
  | { kind: "task"; taskId: string };
