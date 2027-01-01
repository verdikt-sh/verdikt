export type LaneWorktreeStatus = "creating" | "ready" | "failed";

export interface LaneStep {
  taskId: string;
  runId: string;
  seq: number;
}

export interface LaneSteps {
  taskId: string;
  runId: string;
  seqs: readonly number[];
}

export interface LaneAddInput extends LaneStep {
  parentSeq: number;
  name: string;
  commit: string;
  state: readonly string[];
  fill?: (lane: LanePlace) => Promise<string | null>;
}

export interface LanePlace extends LaneStep {
  laneId: string;
  name: string;
  path: string;
}

export interface LanesCleared {
  taskId: string;
  runIds: readonly string[];
  repoRoot: string;
}

export type RunIsOver = (runId: string) => Promise<boolean>;

export type LaneTeardown = (lane: LanePlace) => Promise<void>;

export interface LaneOutcome {
  place: LanePlace;
  failure: string | null;
}
