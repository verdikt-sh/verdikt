import { ConversationPane } from "~/features/terminal/components/conversation-pane";
import { useShownFlowConversation } from "~/hooks/use-shown-flow-conversation";

export function FlowConversationContainer() {
  return <ConversationPane conversation={useShownFlowConversation()} />;
}
