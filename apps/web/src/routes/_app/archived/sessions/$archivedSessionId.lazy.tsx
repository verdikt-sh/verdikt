import { createLazyFileRoute } from "@tanstack/react-router";

import { ArchivedSessionContainer } from "~/features/archived/archived-session.container";

export const Route = createLazyFileRoute(
  "/_app/archived/sessions/$archivedSessionId",
)({
  component: ArchivedSessionContainer,
});
