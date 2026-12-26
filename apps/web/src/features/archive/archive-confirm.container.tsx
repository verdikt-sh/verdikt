import type { Task } from "@repo/sdk";

import { useDocumentList } from "~/api/document.queries";
import { useTaskRunsRead } from "~/api/flow.queries";
import { useHasTeardown, useUncommitted } from "~/api/task.queries";
import { useArchive } from "~/hooks/use-archive";
import {
  useArchiveRequest,
  useArchiveRequestActions,
} from "~/hooks/use-archive-request";
import { fileInFolder } from "~/lib/document-name";
import { hasLaneWorktrees } from "~/lib/lanes";
import { loadedCode, loadedComponent } from "~/lib/loaded-code";
import { statusLook } from "~/lib/run-status";

const ArchiveConfirmDialog = loadedComponent(
  loadedCode(
    () =>
      import("~/features/archive/components/archive-confirm-dialog").then(
        (module) => module.ArchiveConfirmDialog,
      ),
    "archive question",
  ),
);

export function ArchiveConfirmContainer() {
  const task = useArchiveRequest();
  if (task === null) {
    return null;
  }
  return <ArchiveQuestion key={task.id} task={task} />;
}

function ArchiveQuestion({ task }: { task: Task }) {
  const { close } = useArchiveRequestActions();
  const archive = useArchive();
  const ready = task.worktree.status === "ready";
  const documents = useDocumentList(task.id, ready).data;
  const uncommitted = useUncommitted(task.id, ready);
  const teardown = useHasTeardown(task.id, ready);
  const unfinished =
    useTaskRunsRead([task.id])?.filter(
      ({ status }) => !statusLook(status).over,
    ) ?? null;
  return (
    <ArchiveConfirmDialog
      task={task}
      documents={
        documents === undefined
          ? null
          : new Set(documents.map(({ name }) => fileInFolder(name))).size
      }
      uncommitted={uncommitted}
      teardown={teardown}
      unfinished={
        unfinished === null
          ? null
          : {
              flows: unfinished.map(({ flowName }) => flowName),
              lanes: unfinished.some(hasLaneWorktrees),
            }
      }
      onClose={close}
      onConfirm={() => {
        close();
        archive({ kind: "task", task });
      }}
    />
  );
}
