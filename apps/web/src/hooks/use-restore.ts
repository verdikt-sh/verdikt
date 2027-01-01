import type { RestoredTask, RestoreWorktreeInput, Task } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouter } from "@tanstack/react-router";

import {
  useRestoreSession,
  useSessionRestoring,
} from "~/api/session.mutations";
import {
  useRestoreSettled,
  useRestoreTask,
  useRestoreWorktree,
  useTaskRestoring,
} from "~/api/task.mutations";
import { invalidatePresence, restoreRunQuery } from "~/lib/host-queries";
import {
  notify,
  notifyFailure,
  notifySaveRefused,
  notifyUntilDismissed,
} from "~/lib/notify";
import { namedFiles, restoreStepLabel, shortCommit } from "~/lib/restore-steps";

export type RestoreTarget =
  | { kind: "task"; taskId: string; title: string }
  | {
      kind: "session";
      taskId: string;
      taskTitle: string;
      sessionId: string;
      title: string;
    }
  | {
      kind: "worktree";
      taskId: string;
      title: string;
      branch: RestoreWorktreeInput["branch"];
    };

type SessionTarget = Extract<RestoreTarget, { kind: "session" }>;

type Named = { id: string; title: string };

export function sessionRestoreTarget(
  task: Named,
  session: Named,
): SessionTarget {
  return {
    kind: "session",
    taskId: task.id,
    taskTitle: task.title,
    sessionId: session.id,
    title: session.title,
  };
}

function useRestoreOneSession(): (target: SessionTarget) => void {
  const navigate = useNavigate();
  const restoreSession = useRestoreSession();
  const isRestoring = useSessionRestoring();

  return ({ taskId, taskTitle, sessionId, title }) => {
    if (isRestoring(sessionId)) {
      return;
    }
    restoreSession.mutateAsync({ taskId, sessionId }).then(
      async () => {
        await navigate({
          to: "/tasks/$taskId/sessions/$sessionId",
          params: { taskId, sessionId },
        });
        notify("SESSION.RESTORED", { title, task: taskTitle });
      },
      (error: unknown) => {
        if (exceptionCodeOf(error) === "SESSION.TASK_ARCHIVED") {
          notify("SESSION.TASK_ARCHIVED");
          return;
        }
        notifySaveRefused(error);
      },
    );
  };
}

export function useRestore(): (target: RestoreTarget) => void {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const router = useRouter();
  const restoreTask = useRestoreTask();
  const restoreWorktree = useRestoreWorktree();
  const restoreSettled = useRestoreSettled();
  const isRestoring = useTaskRestoring();
  const restoreSession = useRestoreOneSession();

  const isShown = (taskId: string): boolean =>
    router.state.matches.some(
      ({ params }) => "taskId" in params && params.taskId === taskId,
    );

  const leaveWork = async (taskId: string): Promise<void> => {
    const onWork = router.state.matches.some(
      ({ fullPath, params }) =>
        fullPath === "/tasks/$taskId/work" && params.taskId === taskId,
    );
    if (onWork) {
      await navigate({
        to: "/tasks/$taskId",
        params: { taskId },
        replace: true,
      });
    }
  };

  const settle = async (
    { id: taskId, title, worktree }: Task,
    sessionId: string | null,
  ): Promise<void> => {
    const onCheckout = worktree.kind === "checkout";
    const { outcome, shown, step, conflict, lostDocuments } =
      await restoreSettled.mutateAsync({ taskId });
    if (outcome === "done") {
      if (onCheckout) {
        notify("TASK.CHECKOUT_RESTORED");
      } else {
        notify("TASK.RESTORED", { path: shown ?? "" });
      }
    }
    if (outcome === "failed" && step !== null && !isShown(taskId)) {
      notifyFailure(null, {
        code: "TASK.RESTORE_INCOMPLETE",
        values: { step: restoreStepLabel(step, onCheckout) },
      });
    }
    if (conflict !== null) {
      notifyUntilDismissed("TASK.RESTORED_OVER", {
        about: taskId,
        values: {
          title,
          files: namedFiles(conflict.paths),
          commit: shortCommit(conflict.commit),
        },
      });
    }
    if (lostDocuments.length > 0) {
      notifyUntilDismissed("TASK.DOCUMENTS_LOST", {
        about: taskId,
        values: { title, files: namedFiles(lostDocuments) },
      });
    }
    await invalidatePresence(queryClient, taskId);
    if (outcome === "done" && sessionId === null) {
      await leaveWork(taskId);
    }
  };

  const start = (
    target: Exclude<RestoreTarget, SessionTarget>,
  ): Promise<RestoredTask> =>
    target.kind === "worktree"
      ? restoreWorktree.mutateAsync({
          taskId: target.taskId,
          branch: target.branch,
        })
      : restoreTask.mutateAsync({ taskId: target.taskId });

  return (target) => {
    if (target.kind === "session") {
      restoreSession(target);
      return;
    }
    const { taskId } = target;
    if (isRestoring(taskId)) {
      return;
    }
    start(target)
      .then(
        async ({ task, sessionId }) => {
          await (sessionId === null
            ? navigate({ to: "/tasks/$taskId/work", params: { taskId } })
            : navigate({
                to: "/tasks/$taskId/sessions/$sessionId",
                params: { taskId, sessionId },
              }));
          await settle(task, sessionId);
        },
        (error: unknown) => {
          notifySaveRefused(error);
        },
      )
      .catch((error: unknown) => {
        console.error("Verdikt lost the end of a restore.", error);
        void queryClient.invalidateQueries({
          queryKey: restoreRunQuery(taskId).queryKey,
        });
      });
  };
}
