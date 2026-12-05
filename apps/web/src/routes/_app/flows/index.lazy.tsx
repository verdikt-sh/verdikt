import { createLazyFileRoute } from "@tanstack/react-router";

import { FlowsListContainer } from "~/features/flows/flows-list.container";

export const Route = createLazyFileRoute("/_app/flows/")({
  component: FlowsListContainer,
});
