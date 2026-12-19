import type { RunStatus, SessionStatus } from "@repo/sdk";

import { formatCount } from "~/lib/count";
import type { StatusRole } from "~/lib/session-status";

type RunStatusLook = {
  glyph: SessionStatus;
  current: StatusRole;
  over: boolean;
  stopped: string | null;
};

export const RUN_STATUS_LOOK: Record<RunStatus, RunStatusLook> = {
  running: { glyph: "working", current: "strong", over: false, stopped: null },
  suspended: { glyph: "idle", current: "strong", over: false, stopped: null },
  waiting: {
    glyph: "needs-input",
    current: "warning",
    over: false,
    stopped: null,
  },
  failed: { glyph: "failed", current: "danger", over: true, stopped: "failed" },
  success: { glyph: "idle", current: "strong", over: true, stopped: null },
  canceled: {
    glyph: "idle",
    current: "strong",
    over: true,
    stopped: "canceled",
  },
  interrupted: {
    glyph: "failed",
    current: "danger",
    over: false,
    stopped: "interrupted",
  },
};

export function stepPlace(index: number, count: number): string {
  return `step ${formatCount(Math.min(index + 1, count))} of ${formatCount(count)}`;
}
