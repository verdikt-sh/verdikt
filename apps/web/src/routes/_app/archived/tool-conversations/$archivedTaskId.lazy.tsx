import { createLazyFileRoute } from "@tanstack/react-router";

import { ArchivedToolConversationContainer } from "~/features/archived/archived-tool-conversation.container";

export const Route = createLazyFileRoute(
  "/_app/archived/tool-conversations/$archivedTaskId",
)({
  component: ArchivedToolConversationContainer,
});
