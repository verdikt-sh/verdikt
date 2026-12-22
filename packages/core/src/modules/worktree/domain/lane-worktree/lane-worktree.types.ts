export type LaneWorktreeStatus = "creating" | "ready" | "failed";

export interface LaneStep {
  taskId: string;
  runId: string;
  seq: number;
}

export interface LaneRun {
  taskId: string;
  runId: string;
}

export interface LaneSteps extends LaneRun {
  seqs: readonly number[];
}

export interface LaneRequest extends LaneStep {
  name: string;
  commit: string;
}

export interface LanePlace extends LaneStep {
  laneId: string;
  name: string;
  path: string;
}

export type LaneTeardown = (lane: LanePlace) => Promise<void>;

export interface LaneOutcome {
  place: LanePlace;
  failure: string | null;
}
