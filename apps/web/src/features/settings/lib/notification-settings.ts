import { settingsOf } from "~/features/settings/lib/setting";

export const NOTIFICATION_SETTINGS = settingsOf("notifications", {
  notifyReplyFinished: {
    title: "A session finished answering",
    words: "reply done",
  },
  notifyNeedsYou: {
    title: "A session needs you",
    words: "permission question approval",
  },
  notifyFlows: { title: "A flow fails or finishes", words: "step run" },
  notifyComments: { title: "Someone comments", words: "document thread" },
  notifyStorage: {
    title: "An organization runs out of storage",
    words: "server limit",
  },
  notificationSound: { title: "Play a sound", words: "mute silent focus" },
});
