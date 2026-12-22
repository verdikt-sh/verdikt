import { createLazyFileRoute } from "@tanstack/react-router";

import { NewFlowContainer } from "~/features/flows/new-flow.container";

export const Route = createLazyFileRoute("/_app/flows/new/")({
  component: NewFlowContainer,
});
