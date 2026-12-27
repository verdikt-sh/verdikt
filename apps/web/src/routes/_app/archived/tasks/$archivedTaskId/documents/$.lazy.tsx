import { createLazyFileRoute } from "@tanstack/react-router";

import { ArchivedDocumentContainer } from "~/features/reader/archived-document.container";

export const Route = createLazyFileRoute(
  "/_app/archived/tasks/$archivedTaskId/documents/$",
)({
  component: ArchivedDocumentContainer,
});
