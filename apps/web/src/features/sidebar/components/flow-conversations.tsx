import type { FlowConversation } from "@repo/sdk/task";
import { linkOptions } from "@tanstack/react-router";

import { useTaskList } from "~/api/task.queries";
import { ConversationGroup } from "~/features/sidebar/components/conversation-group";
import { useArchiveFlowConversation } from "~/hooks/use-archive-flow-conversation";

const NONE: readonly FlowConversation[] = [];

function nameOf({ flowName }: FlowConversation): string {
  return `/${flowName}`;
}

function linkTo({ flowId, task }: FlowConversation) {
  return linkOptions({
    to: "/flows/$flowId/edit",
    params: { flowId },
    search: { conversation: task.id },
  });
}

export function FlowConversations() {
  const conversations = useTaskList().data?.flowConversations ?? NONE;
  const archive = useArchiveFlowConversation();
  return (
    <ConversationGroup
      kind="flow"
      conversations={conversations}
      nameOf={nameOf}
      linkTo={linkTo}
      onArchive={archive}
    />
  );
}
