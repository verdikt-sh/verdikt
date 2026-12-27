import type { ToolConversation } from "@repo/sdk/task";
import { taskTitleOf } from "@repo/sdk/task-title";
import { useNavigate } from "@tanstack/react-router";

import { useToolGroups } from "~/api/tool.queries";
import { useArchiveConversation } from "~/hooks/use-archive-conversation";
import { useRestoreToolConversation } from "~/hooks/use-restore-tool-conversation";
import { messageOf } from "~/lib/messages";
import { toolAt, toolSearchIn } from "~/lib/tool-ref";

export function useArchiveToolConversation(): (
  conversation: ToolConversation,
) => void {
  const navigate = useNavigate();
  const { groups } = useToolGroups();
  const archive = useArchiveConversation();
  const restore = useRestoreToolConversation();
  return ({ task: { id }, repoId, toolName, request }) => {
    const values = { tool: toolName, request: taskTitleOf(request) };
    const search = toolSearchIn(repoId);
    archive({
      id,
      codes: {
        archived: "TOOL_CONVERSATION.ARCHIVED",
        refused: "TOOL_CONVERSATION.NOT_ARCHIVED",
      },
      details: {
        archived: messageOf("TOOL_CONVERSATION.ARCHIVED", values).detail,
        refused: messageOf("TOOL_CONVERSATION.NOT_ARCHIVED", values).detail,
      },
      leave: () => {
        const isWritten =
          groups !== null &&
          toolAt(groups, { name: toolName, repo: search.repo }) !== null;
        void navigate(
          isWritten
            ? {
                to: "/flows/tools/$",
                params: { _splat: toolName },
                search,
                replace: true,
              }
            : { to: "/flows/tools", replace: true },
        );
      },
      restore: () => {
        restore({ id, repoId, toolName });
      },
    });
  };
}
