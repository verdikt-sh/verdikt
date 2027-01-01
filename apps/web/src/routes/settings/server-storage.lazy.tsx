import { createLazyFileRoute } from "@tanstack/react-router";

import { ServerStorageContainer } from "~/features/settings/server-storage.container";

export const Route = createLazyFileRoute("/settings/server-storage")({
  component: ServerStorageContainer,
});
