import type {
  NotificationPlaces,
  NotifierTool,
  OfferedNotifierTool,
  SentNotification,
} from "@repo/sdk/notification";

export function offeredNotifier(
  more: Partial<OfferedNotifierTool> = {},
): OfferedNotifierTool {
  return {
    name: "phone/notify",
    description: "Sends the notifications to my phone.",
    trust: "trusted",
    problem: null,
    fingerprint: "one",
    secrets: [],
    canChoose: true,
    canReply: false,
    ...more,
  };
}

export function notifierTool(more: Partial<NotifierTool> = {}): NotifierTool {
  const { name = "phone/notify" } = more;
  return {
    name,
    sends: "away",
    answers: true,
    replies: false,
    mutedRepos: [],
    events: ["agent-ask"],
    found: offeredNotifier({ name }),
    lastFailure: null,
    ...more,
  };
}

export function notificationPlaces(
  more: Partial<NotificationPlaces> = {},
): NotificationPlaces {
  return {
    deviceEvents: ["agent-ask", "flow-failed"],
    tools: [],
    offered: [],
    ...more,
  };
}

export function sentNotification(
  more: Partial<SentNotification> & { callId: string },
): SentNotification {
  return {
    event: "step-ask",
    title: "Needs your approval",
    sentAt: new Date().toISOString(),
    endedAt: new Date().toISOString(),
    isTest: false,
    outcome: "sent",
    failure: null,
    choice: null,
    reply: null,
    ...more,
  };
}
