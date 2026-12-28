import type { Task } from "@repo/sdk";
import { TASK_TITLE_LENGTH } from "@repo/sdk/task-title";

import { useRenameTask } from "~/api/task.mutations";
import { PageHeader, PageTitle } from "~/components/app-shell/page";
import { MemberOwner } from "~/features/task-view/components/member-owner";
import { notifySaveRefused } from "~/lib/notify";

export function TaskTitle({
  task,
  renaming,
  onRenamingChange,
}: {
  task: Task;
  renaming: boolean;
  onRenamingChange: (renaming: boolean) => void;
}) {
  const renameTask = useRenameTask();
  if (task.pickedUp !== null) {
    return (
      <>
        <MemberOwner name={task.pickedUp.memberName} readOnly={false} />
        <PageHeader title={task.title} scale="view" />
      </>
    );
  }
  return (
    <PageTitle
      title={task.title}
      fieldLabel="Task title"
      maxLength={TASK_TITLE_LENGTH}
      renaming={renaming}
      onRenamingChange={onRenamingChange}
      onRename={(title) => {
        renameTask.mutate(
          { taskId: task.id, title },
          {
            onError: (error) => {
              notifySaveRefused(error);
            },
          },
        );
      }}
    />
  );
}
