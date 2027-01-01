import { createLazyFileRoute } from "@tanstack/react-router";

import { StorageContainer } from "~/features/settings/storage.container";

export const Route = createLazyFileRoute("/settings/storage")({
  component: StorageContainer,
});
