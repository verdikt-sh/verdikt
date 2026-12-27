import type { ToolDetail } from "@repo/sdk";

import { useTaskList } from "~/api/task.queries";
import { useToolDetail } from "~/api/tool.queries";
import { useShownConversationId } from "~/hooks/use-shown-flow-conversation";
import { useShownToolConversation } from "~/hooks/use-shown-tool-conversation";
import type { ListedTool } from "~/lib/tool-ref";

export function useShownToolDetail(
  listed: ListedTool | null,
): ToolDetail | null {
  const { isPending } = useTaskList();
  const isAwaited = useShownConversationId() !== null && isPending;
  const conversation = useShownToolConversation();
  return useToolDetail(
    listed === null || isAwaited
      ? null
      : { repoId: listed.repoId, name: listed.tool.name },
    conversation?.task.id ?? null,
  );
}
