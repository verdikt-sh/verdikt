import type { CostGapReason } from "@repo/core/modules/cost/domain/cost-gap/cost-gap.types";

export type CostsWho = "me" | "everyone";

export interface ReceivedSlot {
  key: string;
  memberId: string;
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
  slotAt: Date;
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

export interface ReceivedSession {
  sessionId: string;
  memberId: string;
  taskId: string;
  agent: string;
  title: string | null;
  gaps: {
    reason: CostGapReason;
    missing: "all" | "part";
    from: Date;
    to: Date;
  }[];
}

export interface ReceivedCosts {
  who: CostsWho;
  cursor: number;
  forgotten: readonly { memberId: string; taskId: string }[];
  slots: readonly ReceivedSlot[];
  sessions: readonly ReceivedSession[];
}

export interface SentCosts {
  orgId: string;
  slots: readonly { placeId: number; slotAt: Date; revision: number }[];
  sessions: readonly {
    sessionId: string;
    taskId: string;
    agent: string;
    digest: string;
  }[];
}

export interface ForgottenTasks {
  orgId: string;
  tasks: readonly { taskId: string; revision: number }[];
}
