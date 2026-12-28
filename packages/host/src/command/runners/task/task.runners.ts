import { fromCard } from "@repo/host/command/card-runner";
import { isAnswerOf, type RunnersOf } from "@repo/host/command/command-plan";
import { renamed } from "@repo/host/command/renamed";
import { restoredTask } from "@repo/host/command/restored-task";
import { TaskArchiveRunner } from "@repo/host/command/runners/task/task-archive.runner";
import { TaskBoardRunner } from "@repo/host/command/runners/task/task-board.runner";
import { TaskListRunner } from "@repo/host/command/runners/task/task-list.runner";
import { TaskMoveToOrganizationRunner } from "@repo/host/command/runners/task/task-move-to-organization.runner";
import { TaskMoveToPersonalRunner } from "@repo/host/command/runners/task/task-move-to-personal.runner";
import { TaskMoveRunner } from "@repo/host/command/runners/task/task-move.runner";
import { TaskNewRunner } from "@repo/host/command/runners/task/task-new.runner";
import { TaskOnRunner } from "@repo/host/command/runners/task/task-on.runner";
import { TaskPickUpRunner } from "@repo/host/command/runners/task/task-pick-up.runner";
import { TaskRestoreRunner } from "@repo/host/command/runners/task/task-restore.runner";
import { TaskShowRunner } from "@repo/host/command/runners/task/task-show.runner";
import {
  isWorktreeFailed,
  isWorktreeMissing,
  WorktreeRepairRunner,
} from "@repo/host/command/worktree-repair";

export const taskRunners: RunnersOf<"task"> = {
  "task list": new TaskListRunner(),
  "task move": new TaskMoveRunner(),
  "task new": new TaskNewRunner(),
  "task rename": fromCard("task rename", { after: renamed("task") }),
  "task on": new TaskOnRunner(),
  "task off": fromCard("task off"),
  "task pin": fromCard("task pin"),
  "task unpin": fromCard("task unpin"),
  "task move-to-organization": new TaskMoveToOrganizationRunner(),
  "task move-to-personal": new TaskMoveToPersonalRunner(),
  "task archive": new TaskArchiveRunner(),
  "task restore": new TaskRestoreRunner(),
  "task restore-worktree": new WorktreeRepairRunner(
    fromCard("task restore-worktree", {
      defaults: { branch: "kept" },
      waits: true,
      after: async ({ answers, at, waits }) => {
        const [restored] = answers.flatMap((answer) =>
          isAnswerOf("task.restoreWorktree", answer) ? [answer.output] : [],
        );
        return restored === undefined
          ? null
          : restoredTask(at, {
              restored,
              wait: waits,
              back: (short) => `See: verdikt task show ${short}`,
            });
      },
    }),
    isWorktreeMissing,
  ),
  "task retry-worktree": new WorktreeRepairRunner(
    fromCard("task retry-worktree"),
    isWorktreeFailed,
  ),
  "task board": new TaskBoardRunner(),
  "task pick-up": new TaskPickUpRunner(),
  "task put-down": fromCard("task put-down"),
  "task show": new TaskShowRunner(),
};
