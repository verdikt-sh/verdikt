import { createLazyFileRoute } from "@tanstack/react-router";

import { ArchivedFlowConversationContainer } from "~/features/archived/archived-flow-conversation.container";

export const Route = createLazyFileRoute(
  "/_app/archived/flow-conversations/$archivedTaskId",
)({
  component: ArchivedFlowConversationContainer,
});
