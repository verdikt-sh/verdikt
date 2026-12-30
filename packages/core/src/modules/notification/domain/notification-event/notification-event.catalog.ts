export const NOTIFICATION_EVENT_GROUPS = [
  "needs-you",
  "went-wrong",
  "done",
  "organisation",
] as const;

export type NotificationEventGroup = (typeof NOTIFICATION_EVENT_GROUPS)[number];

interface NotificationEvent {
  group: NotificationEventGroup;
  onDevice: boolean;
  toTools: boolean;
}

export const NOTIFICATION_EVENTS = {
  "agent-ask": { group: "needs-you", onDevice: true, toTools: true },
  "step-ask": { group: "needs-you", onDevice: true, toTools: true },
  "tool-ask": { group: "needs-you", onDevice: true, toTools: true },
  "automation-held": { group: "needs-you", onDevice: true, toTools: true },
  "flow-stuck": { group: "needs-you", onDevice: true, toTools: true },
  "agent-signed-out": { group: "needs-you", onDevice: true, toTools: true },
  "flow-failed": { group: "went-wrong", onDevice: true, toTools: true },
  "flow-interrupted": { group: "went-wrong", onDevice: true, toTools: true },
  "agent-failed": { group: "went-wrong", onDevice: true, toTools: true },
  "task-not-started": { group: "went-wrong", onDevice: true, toTools: true },
  "automation-missed": { group: "went-wrong", onDevice: true, toTools: false },
  "budget-reached": { group: "went-wrong", onDevice: true, toTools: false },
  "reply-finished": { group: "done", onDevice: true, toTools: true },
  "flow-finished": { group: "done", onDevice: true, toTools: true },
  "automation-finished": { group: "done", onDevice: false, toTools: false },
  comment: { group: "organisation", onDevice: true, toTools: false },
  "storage-low": { group: "organisation", onDevice: true, toTools: false },
  "work-unsent": { group: "organisation", onDevice: true, toTools: false },
  "server-unreachable": {
    group: "organisation",
    onDevice: false,
    toTools: false,
  },
} as const satisfies Readonly<Record<string, NotificationEvent>>;

export type NotificationEventName = keyof typeof NOTIFICATION_EVENTS;

export const NOTIFICATION_EVENT_NAMES: readonly NotificationEventName[] =
  Object.keys(NOTIFICATION_EVENTS).filter(isNotificationEventName);

export function isNotificationEventName(
  name: string,
): name is NotificationEventName {
  return Object.hasOwn(NOTIFICATION_EVENTS, name);
}
