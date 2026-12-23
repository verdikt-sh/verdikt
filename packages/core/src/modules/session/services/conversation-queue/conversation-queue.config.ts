export interface ConversationQueueTimings {
  idleMs: number;
}

export const DEFAULT_CONVERSATION_QUEUE_TIMINGS: ConversationQueueTimings = {
  idleMs: 30_000,
};

export const CONVERSATION_QUEUE_TIMINGS = Symbol("CONVERSATION_QUEUE_TIMINGS");
