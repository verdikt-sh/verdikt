import type { RunStatus } from "@repo/core/modules/flow/domain/flow/flow.types";

export {
  RUN_STATUSES,
  type RunStatus,
} from "@repo/core/modules/flow/domain/flow/flow.types";

export type ActivitySessionStatus =
  | "idle"
  | "working"
  | "unread"
  | "needs-input"
  | "failed";

export interface ActivityFlow {
  name: string | null;
  personal: boolean;
  status: RunStatus;
  step: string | null;
  round: number;
  index: number;
  count: number;
  paused: boolean;
}

export interface TaskActivity {
  flow: ActivityFlow | null;
  sessions: number;
  working: number;
  needsInput: number;
  failed: number;
  unread: number;
}

export interface ActivityRunState {
  status: RunStatus;
  failedStop: boolean;
  paused: boolean;
}

export interface ActivityRunStep {
  seq: number;
  stepId: string;
  round: number;
  sub: ActivityRunState | null;
}

export interface ActivityRun extends ActivityRunState {
  flowName: string;
  personal: boolean;
  currentSeq: number | null;
  stepIndex: number;
  stepCount: number;
  steps: readonly ActivityRunStep[];
}

export interface ActivitySession {
  status: ActivitySessionStatus;
  markedUnread: boolean;
}

export interface ActivitySource {
  runs: readonly ActivityRun[];
  sessions: readonly ActivitySession[];
  stepAsks: boolean;
}
