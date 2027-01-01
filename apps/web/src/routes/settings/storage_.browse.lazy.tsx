import { createLazyFileRoute } from "@tanstack/react-router";

import { StorageBrowseContainer } from "~/features/settings/storage-browse.container";

export const Route = createLazyFileRoute("/settings/storage_/browse")({
  component: StorageBrowseContainer,
});
