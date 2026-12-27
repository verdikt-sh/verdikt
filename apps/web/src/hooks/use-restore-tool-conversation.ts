import { useNavigate } from "@tanstack/react-router";

import { useRestoreConversation } from "~/hooks/use-restore-conversation";
import { toolSearchIn } from "~/lib/tool-ref";

export type RestoredToolConversation = {
  id: string;
  repoId: string | null;
  toolName: string;
};

export function useRestoreToolConversation(): (
  conversation: RestoredToolConversation,
) => void {
  const navigate = useNavigate();
  const restore = useRestoreConversation();
  return ({ id, repoId, toolName }) => {
    restore(id, () =>
      navigate({
        to: "/flows/tools/edit/$",
        params: { _splat: toolName },
        search: { ...toolSearchIn(repoId), conversation: id },
      }),
    );
  };
}
