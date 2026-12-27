import { ConversationPane } from "~/features/terminal/components/conversation-pane";
import { useShownToolConversation } from "~/hooks/use-shown-tool-conversation";

export function ToolConversationContainer() {
  return <ConversationPane conversation={useShownToolConversation()} />;
}
