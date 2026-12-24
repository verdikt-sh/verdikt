import { createLazyFileRoute } from "@tanstack/react-router";

import { FlowEditContainer } from "~/features/flows/flow-edit.container";
import { FlowConversationContainer } from "~/features/terminal/flow-conversation.container";

export const Route = createLazyFileRoute("/_app/flows/$flowId_/edit")({
  component: EditFlow,
});

function EditFlow() {
  return <FlowEditContainer conversation={<FlowConversationContainer />} />;
}
