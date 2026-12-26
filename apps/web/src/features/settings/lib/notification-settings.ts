import { settingsOf } from "~/features/settings/lib/setting";

export const NOTIFICATION_SETTINGS = settingsOf("notifications", {
  notifyNeedsYou: {
    title: "Needs you",
    words: "session permission question approval waiting",
  },
  notifyReplyFinished: {
    title: "Finished answering",
    words: "session reply done",
  },
  notifyFlows: { title: "Flow failed or finished", words: "step run" },
  notificationSound: { title: "Play a sound", words: "mute silent" },
  notificationTest: { title: "Test notification", words: "send banner" },
});

export const ORGANISATION_NOTIFICATION_SETTINGS = settingsOf("notifications", {
  notifyComments: { title: "Comments", words: "document thread" },
  notifyStorage: { title: "Storage almost full", words: "server limit" },
});
