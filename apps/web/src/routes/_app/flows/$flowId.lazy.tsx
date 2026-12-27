import { createLazyFileRoute } from "@tanstack/react-router";

import { FlowAutomationsContainer } from "~/features/automations/flow-automations.container";
import { FlowDetailContainer } from "~/features/flows/flow-detail.container";

export const Route = createLazyFileRoute("/_app/flows/$flowId")({
  component: () => (
    <FlowDetailContainer automations={<FlowAutomationsContainer />} />
  ),
});
