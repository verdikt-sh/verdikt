import type { ActivityFlow, SessionStatus, TaskActivity } from "@repo/sdk";

import { formatCount } from "~/lib/format";
import { formatSessions } from "~/lib/run-sessions";
import { statusLook } from "~/lib/run-status";

export type SessionsShown = { status: SessionStatus; text: string };

export const PERSONAL_FLOW = "A personal flow";

const SESSION_COUNTS: readonly {
  status: Exclude<SessionStatus, "idle">;
  word: string;
  count: (activity: TaskActivity) => number;
}[] = [
  { status: "failed", word: "failed", count: ({ failed }) => failed },
  {
    status: "needs-input",
    word: "needs input",
    count: ({ needsInput }) => needsInput,
  },
  { status: "unread", word: "unread", count: ({ unread }) => unread },
  { status: "working", word: "working", count: ({ working }) => working },
];

export function flowStateOf({ status, step, round }: ActivityFlow): string {
  if (status === "success") return "done";
  const look = statusLook(status);
  const label = look.label.toLocaleLowerCase("en");
  if (look.stopped) {
    return step === null ? label : `${step} ${label}`;
  }
  const said =
    status === "waiting"
      ? "waiting for input"
      : status === "suspended"
        ? label
        : round > 0
          ? `round ${formatCount(round)}`
          : null;
  return [step, said].filter((part) => part !== null).join(" · ");
}

export function sessionsShownOf(activity: TaskActivity): SessionsShown {
  const sessions = formatSessions(activity.sessions);
  const shown = SESSION_COUNTS.find(({ count }) => count(activity) > 0);
  return shown === undefined
    ? { status: "idle", text: sessions }
    : {
        status: shown.status,
        text: `${sessions} · ${formatCount(shown.count(activity))} ${shown.word}`,
      };
}
