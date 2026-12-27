import type {
  ServerAnswer,
  SessionKey,
} from "@repo/core/modules/server/domain/server/server.types";

export type CostsWho = "me" | "everyone";

export interface SharedCostSlot {
  id: string;
  slotAt: string;
  taskId: string;
  sessionId: string;
  runId: string | null;
  stepSeq: number | null;
  attempt: number | null;
  flow: string | null;
  flowPersonal: boolean;
  step: string | null;
  skill: string | null;
  skillPersonal: boolean;
  agent: string;
  model: string;
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteShortTokens: number;
  cacheWriteLongTokens: number;
  outputTokens: number;
  webSearches: number;
  replies: number;
  usdNanos: number;
  unpricedReplies: number;
}

export interface RemoteCostSlot extends SharedCostSlot {
  memberId: string;
}

export interface SharedCostSession {
  sessionId: string;
  taskId: string;
  agent: string;
  title: string | null;
  gaps: {
    reason: string;
    missing: "all" | "part";
    from: string;
    to: string;
  }[];
}

export interface RemoteCostSession extends SharedCostSession {
  memberId: string;
}

export interface ForgottenCosts {
  memberId: string;
  taskId: string;
}

export interface AppendCostsInput {
  slots: SharedCostSlot[];
  sessions: SharedCostSession[];
}

export interface CostsAppended {
  slots: number;
  sessions: number;
}

export interface ForgetCostsInput {
  taskIds: string[];
}

export interface CostsForgotten {
  tasks: number;
}

export interface PullCostsInput {
  after: number;
  limit: number;
  who: CostsWho;
}

export interface PulledCosts {
  who: CostsWho;
  forgotten: ForgottenCosts[];
  slots: RemoteCostSlot[];
  sessions: RemoteCostSession[];
  cursor: number;
  more: boolean;
}

export interface ServerCosts {
  append(
    session: SessionKey,
    costs: AppendCostsInput,
  ): Promise<ServerAnswer<CostsAppended>>;
  forget(
    session: SessionKey,
    costs: ForgetCostsInput,
  ): Promise<ServerAnswer<CostsForgotten>>;
  pull(
    session: SessionKey,
    window: PullCostsInput,
  ): Promise<ServerAnswer<PulledCosts>>;
}
