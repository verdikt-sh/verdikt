import { createLazyFileRoute } from "@tanstack/react-router";

import { NewFlowWritingContainer } from "~/features/flows/new-flow-writing.container";

export const Route = createLazyFileRoute("/_app/flows/new/$flowId")({
  component: NewFlowWritingContainer,
});
