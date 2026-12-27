import type { WriteToolInput } from "@repo/sdk/task";
import { useNavigate } from "@tanstack/react-router";

import { useWriteTool } from "~/api/task.mutations";
import { useOpenConversation } from "~/hooks/use-open-conversation";
import { toolSearchIn } from "~/lib/tool-ref";

type ToolRequest = Pick<
  WriteToolInput,
  "repoId" | "name" | "purpose" | "request"
>;

type ToolConversationStart = Omit<
  ReturnType<typeof useOpenConversation>,
  "open"
> & { start: (request: ToolRequest) => void };

export function useStartToolConversation(): ToolConversationStart {
  const navigate = useNavigate();
  const write = useWriteTool();
  const { open, ...opening } = useOpenConversation();
  return {
    ...opening,
    start: (request) => {
      void open(async (ids) => {
        await write.mutateAsync({ ...request, ...ids });
        await navigate({
          to: "/flows/tools/edit/$",
          params: { _splat: request.name },
          search: { ...toolSearchIn(request.repoId), conversation: ids.id },
        });
      });
    },
  };
}
