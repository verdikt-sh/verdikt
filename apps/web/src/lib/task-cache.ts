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

import { UNREAD_AGENT } from "~/lib/agents";
import { orpc } from "~/lib/host";
import { taskListQuery } from "~/lib/host-queries";

type SessionPlace = { taskId: string; sessionId: string };

export type NewTask = CreateTaskInput & {
  repoName: string;
  title: string;
  worktreeKind: Task["worktree"]["kind"];
};

export type PickUp = PickUpInput & {
  title: string;
  memberName: string;
  repoName: string;
};

export function creatingSession({
  id,
  prompt,
  agent = UNREAD_AGENT.id,
}: Pick<CreateSessionInput, "id" | "prompt" | "agent">): Session {
  return {
    id,
    title: taskTitleOf(prompt),
    status: "idle",
    markedUnread: false,
    state: "on",
    lastActiveAt: new Date().toISOString(),
    conversationMissing: false,
    agent,
  };
}

export function everyTask(list: TaskList): Task[] {
  return [
    ...list.tasks,
    ...list.flowConversations.map((conversation) => conversation.task),
    ...list.toolConversations.map((conversation) => conversation.task),
  ];
}

export function withEveryTask(
  list: TaskList,
  change: (task: Task) => Task,
): TaskList {
  return keptUnlessChanged(list, {
    tasks: mapped(list.tasks, change),
    flowConversations: withTheirTask(list.flowConversations, change),
    toolConversations: withTheirTask(list.toolConversations, change),
    automationRuns: list.automationRuns,
  });
}

function withTheirTask<Conversation extends { task: Task }>(
  conversations: Conversation[],
  change: (task: Task) => Task,
): Conversation[] {
  return mapped(conversations, (conversation) => {
    const task = change(conversation.task);
    return task === conversation.task
      ? conversation
      : { ...conversation, task };
  });
}

function mapped<T>(items: T[], change: (item: T) => T): T[] {
  const next = items.map((item) => change(item));
  return next.some((item, index) => item !== items[index]) ? next : items;
}

function keptUnlessChanged(list: TaskList, next: TaskList): TaskList {
  return next.tasks === list.tasks &&
    next.flowConversations === list.flowConversations &&
    next.toolConversations === list.toolConversations
    ? list
    : next;
}

export function creatingTask({
  id,
  orgId,
  title: given,
  repoName,
  worktreeKind,
  session,
}: NewTask): Task {
  const title = taskTitleOf(given);
  return {
    id,
    title,
    orgId,
    pinned: false,
    pickedUp: null,
    sessions: [
      creatingSession({
        id: session.id,
        prompt: given,
        agent: session.agent,
      }),
    ],
    repoName,
    branch: null,
    worktree: {
      kind: worktreeKind,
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
  return withEveryTask(list, (task) =>
    task.id === change.taskId &&
    (change.from === null || task.state === change.from)
      ? { ...task, state: change.to }
      : task,
  );
}

export function withPinned(
  list: TaskList,
  { taskId, pinned }: { taskId: string; pinned: boolean },
): TaskList {
  return withEveryTask(list, (task) =>
    task.id === taskId ? { ...task, pinned } : task,
  );
}

export function withOrganisation(
  list: TaskList,
  { taskId, orgId }: { taskId: string; orgId: string | null },
): TaskList {
  return withEveryTask(list, (task) =>
    task.id === taskId ? { ...task, orgId } : task,
  );
}

export function withoutTask(list: TaskList, taskId: string): TaskList {
  return {
    tasks: list.tasks.filter((task) => task.id !== taskId),
    flowConversations: list.flowConversations.filter(
      ({ task }) => task.id !== taskId,
    ),
    toolConversations: list.toolConversations.filter(
      ({ task }) => task.id !== taskId,
    ),
    automationRuns: list.automationRuns,
  };
}

export function withTaskOnTop(list: TaskList, task: Task): TaskList {
  return {
    ...list,
    tasks: [task, ...list.tasks.filter(({ id }) => id !== task.id)],
  };
}

export function withTask(list: TaskList, task: Task): TaskList {
  return withEveryTask(list, (known) => (known.id === task.id ? task : known));
}

export function withWorktreeMade(
  list: TaskList,
  { id, branch, worktree }: Task,
): TaskList {
  return withEveryTask(list, (known) =>
    known.id === id ? { ...known, branch, worktree } : known,
  );
}

export function withoutArchivedTask(
  list: ArchivedList,
  taskId: string,
): ArchivedList {
  return {
    ...list,
    tasks: list.tasks.filter(({ id }) => id !== taskId),
    flowConversations: list.flowConversations.filter(({ id }) => id !== taskId),
    toolConversations: list.toolConversations.filter(({ id }) => id !== taskId),
  };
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
  return withEveryTask(list, (task) => {
    if (task.id !== taskId) {
      return task;
    }
    const others = task.sessions.filter(({ id }) => id !== session.id);
    const at = others.findIndex(({ id }) => id < session.id);
    return {
      ...task,
      sessions: others.toSpliced(at === -1 ? others.length : at, 0, session),
    };
  });
}

export function withTaskBack(
  list: TaskList,
  { taskId, before }: { taskId: string; before: TaskList },
): TaskList {
  return keptUnlessChanged(list, {
    tasks: withBack(list.tasks, { id: taskId, before: before.tasks, idOf }),
    flowConversations: withBack(list.flowConversations, {
      id: taskId,
      before: before.flowConversations,
      idOf: ({ task }) => task.id,
    }),
    toolConversations: withBack(list.toolConversations, {
      id: taskId,
      before: before.toolConversations,
      idOf: ({ task }) => task.id,
    }),
    automationRuns: list.automationRuns,
  });
}

export function withoutSession(
  list: TaskList,
  { taskId, sessionId }: SessionPlace,
): TaskList {
  return withEveryTask(list, (task) =>
    task.id === taskId
      ? {
          ...task,
          sessions: task.sessions.filter(({ id }) => id !== sessionId),
        }
      : task,
  );
}

export function withSessionBack(
  list: TaskList,
  { place, before }: { place: SessionPlace; before: TaskList },
): TaskList {
  const kept = everyTask(before).find(({ id }) => id === place.taskId);
  return withEveryTask(list, (task) => {
    if (task.id !== place.taskId) {
      return task;
    }
    const sessions = withBack(task.sessions, {
      id: place.sessionId,
      before: kept?.sessions ?? [],
      idOf,
    });
    return sessions === task.sessions ? task : { ...task, sessions };
  });
}

function idOf({ id }: { id: string }): string {
  return id;
}

function withBack<T>(
  items: T[],
  {
    id,
    before,
    idOf: idIn,
  }: { id: string; before: T[]; idOf: (item: T) => string },
): T[] {
  const at = before.findIndex((item) => idIn(item) === id);
  const item = before[at];
  if (item === undefined || items.some((one) => idIn(one) === id)) {
    return items;
  }
  const previousIds = new Set(before.slice(0, at).map((one) => idIn(one)));
  const after = items.findLastIndex((one) => previousIds.has(idIn(one)));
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
  return (
    list !== null &&
    list !== undefined &&
    everyTask(list).find((task) => task.id === taskId)?.state === "off"
  );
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
