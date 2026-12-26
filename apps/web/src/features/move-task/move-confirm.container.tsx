import { useNavigate } from "@tanstack/react-router";
import { useEffect, useEffectEvent } from "react";

import { useCheckServer } from "~/api/server.mutations";
import { useServer } from "~/api/server.queries";
import { useMoveTaskToOrganisation } from "~/api/task.mutations";
import { connectionOf } from "~/hooks/use-current-connection";
import { useShowSpace } from "~/hooks/use-current-organisation";
import {
  type MoveRequest,
  useMoveRequest,
  useMoveRequestActions,
} from "~/hooks/use-move-request";
import { loadedCode, loadedComponent } from "~/lib/loaded-code";
import { notifyFailure, notifyWithAction } from "~/lib/notify";

const MoveConfirmDialog = loadedComponent(
  loadedCode(
    () =>
      import("~/features/move-task/components/move-confirm-dialog").then(
        (module) => module.MoveConfirmDialog,
      ),
    "move question",
  ),
);

export function MoveConfirmContainer() {
  const move = useMove();
  const request = useMoveRequest();
  if (request === null) {
    return null;
  }
  return (
    <MoveQuestion
      key={`${request.taskId} ${request.target.orgId}`}
      request={request}
      onMove={move}
    />
  );
}

function useMove(): (request: MoveRequest) => void {
  const { mutate } = useMoveTaskToOrganisation();
  const showSpace = useShowSpace();
  const navigate = useNavigate();
  return ({ taskId, target }) => {
    mutate(
      { taskId, orgId: target.orgId },
      {
        onSuccess: () => {
          notifyWithAction("TASK.MOVED", {
            values: { organisation: target.name },
            onAction: () => {
              showSpace(target.orgId);
              void navigate({ to: "/tasks/$taskId", params: { taskId } });
            },
          });
        },
        onError: (error) => {
          notifyFailure(error, "UNEXPECTED");
        },
      },
    );
  };
}

function MoveQuestion({
  request,
  onMove,
}: {
  request: MoveRequest;
  onMove: (request: MoveRequest) => void;
}) {
  const { close } = useMoveRequestActions();
  const server = useServer().data;
  const { target, opener } = request;
  const { check } = useCheckServer(false);
  const checkTarget = useEffectEvent(check);
  useEffect(() => {
    checkTarget(target.orgId);
  }, [target.orgId]);
  return (
    <MoveConfirmDialog
      organisation={target.name}
      copiesConversations={
        connectionOf(server, target.orgId)?.copiesConversations ?? null
      }
      opener={opener}
      onClose={close}
      onConfirm={() => {
        onMove(request);
      }}
    />
  );
}
