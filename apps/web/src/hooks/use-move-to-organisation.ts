import type { Task } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { useNavigate } from "@tanstack/react-router";

import { useServer } from "~/api/server.queries";
import { useMoveTaskToOrganisation } from "~/api/task.mutations";
import { useShowSpace } from "~/hooks/use-current-organisation";
import { notify, notifyWithAction } from "~/lib/notify";
import { isPickedUp } from "~/lib/picked-up-task";

export type MoveTarget = { orgId: string; name: string };

export interface MoveToOrganisation {
  targetsOf: (task: Pick<Task, "orgId" | "pickedUp">) => readonly MoveTarget[];
  move: (taskId: string, target: MoveTarget) => void;
}

const NO_TARGETS: readonly MoveTarget[] = [];

export function useMoveToOrganisation(): MoveToOrganisation {
  const connections = useServer().data?.connections;
  const { mutate } = useMoveTaskToOrganisation();
  const showSpace = useShowSpace();
  const navigate = useNavigate();
  const targets =
    connections?.map(({ orgId, organisation }) => ({
      orgId,
      name: organisation.name,
    })) ?? NO_TARGETS;
  return {
    targetsOf: (task) =>
      task.orgId === null && !isPickedUp(task) ? targets : NO_TARGETS,
    move: (taskId, { orgId, name }) => {
      mutate(
        { taskId, orgId },
        {
          onSuccess: () => {
            notifyWithAction("TASK.MOVED", {
              values: { organisation: name },
              onAction: () => {
                showSpace(orgId);
                void navigate({ to: "/tasks/$taskId", params: { taskId } });
              },
            });
          },
          onError: (error) => {
            notify(exceptionCodeOf(error) ?? "UNEXPECTED");
          },
        },
      );
    },
  };
}
