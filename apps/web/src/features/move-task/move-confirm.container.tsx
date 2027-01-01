import type { ServerConnection } from "@repo/sdk";
import type { AgentAccountOverview } from "@repo/sdk/agent-account";
import { useNavigate } from "@tanstack/react-router";
import { CircleUser } from "lucide-react";
import { useEffect, useEffectEvent } from "react";

import { useAccountsOfAgent } from "~/api/agent-account.queries";
import { useAgentNames } from "~/api/agent.queries";
import { useStorageChoices } from "~/api/server-storage.queries";
import { useCheckServer } from "~/api/server.mutations";
import { useServer } from "~/api/server.queries";
import {
  useMoveTaskToOrganisation,
  useMoveTaskToPersonal,
} from "~/api/task.mutations";
import { useMembersCommented, useTaskList } from "~/api/task.queries";
import type { DialogPoint } from "~/components/dialog-points";
import { connectionOf } from "~/hooks/use-current-connection";
import { useShowSpace } from "~/hooks/use-current-organisation";
import {
  type MoveRequest,
  useMoveRequest,
  useMoveRequestActions,
} from "~/hooks/use-move-request";
import { noticeSessionEnded } from "~/hooks/use-server-check";
import { useServerOnly } from "~/hooks/use-server-only";
import {
  accountName,
  accountOfSpace,
  hasSeveralAccounts,
  PERSONAL_NAME,
} from "~/lib/agent-accounts";
import type { Space } from "~/lib/in-space";
import { loadedCode, loadedComponent } from "~/lib/loaded-code";
import { notifyFailure, notifyWithAction } from "~/lib/notify";
import { kindsSentTo } from "~/lib/sent-kinds";
import { type SharingHold, sharingHoldOf } from "~/lib/sharing-hold";

const MoveConfirmDialog = loadedComponent(
  loadedCode(
    () =>
      import("~/features/move-task/components/move-confirm-dialog").then(
        (module) => module.MoveConfirmDialog,
      ),
    "move question",
  ),
);

const MoveToPersonalDialog = loadedComponent(
  loadedCode(
    () =>
      import("~/features/move-task/components/move-to-personal-dialog").then(
        (module) => module.MoveToPersonalDialog,
      ),
    "move to Personal question",
  ),
);

const MOVED_TO_PERSONAL = {
  none: "TASK.MOVED_TO_PERSONAL",
  unchecked: "TASK.MOVED_OUT_OF_REACH",
  unreachable: "TASK.MOVED_OUT_OF_REACH",
  paused: "TASK.MOVED_WHILE_PAUSED",
} as const satisfies Record<SharingHold, string>;

type MoveAnswer = { hold: SharingHold; leavesBehind: boolean };

type AccountMove = { from: Space; to: Space; name: string };

export function MoveConfirmContainer() {
  const move = useMove();
  const request = useMoveRequest();
  const { close } = useMoveRequestActions();
  const connection = useAskedConnection(request);
  const choices = useStorageChoices().data ?? null;
  const membersCommented = useMembersCommented(
    request?.target.orgId === null ? request.taskId : null,
  );
  const accountPointsOf = useAccountPoints(request?.taskId ?? null);
  const onlyOnServer = useServerOnly({
    orgId: request?.target.orgId === null ? request.target.from.orgId : null,
    taskId: request?.taskId ?? null,
    enabled: request?.target.orgId === null,
  });
  if (request === null) {
    return null;
  }
  const { taskId, target, opener } = request;
  const accountPoints = accountPointsOf({
    from: target.orgId === null ? target.from.orgId : null,
    to: target.orgId,
    name: target.orgId === null ? PERSONAL_NAME : target.name,
  });
  if (target.orgId === null) {
    return (
      <MoveToPersonalDialog
        key={taskId}
        organisation={target.from.name}
        connection={connection}
        membersCommented={membersCommented}
        accountPoints={accountPoints}
        onlyOnServer={onlyOnServer}
        opener={opener}
        onClose={close}
        onConfirm={() => {
          move(request, {
            hold: sharingHoldOf(connection),
            leavesBehind: onlyOnServer !== null,
          });
        }}
      />
    );
  }
  const copiesConversations = connection?.copiesConversations ?? null;
  return (
    <MoveConfirmDialog
      key={`${taskId} ${target.orgId}`}
      organisation={target.name}
      copiesConversations={copiesConversations}
      sent={kindsSentTo(choices, {
        orgId: target.orgId,
        copiesConversations,
      })}
      accountPoints={accountPoints}
      opener={opener}
      onClose={close}
      onConfirm={() => {
        move(request, {
          hold: sharingHoldOf(connection),
          leavesBehind: false,
        });
      }}
    />
  );
}

function useAccountPoints(
  taskId: string | null,
): (move: AccountMove) => DialogPoint[] {
  const { data } = useTaskList();
  const accountsOf = useAccountsOfAgent();
  const nameOf = useAgentNames();
  const sessions = data?.tasks.find(({ id }) => id === taskId)?.sessions ?? [];
  const agents = [...new Set(sessions.map(({ agent }) => agent))];
  return (move) =>
    agents.flatMap((agent) => {
      const overview = accountsOf(agent);
      const point = hasSeveralAccounts(overview)
        ? pointOf({ overview, agent: nameOf(agent) }, move)
        : null;
      return point === null ? [] : [point];
    });
}

function pointOf(
  { overview, agent }: { overview: AgentAccountOverview; agent: string },
  { from, to, name }: AccountMove,
): DialogPoint | null {
  const next = accountOfSpace(overview, to);
  if (next === null) {
    return {
      icon: CircleUser,
      text: `At the next start, Verdikt asks which ${agent} account ${name} uses. The conversations come along.`,
    };
  }
  return next.id === accountOfSpace(overview, from)?.id
    ? null
    : {
        icon: CircleUser,
        text: `From their next start, its ${agent} sessions use ${accountName(next)}, the account of ${name}. Their conversations come along.`,
      };
}

function useAskedConnection(
  request: MoveRequest | null,
): ServerConnection | null {
  const { close } = useMoveRequestActions();
  const server = useServer().data;
  const target = request?.target ?? null;
  const orgId =
    target?.orgId === null ? target.from.orgId : (target?.orgId ?? null);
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

function onError(error: unknown): void {
  notifyFailure(error, "UNEXPECTED");
}

function useMove(): (request: MoveRequest, answer: MoveAnswer) => void {
  const { mutate: moveToOrganisation } = useMoveTaskToOrganisation();
  const { mutate: moveToPersonal } = useMoveTaskToPersonal();
  const showSpace = useShowSpace();
  const navigate = useNavigate();
  return ({ taskId, target }, { hold, leavesBehind }) => {
    const onAction = () => {
      showSpace(target.orgId);
      void navigate({ to: "/tasks/$taskId", params: { taskId } });
    };
    if (target.orgId === null) {
      moveToPersonal(
        { taskId, from: target.from.orgId, leavesBehind },
        {
          onSuccess: () => {
            notifyWithAction(MOVED_TO_PERSONAL[hold], {
              values: {},
              onAction,
            });
          },
          onError,
        },
      );
      return;
    }
    moveToOrganisation(
      { taskId, orgId: target.orgId },
      {
        onSuccess: () => {
          notifyWithAction("TASK.MOVED", {
            values: { organisation: target.name },
            onAction,
          });
        },
        onError,
      },
    );
  };
}
