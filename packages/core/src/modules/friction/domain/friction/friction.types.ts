export interface FrictionRepo {
  name: string;
  remote: string | null;
}

export interface Friction {
  id: string;
  reportedAt: Date;
  sentence: string;
  taskId: string;
  sessionId: string;
  orgId: string | null;
  owner: string;
  repo: FrictionRepo;
  model: string | null;
  agent: string;
  agentVersion: string | null;
}
