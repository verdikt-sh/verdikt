import type { PlaceAppLink } from "@repo/sdk/electron-bridge";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";

import { useCurrentOrganisation } from "~/hooks/use-current-organisation";
import { spaceOfTarget } from "~/hooks/use-open-notification-target";
import { documentArrival } from "~/lib/doc-link";

export function useOpenPlace(): (place: PlaceAppLink) => Promise<void> {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { showSpace } = useCurrentOrganisation();
  return async (place) => {
    const { taskId, path, memberTask } = place;
    const space = spaceOfTarget(queryClient, place);
    if (space !== undefined) {
      showSpace(space);
    }
    if (path !== null) {
      await router.navigate(documentArrival({ taskId, path, memberTask }));
      return;
    }
    await router.navigate({
      to: memberTask ? "/board/tasks/$taskId" : "/tasks/$taskId",
      params: { taskId },
    });
  };
}
