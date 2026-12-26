import type { ServerConnection } from "@repo/sdk";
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
import { noticeSessionEnded } from "~/hooks/use-server-check";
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
  const { close } = useMoveRequestActions();
  const connection = useAskedConnection(request);
  if (request === null) {
    return null;
  }
  return (
    <MoveConfirmDialog
      key={`${request.taskId} ${request.target.orgId}`}
      organisation={request.target.name}
      copiesConversations={connection?.copiesConversations ?? null}
      opener={request.opener}
      onClose={close}
      onConfirm={() => {
        move(request);
      }}
    />
  );
}

function useAskedConnection(
  request: MoveRequest | null,
): ServerConnection | null {
  const { close } = useMoveRequestActions();
  const server = useServer().data;
  const orgId = request?.target.orgId ?? null;
  const connection = connectionOf(server, orgId);
  const { check } = useCheckServer(false);
  const checkAsked = useEffectEvent((asked: string) => {
    check(asked, {
      onError: (error) => {
        noticeSessionEnded(error, connection);
      },
    });
  });
  useEffect(() => {
    if (orgId !== null) {
      checkAsked(orgId);
    }
  }, [orgId]);
  const left = orgId !== null && server !== undefined && connection === null;
  useEffect(() => {
    if (left) {
      close();
    }
  }, [left, close]);
  return connection;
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
