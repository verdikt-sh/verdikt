import type { Task } from "@repo/sdk";

import { useServer } from "~/api/server.queries";
import { connectionOf } from "~/hooks/use-current-connection";
import {
  type MoveRequest,
  type MoveTarget,
  useMoveRequestActions,
} from "~/hooks/use-move-request";
import { isPickedUp } from "~/lib/picked-up-task";

export interface TaskMoves {
  targetsOf: (task: Pick<Task, "orgId" | "pickedUp">) => readonly MoveTarget[];
  ask: (request: MoveRequest) => void;
}

const NO_TARGETS: readonly MoveTarget[] = [];

export function useTaskMoves(): TaskMoves {
  const server = useServer().data;
  const { ask } = useMoveRequestActions();
  return {
    targetsOf: (task) => {
      if (isPickedUp(task)) {
        return NO_TARGETS;
      }
      if (task.orgId === null) {
        return (
          server?.connections.map(({ orgId, organisation }) => ({
            orgId,
            name: organisation.name,
          })) ?? NO_TARGETS
        );
      }
      const left = connectionOf(server, task.orgId);
      return left === null
        ? NO_TARGETS
        : [
            {
              orgId: null,
              name: "Personal",
              from: { orgId: left.orgId, name: left.organisation.name },
            },
          ];
    },
    ask,
  };
}
