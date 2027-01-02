import type { NotificationEventName } from "@repo/sdk/notification";

import { settingsOf } from "~/features/settings/lib/setting";
import { THIS_DEVICE } from "~/lib/secret-place";

const EVENT_SETTINGS = settingsOf("notifications", {
  "agent-ask": {
    title: "An agent asks",
    words: "session permission question approval waiting needs you",
  },
  "step-ask": {
    title: "A flow step waits for you",
    words: "approval question choice variant needs you",
  },
  "tool-ask": {
    title: "A tool or a command asks",
    words: "confirm run needs you",
  },
  "automation-held": {
    title: "An automation cannot start",
    words: "paused held schedule needs you",
  },
  "flow-stuck": {
    title: "A flow is stuck",
    words: "output loop limit needs you",
  },
  "agent-signed-out": {
    title: "An agent is signed out",
    words: "account sign in needs you",
  },
  "flow-failed": { title: "A flow failed", words: "step run error wrong" },
  "flow-interrupted": {
    title: "A flow was interrupted",
    words: "quit turned off wrong",
  },
  "agent-failed": {
    title: "An agent stopped on an error",
    words: "session failed api crash wrong",
  },
  "task-not-started": {
    title: "A task could not start",
    words: "worktree setup script failed wrong",
  },
  "automation-missed": {
    title: "An automation missed its time",
    words: "schedule asleep closed wrong",
  },
  "budget-reached": {
    title: "A variant reached its budget",
    words: "cost limit wrong",
  },
  "reply-finished": {
    title: "An agent finished answering",
    words: "session reply done",
  },
  "flow-finished": { title: "A flow finished", words: "run ended done" },
  "automation-finished": {
    title: "An automation finished",
    words: "scheduled run event tool done",
  },
});

export const ORGANISATION_NOTIFICATION_SETTINGS = settingsOf("notifications", {
  comment: { title: "Comments", words: "document thread" },
  "storage-low": { title: "Storage almost full", words: "server limit" },
  "work-unsent": {
    title: "Some of your work was not sent",
    words: "server refused",
  },
  "server-unreachable": {
    title: "The server cannot be reached",
    words: "offline connection",
  },
});

export const NOTIFICATION_SETTINGS = {
  ...settingsOf("notifications", {
    notificationPlaces: {
      title: "Where they go",
      words: "send test notification banner add tool device",
    },
  }),
  ...EVENT_SETTINGS,
  ...settingsOf("notifications", {
    notificationSound: { title: "Play a sound", words: "mute silent" },
    keepAwake: {
      title: `Keep ${THIS_DEVICE.device} awake while a task works`,
      words: "sleep screen",
    },
  }),
};

type EventLine = { name: NotificationEventName; detail: string };

export type EventGroup = {
  title: string;
  isOrganisation: boolean;
  events: readonly EventLine[];
};

const EVENT_GROUPS: readonly EventGroup[] = [
  {
    title: "Needs you",
    isOrganisation: false,
    events: [
      {
        name: "agent-ask",
        detail: "A permission or a question in a session.",
      },
      {
        name: "step-ask",
        detail: "An approval, a question or a choice between variants.",
      },
      { name: "tool-ask", detail: "Before it runs, when it says so." },
      {
        name: "automation-held",
        detail: "It is paused, held or stopped until you act.",
      },
      {
        name: "flow-stuck",
        detail: "A step lacks an output, or a loop reached its limit.",
      },
      {
        name: "agent-signed-out",
        detail: "No session can start with this account.",
      },
    ],
  },
  {
    title: "Went wrong",
    isOrganisation: false,
    events: [
      { name: "flow-failed", detail: "A step failed, or the whole run did." },
      {
        name: "flow-interrupted",
        detail: "Verdikt quit, or its task was turned off.",
      },
      {
        name: "agent-failed",
        detail: "An API error, or its program crashed.",
      },
      {
        name: "task-not-started",
        detail: "Its worktree or its setup script failed.",
      },
      {
        name: "automation-missed",
        detail: `Verdikt was closed or ${THIS_DEVICE.device} was asleep.`,
      },
      {
        name: "budget-reached",
        detail: "It stopped there and the run went on.",
      },
    ],
  },
  {
    title: "Done",
    isOrganisation: false,
    events: [
      { name: "reply-finished", detail: "It waits for your next prompt." },
      { name: "flow-finished", detail: "The whole run ended well." },
      {
        name: "automation-finished",
        detail: "A run it started by itself ended well, with nobody waiting.",
      },
    ],
  },
  {
    title: "Organization",
    isOrganisation: true,
    events: [
      {
        name: "comment",
        detail: "On your documents, or in a thread you wrote in.",
      },
      {
        name: "storage-low",
        detail: "For the organizations you own or administer.",
      },
      {
        name: "work-unsent",
        detail: `The server refused it. It stays on ${THIS_DEVICE.device}.`,
      },
      { name: "server-unreachable", detail: "For more than an hour." },
    ],
  },
];

export const EVENT_SETTING = {
  ...EVENT_SETTINGS,
  ...ORGANISATION_NOTIFICATION_SETTINGS,
} satisfies Record<NotificationEventName, unknown>;

export function eventGroups(inOrganisation: boolean): readonly EventGroup[] {
  return EVENT_GROUPS.filter(
    ({ isOrganisation }) => inOrganisation || !isOrganisation,
  );
}
