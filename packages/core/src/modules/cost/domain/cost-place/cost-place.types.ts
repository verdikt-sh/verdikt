export interface CostOwner {
  orgId: string;
  memberId: string;
}

export interface CostStep {
  runId: string;
  seq: number;
  attempt: number;
  flow: string;
  flowPersonal: boolean;
  name: string;
}

export interface CostSkill {
  name: string;
  personal: boolean;
}

export interface CostPlace {
  owner: CostOwner;
  taskId: string;
  sessionId: string;
  step: CostStep | null;
  skill: CostSkill | null;
  agent: string;
  model: string;
}

export interface CostSpace {
  orgId: string;
  countedSince: Date;
}
