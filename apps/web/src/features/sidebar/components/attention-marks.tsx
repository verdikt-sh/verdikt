import { StatusDot } from "~/components/status-glyph";
import { WaitingPill } from "~/components/waiting-pill";
import {
  NO_ATTENTION,
  type RunAttention,
} from "~/features/sidebar/lib/run-attention";
import {
  useSessionsFailed,
  useSessionsWaitingOnYou,
} from "~/hooks/use-session-statuses";
import { MESSAGES } from "~/lib/messages";
import { SESSION_STATUS_LOOK } from "~/lib/session-status";
import { type Waiting, waitingCount, waitingLabel } from "~/lib/unread-label";

type FailedMark = "session" | "step" | "worktree";

export type RowAttention = {
  waiting: Waiting;
  waitCount: number;
  failed: FailedMark | null;
};

const FAILED_MARKS = {
  session: {
    name: MESSAGES["TASK.SESSION_FAILED_NAME"].text,
    title: MESSAGES["TASK.SESSION_FAILED"].text,
  },
  step: {
    name: MESSAGES["FLOW.STEP_FAILED_NAME"].text,
    title: MESSAGES["FLOW.STEP_FAILED"].text,
  },
  worktree: {
    name: "Needs you",
    title: MESSAGES["TASK.WORKTREE_FAILED"].text,
  },
} as const satisfies Record<FailedMark, { name: string; title: string }>;

export function useRowAttention(
  attention: RunAttention | null,
  { comments = 0, worktreeFailed = false } = {},
): RowAttention {
  const { steps, failed, sessions, past } = attention ?? NO_ATTENTION;
  const waiting = {
    comments,
    sessions: useSessionsWaitingOnYou(sessions, past),
    steps,
  };
  const sessionFailed = useSessionsFailed(sessions);
  return {
    waiting,
    waitCount: waitingCount(waiting),
    failed: worktreeFailed
      ? "worktree"
      : sessionFailed
        ? "session"
        : failed
          ? "step"
          : null,
  };
}

export function needsYou({ waitCount, failed }: RowAttention): boolean {
  return waitCount > 0 || failed !== null;
}

export function AttentionMarks({
  attention: { waiting, waitCount, failed },
}: {
  attention: RowAttention;
}) {
  return (
    <>
      {waitCount > 0 && (
        <WaitingPill
          count={waitCount}
          label={waitingLabel(waiting)}
          className="relative z-10"
        />
      )}
      {failed !== null && (
        <StatusDot
          role="img"
          aria-label={FAILED_MARKS[failed].name}
          title={FAILED_MARKS[failed].title}
          data-failed={failed === "worktree" ? undefined : true}
          tone={
            failed === "worktree" ? "strong" : SESSION_STATUS_LOOK.failed.role
          }
          className="relative z-10 mr-1"
        />
      )}
    </>
  );
}
