export interface RunPlace {
  taskId: string;
  runKey: string;
}

export interface StepPlace extends RunPlace {
  seq: number;
}

export interface TakenCheckpoint {
  seq: number | null;
  commit: string;
  at: Date;
}

export interface CheckpointsCarried {
  taskId: string;
  from: string;
  to: string;
  seqs: readonly number[];
}

export type UnderWay =
  | "merge"
  | "rebase"
  | "cherry-pick"
  | "revert"
  | "bisect"
  | "conflict"
  | "locked";

export interface SwitchObstacle {
  kind: "in-the-way" | "set-aside" | "filtered" | "nested";
  paths: readonly string[];
}

export const CODE_SWITCH_STATES = ["under-way", "undone"] as const;

export type CodeSwitchState = (typeof CODE_SWITCH_STATES)[number];

export interface RestartedRun {
  former: string;
  playedAs: number;
}

export interface CodeSwitch {
  taskId: string;
  runId: string | null;
  restart: RestartedRun | null;
  state: CodeSwitchState;
  fromBranch: string | null;
  toBranch: string;
  created: boolean;
  now: string;
  target: string;
}

export interface CodeSwitchWritten extends CodeSwitch {
  since: Date;
}

export interface DocumentMove {
  from: string;
  to: string;
}
