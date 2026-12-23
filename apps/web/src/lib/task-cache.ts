import type {
  ArchivedList,
  CreateSessionInput,
  CreateTaskInput,
  PickUpInput,
  Session,
  Task,
  TaskList,
  TaskState,
} from "@repo/sdk";
import { taskTitleOf } from "@repo/sdk/task-title";
import type { QueryClient } from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { taskListQuery } from "~/lib/host-queries";

type SessionPlace = { taskId: string; sessionId: string };

export type NewTask = CreateTaskInput & { repoName: string };

export type PickUp = PickUpInput & {
  title: string;
  memberName: string;
  repoName: string;
};

export function creatingSession({
  id,
  prompt,
}: Pick<CreateSessionInput, "id" | "prompt">): Session {
  return {
    id,
    title: taskTitleOf(prompt),
    status: "idle",
    markedUnread: false,
    state: "on",
    lastActiveAt: new Date().toISOString(),
    conversationMissing: false,
  };
}

export function creatingTask({
  id,
  orgId,
  prompt,
  repoName,
  session,
}: NewTask): Task {
  const title = taskTitleOf(prompt);
  return {
    id,
    title,
    orgId,
    pinned: false,
    pickedUp: null,
    sessions: [creatingSession({ id: session.id, prompt })],
    repoName,
    branch: null,
    worktree: {
      kind: "worktree",
      status: "creating",
      path: null,
      failure: null,
    },
    state: "on",
  };
}

export function pickingUpTask({
  taskId,
  title,
  memberName,
  repoName,
  orgId,
}: PickUp & { orgId: string | null }): Task {
  return {
    id: taskId,
    title,
    orgId,
    pinned: false,
    pickedUp: { memberName, memberTaskState: "on" },
    sessions: [],
    repoName,
    branch: null,
    worktree: {
      kind: "worktree",
      status: "creating",
      path: null,
      failure: null,
    },
    state: "on",
  };
}

export function withTaskState(
  list: TaskList,
  change: { taskId: string; from: TaskState | null; to: TaskState },
): TaskList {
  return {
    tasks: list.tasks.map((task) =>
      task.id === change.taskId &&
      (change.from === null || task.state === change.from)
        ? { ...task, state: change.to }
        : task,
    ),
  };
}

export function withPinned(
  list: TaskList,
  { taskId, pinned }: { taskId: string; pinned: boolean },
): TaskList {
  return {
    tasks: list.tasks.map((task) =>
      task.id === taskId ? { ...task, pinned } : task,
    ),
  };
}

export function withOrganisation(
  list: TaskList,
  { taskId, orgId }: { taskId: string; orgId: string | null },
): TaskList {
  return {
    tasks: list.tasks.map((task) =>
      task.id === taskId ? { ...task, orgId } : task,
    ),
  };
}

export function withoutTask(list: TaskList, taskId: string): TaskList {
  return { tasks: list.tasks.filter((task) => task.id !== taskId) };
}

export function withTaskOnTop(list: TaskList, task: Task): TaskList {
  return { tasks: [task, ...list.tasks.filter(({ id }) => id !== task.id)] };
}

export function withTask(list: TaskList, task: Task): TaskList {
  return {
    tasks: list.tasks.map((known) => (known.id === task.id ? task : known)),
  };
}

export function withoutArchivedTask(
  list: ArchivedList,
  taskId: string,
): ArchivedList {
  return { ...list, tasks: list.tasks.filter(({ id }) => id !== taskId) };
}

export function withoutArchivedSession(
  list: ArchivedList,
  sessionId: string,
): ArchivedList {
  return {
    ...list,
    sessions: list.sessions.filter(({ id }) => id !== sessionId),
  };
}

export function withSessionUnder(
  list: TaskList,
  { taskId, session }: { taskId: string; session: Session },
): TaskList {
  return {
    tasks: list.tasks.map((task) => {
      if (task.id !== taskId) {
        return task;
      }
      const others = task.sessions.filter(({ id }) => id !== session.id);
      const at = others.findIndex(({ id }) => id < session.id);
      return {
        ...task,
        sessions: others.toSpliced(at === -1 ? others.length : at, 0, session),
      };
    }),
  };
}

export function withTaskBack(
  list: TaskList,
  { taskId, before }: { taskId: string; before: TaskList },
): TaskList {
  const tasks = withBack(list.tasks, { id: taskId, before: before.tasks });
  return tasks === list.tasks ? list : { tasks };
}

export function withoutSession(
  list: TaskList,
  { taskId, sessionId }: SessionPlace,
): TaskList {
  return {
    tasks: list.tasks.map((task) =>
      task.id === taskId
        ? {
            ...task,
            sessions: task.sessions.filter(({ id }) => id !== sessionId),
          }
        : task,
    ),
  };
}

export function withSessionBack(
  list: TaskList,
  { place, before }: { place: SessionPlace; before: TaskList },
): TaskList {
  const task = list.tasks.find(({ id }) => id === place.taskId);
  if (task === undefined) {
    return list;
  }
  const sessions = withBack(task.sessions, {
    id: place.sessionId,
    before: before.tasks.find(({ id }) => id === place.taskId)?.sessions ?? [],
  });
  return sessions === task.sessions
    ? list
    : {
        tasks: list.tasks.map((one) =>
          one.id === place.taskId ? { ...one, sessions } : one,
        ),
      };
}

function withBack<T extends { id: string }>(
  items: T[],
  { id, before }: { id: string; before: T[] },
): T[] {
  const at = before.findIndex((item) => item.id === id);
  const item = before[at];
  if (item === undefined || items.some((one) => one.id === id)) {
    return items;
  }
  const previousIds = new Set(before.slice(0, at).map((one) => one.id));
  const after = items.findLastIndex((one) => previousIds.has(one.id));
  return items.toSpliced(after + 1, 0, item);
}

export function forgetScriptRuns(
  queryClient: QueryClient,
  taskId: string,
): void {
  void queryClient.resetQueries({
    queryKey: orpc.script.get.key({ type: "query", input: { taskId } }),
  });
}

function isTaskOff(list: TaskList | null | undefined, taskId: string): boolean {
  return list?.tasks.find((task) => task.id === taskId)?.state === "off";
}

export function relit(list: TaskList, taskId: string): TaskList {
  return isTaskOff(list, taskId)
    ? withTaskState(list, { taskId, from: null, to: "on" })
    : list;
}

export function unrelit(
  list: TaskList,
  { taskId, before }: { taskId: string; before: TaskList },
): TaskList {
  return isTaskOff(before, taskId)
    ? withTaskState(list, { taskId, from: "on", to: "off" })
    : list;
}

export async function relightingTask<Output>(
  queryClient: QueryClient,
  { taskId, write }: { taskId: string; write: () => Promise<Output> },
): Promise<Output> {
  const taskOff = isTaskOff(
    queryClient.getQueryData<TaskList>(taskListQuery().queryKey),
    taskId,
  );
  const output = await write();
  if (taskOff) {
    forgetScriptRuns(queryClient, taskId);
  }
  return output;
}
