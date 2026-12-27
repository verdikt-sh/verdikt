import { createLazyFileRoute } from "@tanstack/react-router";

import { ArchivedContainer } from "~/features/archived/archived.container";

export const Route = createLazyFileRoute("/_app/archived/")({
  component: ArchivedContainer,
});
