import type { Session, Task } from "@repo/sdk";

import { useMoved } from "~/api/only-on-server.queries";
import { useOrganisationName } from "~/hooks/use-organisation-name";

export function useComingBackFrom({
  task,
  session,
  resuming,
}: {
  task: Task;
  session: Session;
  resuming: boolean;
}): string | null {
  const moved = useMoved({
    orgId: task.orgId,
    taskId: task.id,
    enabled: session.state === "off",
  });
  const name = useOrganisationName(task.orgId);
  return resuming && moved.some(({ id }) => id === session.id) ? name : null;
}
