import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { FlowConversationAggregate } from "@repo/core/modules/flow/domain/flow-conversation/flow-conversation.aggregate";

export const FLOW_CONVERSATION_REPOSITORY = Symbol(
  "FLOW_CONVERSATION_REPOSITORY",
);

export interface FlowConversationRepositoryPort extends RepositoryPort<FlowConversationAggregate> {}
