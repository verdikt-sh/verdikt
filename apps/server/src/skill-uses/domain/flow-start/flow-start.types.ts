export interface FlowUse {
  flow: string;
  level: string;
  run: string;
  task: string;
  memberId: string;
  repo: string | null;
  step: number;
  steps: number | null;
  highestStep: number;
  at: Date;
  kind: "skill use" | "flow step start";
}

export interface FlowStart {
  run: string;
  flow: string;
  memberId: string;
  repo: string | null;
  steps: number | null;
  startedAt: Date;
  reachedLast: boolean;
}
