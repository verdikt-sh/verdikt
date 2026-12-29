import type { NotifierTool, SentNotification } from "@repo/sdk/notification";

import { capitalized } from "~/lib/capitalized";
import { formatDayTime } from "~/lib/date-format";
import { messageOf, MESSAGES } from "~/lib/messages";
import { clockOf, isToday, momentWords } from "~/lib/moment";
import { THIS_DEVICE } from "~/lib/secret-place";

export type NotifierState =
  | "gone"
  | "broken"
  | "untrusted"
  | "failed"
  | "ready";

export const DEVICE_PLACE = capitalized(THIS_DEVICE.device);

export function notifierStateOf({
  found,
  lastFailure,
}: NotifierTool): NotifierState {
  if (found === null) return "gone";
  if (found.problem !== null) return "broken";
  if (found.trust !== "trusted") return "untrusted";
  return lastFailure === null ? "ready" : "failed";
}

export function takesTests(state: NotifierState): boolean {
  return state === "ready" || state === "failed";
}

export function awaitsAnswer({ found, answers }: NotifierTool): boolean {
  return answers && found?.canChoose === true;
}

export function withoutPeriod(text: string): string {
  return text.trim().replace(/\.$/u, "");
}

export function failedAtText(at: string, now: Date): string {
  const time = new Date(at);
  return isToday(time, now)
    ? `at ${clockOf(time)}`
    : `on ${formatDayTime(time.getTime())}`;
}

export function sentAtText(at: string, now: Date): string {
  const time = new Date(at);
  return isToday(time, now) ? clockOf(time) : momentWords(time, now);
}

export function sentText({
  outcome,
  isTest,
  failure,
  choice,
  reply,
  endedAt,
}: SentNotification): string {
  const at = endedAt === null ? "" : ` at ${clockOf(new Date(endedAt))}`;
  switch (outcome) {
    case "sending": {
      return "Sending…";
    }
    case "waiting": {
      return "Waiting for your answer.";
    }
    case "stopped": {
      return isTest ? "Not answered." : "No longer needed there.";
    }
    case "interrupted": {
      return MESSAGES["NOTIFICATION.SEND_INTERRUPTED"].text;
    }
    case "failed": {
      const reason =
        failure === null
          ? MESSAGES["NOTIFICATION.NOT_SENT"].text
          : messageOf("NOTIFICATION.NOT_SENT_BECAUSE", {
              reason: withoutPeriod(failure),
            }).text;
      return isTest
        ? reason
        : `${reason} ${messageOf("NOTIFICATION.DEVICE_GOT_IT", { device: DEVICE_PLACE }).text}`;
    }
    case "sent": {
      if (choice !== null) return `It brought “${choice}”${at}.`;
      return reply === null ? "Sent." : `It brought your reply${at}.`;
    }
  }
}
