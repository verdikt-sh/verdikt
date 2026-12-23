import type { TaskList } from "@repo/sdk";
import { taskTitleOf } from "@repo/sdk/task-title";

import { everyTask, withEveryTask } from "~/lib/task-cache";

type Titled = { taskId: string; sessionId: string | null };

type TitleRename = Titled & { title: string };

type TitleChange = Titled & { from: string | null; to: string };

function holds(title: string, from: string | null): boolean {
  return from === null || title === from;
}

function withTitle(list: TaskList, change: TitleChange): TaskList {
  return withEveryTask(list, (task) => {
    if (task.id !== change.taskId) {
      return task;
    }
    if (change.sessionId === null) {
      return holds(task.title, change.from)
        ? { ...task, title: change.to }
        : task;
    }
    return {
      ...task,
      sessions: task.sessions.map((session) =>
        session.id === change.sessionId && holds(session.title, change.from)
          ? { ...session, title: change.to }
          : session,
      ),
    };
  });
}

function titleIn(list: TaskList, { taskId, sessionId }: Titled) {
  const task = everyTask(list).find((listed) => listed.id === taskId);
  return sessionId === null
    ? task?.title
    : task?.sessions.find((session) => session.id === sessionId)?.title;
}

export function withNewTitle(list: TaskList, rename: TitleRename): TaskList {
  return withTitle(list, {
    ...rename,
    from: null,
    to: taskTitleOf(rename.title),
  });
}

export function withOldTitle(
  list: TaskList,
  { input, before }: { input: TitleRename; before: TaskList },
): TaskList {
  const old = titleIn(before, input);
  return old === undefined
    ? list
    : withTitle(list, { ...input, from: taskTitleOf(input.title), to: old });
}
