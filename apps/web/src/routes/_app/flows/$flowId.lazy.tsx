import { createLazyFileRoute } from "@tanstack/react-router";

import { FlowDetailContainer } from "~/features/flows/flow-detail.container";

export const Route = createLazyFileRoute("/_app/flows/$flowId")({
  component: FlowDetailContainer,
});
