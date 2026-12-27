import type { ToolConversation } from "@repo/sdk/task";
import { linkOptions } from "@tanstack/react-router";

import { useTaskList } from "~/api/task.queries";
import { ConversationGroup } from "~/features/sidebar/components/conversation-group";
import { useArchiveToolConversation } from "~/hooks/use-archive-tool-conversation";
import { toolSearchIn } from "~/lib/tool-ref";

const NONE: readonly ToolConversation[] = [];

function nameOf({ toolName }: ToolConversation): string {
  return toolName;
}

function linkTo({ toolName, repoId, task }: ToolConversation) {
  return linkOptions({
    to: "/flows/tools/edit/$",
    params: { _splat: toolName },
    search: { ...toolSearchIn(repoId), conversation: task.id },
  });
}

export function ToolConversations() {
  const conversations = useTaskList().data?.toolConversations ?? NONE;
  const archive = useArchiveToolConversation();
  return (
    <ConversationGroup
      kind="tool"
      conversations={conversations}
      nameOf={nameOf}
      linkTo={linkTo}
      onArchive={archive}
    />
  );
}
