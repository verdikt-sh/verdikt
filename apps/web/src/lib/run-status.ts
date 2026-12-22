import type { SessionStatus, StepStatus } from "@repo/sdk";

import { formatCount } from "~/lib/format";
import { messageOf } from "~/lib/messages";
import { ROLE_CLASSES, type StatusRole } from "~/lib/session-status";

export type RunLook = {
  label: string;
  glyph: SessionStatus | "paused";
  current: StatusRole;
  over: boolean;
  stopped: boolean;
};

type StatusLook = RunLook & { glyph: SessionStatus };

type PauseState = "paused" | "pausing";

type StatusShown = NonNullable<StepStatus> | "unreached";

const STATUS_LOOK: Record<StatusShown, StatusLook> &
  Record<PauseState, RunLook> = {
  running: {
    label: "Working",
    glyph: "working",
    current: "strong",
    over: false,
    stopped: false,
  },
  suspended: {
    label: "Suspended",
    glyph: "needs-input",
    current: "warning",
    over: false,
    stopped: false,
  },
  waiting: {
    label: "Waiting",
    glyph: "needs-input",
    current: "warning",
    over: false,
    stopped: false,
  },
  failed: {
    label: "Failed",
    glyph: "failed",
    current: "danger",
    over: true,
    stopped: true,
  },
  success: {
    label: "Done",
    glyph: "idle",
    current: "strong",
    over: true,
    stopped: false,
  },
  canceled: {
    label: "Canceled",
    glyph: "idle",
    current: "strong",
    over: true,
    stopped: true,
  },
  interrupted: {
    label: "Interrupted",
    glyph: "failed",
    current: "danger",
    over: false,
    stopped: true,
  },
  skipped: {
    label: "Skipped",
    glyph: "idle",
    current: "strong",
    over: true,
    stopped: false,
  },
  paused: {
    label: messageOf("FLOW.PAUSED_NAME").text,
    glyph: "paused",
    current: "muted",
    over: false,
    stopped: true,
  },
  pausing: {
    label: messageOf("FLOW.PAUSING_NAME").text,
    glyph: "paused",
    current: "muted",
    over: false,
    stopped: true,
  },
  unreached: {
    label: "Not reached",
    glyph: "idle",
    current: "strong",
    over: false,
    stopped: false,
  },
};

export function statusLook(status: StepStatus): StatusLook;
export function statusLook(status: StepStatus | PauseState): RunLook;
export function statusLook(status: StepStatus | PauseState): RunLook {
  return STATUS_LOOK[status ?? "unreached"];
}

export function failureClass({ current }: RunLook): string | null {
  return current === "danger" ? ROLE_CLASSES[current] : null;
}

export function stepPlace(index: number, count: number): string {
  return `step ${formatCount(Math.min(index + 1, count))} of ${formatCount(count)}`;
}
