import type { TaskList } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouter } from "@tanstack/react-router";

import { useArchiveSession } from "~/api/session.mutations";
import { useArchiveSettled, useArchiveTask } from "~/api/task.mutations";
import { useArchiveRequestActions } from "~/hooks/use-archive-request";
import { sessionRestoreTarget, useRestore } from "~/hooks/use-restore";
import { knownRunTaskIds } from "~/lib/automation-runs";
import { taskListQuery } from "~/lib/host-queries";
import { type Message, messageOf } from "~/lib/messages";
import {
  notifyRetryable,
  notifyUndoable,
  notifyFailure,
  notifyFixedFailure,
} from "~/lib/notify";
import type { RowTarget } from "~/lib/row-actions";
import { dropWake } from "~/lib/session-wake";
import { firstInSidebar } from "~/lib/sidebar-sections";

const TASK_MESSAGES = {
  archived: "TASK.ARCHIVED",
  incomplete: "TASK.ARCHIVE_INCOMPLETE",
} as const;

const CHECKOUT_MESSAGES = {
  archived: "TASK.CHECKOUT_ARCHIVED",
  incomplete: "TASK.CHECKOUT_ARCHIVE_INCOMPLETE",
} as const;

type SessionTarget = Extract<RowTarget, { kind: "session" }>;
type TaskTarget = Extract<RowTarget, { kind: "task" }>;

function reasonOf(error: unknown, otherwise: string): string {
  const reason = exceptionCodeOf(error);
  if (reason === null) {
    return otherwise;
  }
  const { text, detail }: Message = messageOf(reason);
  return detail === undefined ? text : `${text} ${detail}`;
}

export function useArchive(): (target: RowTarget) => void {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const router = useRouter();
  const { begin, end } = useArchiveRequestActions();
  const archiveTask = useArchiveTask();
  const archiveSettled = useArchiveSettled();
  const archiveSession = useArchiveSession();
  const restore = useRestore();

  const shown = (): { taskId?: string; sessionId?: string } =>
    router.state.matches.at(-1)?.params ?? {};

  const leave = (taskId: string): void => {
    const list = queryClient.getQueryData<TaskList>(taskListQuery().queryKey);
    const next = firstInSidebar(
      (list?.tasks ?? []).filter((task) => task.id !== taskId),
      knownRunTaskIds(queryClient),
    );
    void (next === undefined
      ? navigate({ to: "/new-task", replace: true })
      : navigate({
          to: "/tasks/$taskId",
          params: { taskId: next.id },
          replace: true,
        }));
  };

  const archiveOne = (target: SessionTarget): void => {
    const { task, session } = target;
    if (!begin(session.id)) {
      return;
    }
    dropWake(session.id);
    if (shown().sessionId === session.id) {
      void navigate({
        to: "/tasks/$taskId",
        params: { taskId: task.id },
        replace: true,
      });
    }
    const archived = archiveSession.mutateAsync({
      taskId: task.id,
      sessionId: session.id,
    });
    const dismiss = notifyUndoable("SESSION.ARCHIVED", {
      detail: messageOf("SESSION.ARCHIVED", { title: session.title }).detail,
      onUndo: () => {
        archived.then(
          () => {
            restore(sessionRestoreTarget(task, session));
          },
          () => null,
        );
      },
    });
    archived
      .catch((error: unknown) => {
        dismiss();
        notifyRetryable("SESSION.NOT_ARCHIVED", {
          error,
          detail: reasonOf(
            error,
            messageOf("SESSION.NOT_ARCHIVED", { title: session.title }).detail,
          ),
          onRetry: () => {
            archiveOne(target);
          },
        });
      })
      .finally(() => {
        end(session.id);
      });
  };

  const archiveAll = (target: TaskTarget): void => {
    const { task } = target;
    if (!begin(task.id)) {
      return;
    }
    if (shown().taskId === task.id) {
      leave(task.id);
    }
    const said =
      task.worktree.kind === "checkout" ? CHECKOUT_MESSAGES : TASK_MESSAGES;
    const archived = archiveTask.mutateAsync({ taskId: task.id });
    const dismiss = notifyUndoable(said.archived, {
      detail: messageOf(said.archived, { title: task.title }).detail,
      onUndo: () => {
        archived.then(
          () => {
            restore({ kind: "task", taskId: task.id, title: task.title });
          },
          () => null,
        );
      },
    });
    archived
      .then(
        async () => {
          const { outcome } = await archiveSettled.mutateAsync({
            taskId: task.id,
          });
          if (outcome === "failed") {
            notifyFailure(null, said.incomplete);
          }
        },
        (error: unknown) => {
          dismiss();
          notifyRetryable("TASK.NOT_ARCHIVED", {
            error,
            detail: reasonOf(
              error,
              messageOf("TASK.NOT_ARCHIVED", { title: task.title }).detail,
            ),
            onRetry: () => {
              archiveAll(target);
            },
          });
        },
      )
      .catch((error: unknown) => {
        notifyFixedFailure(error, said.incomplete);
      })
      .finally(() => {
        end(task.id);
      });
  };

  return (target) => {
    if (target.kind === "session") {
      archiveOne(target);
      return;
    }
    archiveAll(target);
  };
}

export function useRequestArchive(): (target: RowTarget) => void {
  const { open } = useArchiveRequestActions();
  const archive = useArchive();
  return (target) => {
    if (target.kind === "session") {
      archive(target);
      return;
    }
    open(target.task);
  };
}
