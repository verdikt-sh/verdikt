import type { ActivityFlow, SessionStatus, TaskActivity } from "@repo/sdk";

import { formatCount } from "~/lib/format";
import { formatSessions } from "~/lib/run-sessions";
import { type RunLook, statusLook } from "~/lib/run-status";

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

export function flowLook({ status, paused }: ActivityFlow): RunLook {
  if (paused && status === "waiting") return statusLook("paused");
  if (paused && status === "running") return statusLook("pausing");
  return statusLook(status);
}

export function flowStateParts(flow: ActivityFlow): {
  step: string | null;
  said: string | null;
} {
  const { status, step, round } = flow;
  if (status === "success") return { step: null, said: "done" };
  const look = flowLook(flow);
  const word = look.label.toLocaleLowerCase("en");
  if (look.glyph === "paused") {
    return { step, said: step === null ? word : `· ${word}` };
  }
  if (look.stopped) return { step, said: word };
  const said =
    status === "waiting" || status === "suspended"
      ? "waiting"
      : round > 0
        ? `round ${formatCount(round)}`
        : null;
  return { step, said: said !== null && step !== null ? `· ${said}` : said };
}

export function flowStateOf(flow: ActivityFlow): string {
  const { step, said } = flowStateParts(flow);
  return [step, said].filter((part) => part !== null).join(" ");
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
