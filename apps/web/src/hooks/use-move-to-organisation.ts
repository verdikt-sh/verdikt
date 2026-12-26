import type { Task } from "@repo/sdk";

import { useServer } from "~/api/server.queries";
import {
  type MoveRequest,
  type MoveTarget,
  useMoveRequestActions,
} from "~/hooks/use-move-request";
import { isPickedUp } from "~/lib/picked-up-task";

export interface MoveToOrganisation {
  targetsOf: (task: Pick<Task, "orgId" | "pickedUp">) => readonly MoveTarget[];
  ask: (request: MoveRequest) => void;
}

const NO_TARGETS: readonly MoveTarget[] = [];

export function useMoveToOrganisation(): MoveToOrganisation {
  const connections = useServer().data?.connections;
  const { ask } = useMoveRequestActions();
  const targets =
    connections?.map(({ orgId, organisation }) => ({
      orgId,
      name: organisation.name,
    })) ?? NO_TARGETS;
  return {
    targetsOf: (task) =>
      task.orgId === null && !isPickedUp(task) ? targets : NO_TARGETS,
    ask,
  };
}
