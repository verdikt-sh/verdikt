import { createLazyFileRoute } from "@tanstack/react-router";

import { ToolSourceContainer } from "~/features/reader/tool-source.container";
import { ToolConversationContainer } from "~/features/terminal/tool-conversation.container";
import { ToolEditContainer } from "~/features/tools/tool-edit.container";

export const Route = createLazyFileRoute("/_app/flows/tools/edit/$")({
  component: EditTool,
});

function EditTool() {
  return (
    <ToolEditContainer
      conversation={<ToolConversationContainer />}
      script={<ToolSourceContainer />}
    />
  );
}
