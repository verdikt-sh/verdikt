import { useParams } from "@tanstack/react-router";
import { useEffect } from "react";

import { useSpaceOfTask } from "~/api/task.queries";
import { useOwnTaskId } from "~/hooks/use-task-on-screen";
import { rememberLastPlace } from "~/lib/last-task";

export function useRememberLastPlace(): void {
  const openTaskId = useOwnTaskId();
  const openSessionId = useParams({
    strict: false,
    select: (params) => params.sessionId ?? null,
  });
  const space = useSpaceOfTask(openTaskId);

  useEffect(() => {
    if (openTaskId !== null && space !== undefined) {
      rememberLastPlace(
        { taskId: openTaskId, sessionId: openSessionId },
        space,
      );
    }
  }, [openTaskId, openSessionId, space]);
}
