import type {
  ArchiveSessionInput,
  CreateSessionInput,
  RestoreSessionInput,
  Session,
  SessionCreated,
  SessionState,
  TaskList,
} from "@repo/sdk";
import { taskTitleOf } from "@repo/sdk/task-title";
import {
  type QueryClient,
  useIsMutating,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";

import { endWaking, startWaking } from "~/hooks/use-session-waking";
import { orpc } from "~/lib/host";
import {
  archivedQuery,
  cancelRestoreReads,
  claudeModelsQuery,
  invalidateArchived,
  taskListQuery,
} from "~/lib/host-queries";
import { optimisticMutation } from "~/lib/optimistic-mutation";
import {
  relightingTask,
  relit,
  unrelit,
  withoutArchivedSession,
  withoutSession,
  withSessionBack,
  withSessionUnder,
} from "~/lib/task-cache";

export type SessionTurn = {
  taskId: string;
  sessionId: string;
  state: SessionState;
};

type SessionArchive = ArchiveSessionInput & { taskId: string };

function withSessionState(
  list: TaskList,
  change: {
    taskId: string;
    sessionId: string;
    from: SessionState | null;
    to: SessionState;
  },
): TaskList {
  return {
    tasks: list.tasks.map((task) =>
      task.id === change.taskId
        ? {
            ...task,
            sessions: task.sessions.map((session) =>
              session.id === change.sessionId &&
              (change.from === null || session.state === change.from)
                ? { ...session, state: change.to }
                : session,
            ),
          }
        : task,
    ),
  };
}

function sessionOf(
  list: TaskList,
  { taskId, sessionId }: SessionTurn,
): Session | undefined {
  return list.tasks
    .find((one) => one.id === taskId)
    ?.sessions.find((one) => one.id === sessionId);
}

function turned(list: TaskList, turn: SessionTurn): TaskList {
  if (turn.state === "on" && sessionOf(list, turn)?.conversationMissing) {
    return list;
  }
  const withSession = withSessionState(list, {
    ...turn,
    from: null,
    to: turn.state,
  });
  return turn.state === "on" ? relit(withSession, turn.taskId) : withSession;
}

function reverted(
  list: TaskList,
  { input, before }: { input: SessionTurn; before: TaskList },
): TaskList {
  const session = sessionOf(before, input);
  if (session === undefined) {
    return list;
  }
  const withSession = withSessionState(list, {
    ...input,
    from: input.state,
    to: session.state,
  });
  return input.state === "on"
    ? unrelit(withSession, { taskId: input.taskId, before })
    : withSession;
}

function readHooksAgain(queryClient: QueryClient): void {
  const models = claudeModelsQuery();
  if (queryClient.getQueryData(models.queryKey)?.hooksOff === true) {
    void queryClient.query({ ...models, staleTime: 0 }).catch(() => null);
  }
}

export function useTurnSession() {
  const queryClient = useQueryClient();
  const queryKey = taskListQuery().queryKey;
  const write = optimisticMutation(queryClient, {
    queryKey,
    mutationKey: orpc.session.turn.mutationKey(),
    serialized: true,
    call: ({ sessionId, state }: SessionTurn) =>
      orpc.session.turn.call({ sessionId, state }),
    apply: turned,
    revert: reverted,
  });
  return useMutation({
    ...write,
    mutationFn: async (turn: SessionTurn): Promise<null> => {
      if (turn.state === "off") {
        endWaking(turn.sessionId);
        await write.mutationFn(turn);
        return null;
      }
      startWaking(turn.sessionId);
      try {
        await relightingTask(queryClient, {
          taskId: turn.taskId,
          write: async () => write.mutationFn(turn),
        });
      } catch (error) {
        endWaking(turn.sessionId);
        throw error;
      }
      readHooksAgain(queryClient);
      return null;
    },
  });
}

function creatingSession({ id, prompt }: CreateSessionInput): Session {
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

function created(list: TaskList, input: CreateSessionInput): TaskList {
  const withSession = {
    tasks: list.tasks.map((task) =>
      task.id === input.taskId
        ? { ...task, sessions: [creatingSession(input), ...task.sessions] }
        : task,
    ),
  };
  return relit(withSession, input.taskId);
}

function uncreated(
  list: TaskList,
  { input, before }: { input: CreateSessionInput; before: TaskList },
): TaskList {
  return unrelit(
    withoutSession(list, { taskId: input.taskId, sessionId: input.id }),
    { taskId: input.taskId, before },
  );
}

export function useCreateSession() {
  const queryClient = useQueryClient();
  const queryKey = taskListQuery().queryKey;
  const write = optimisticMutation(queryClient, {
    queryKey,
    mutationKey: orpc.session.create.mutationKey(),
    call: (input: CreateSessionInput) => orpc.session.create.call(input),
    apply: created,
    revert: uncreated,
  });
  return useMutation({
    ...write,
    mutationFn: async (input: CreateSessionInput): Promise<SessionCreated> =>
      relightingTask(queryClient, {
        taskId: input.taskId,
        write: async () => write.mutationFn(input),
      }),
  });
}

export function useArchiveSession() {
  const queryClient = useQueryClient();
  return useMutation({
    ...optimisticMutation(queryClient, {
      queryKey: taskListQuery().queryKey,
      mutationKey: orpc.session.archive.mutationKey(),
      call: ({ sessionId }: SessionArchive) =>
        orpc.session.archive.call({ sessionId }),
      apply: (list: TaskList, place) => withoutSession(list, place),
      revert: (list, { input, before }) =>
        withSessionBack(list, { place: input, before }),
    }),
    onSuccess: () => invalidateArchived(queryClient),
  });
}

export function useRestoreSession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.session.restore.mutationKey(),
    mutationFn: (input: RestoreSessionInput) =>
      orpc.session.restore.call(input),
    onMutate: async ({ sessionId }: RestoreSessionInput) => {
      await cancelRestoreReads(queryClient);
      queryClient.setQueryData(archivedQuery().queryKey, (list) =>
        list === undefined ? list : withoutArchivedSession(list, sessionId),
      );
    },
    onSuccess: async (session: Session, { taskId }: RestoreSessionInput) => {
      await cancelRestoreReads(queryClient);
      queryClient.setQueryData(taskListQuery().queryKey, (list) =>
        list === undefined ? list : withSessionUnder(list, { taskId, session }),
      );
      void queryClient.invalidateQueries({
        queryKey: taskListQuery().queryKey,
      });
    },
    onError: () => {
      void queryClient.invalidateQueries({
        queryKey: taskListQuery().queryKey,
      });
    },
    onSettled: () => invalidateArchived(queryClient),
  });
}

function restoresSession(variables: unknown, sessionId: string): boolean {
  return (
    typeof variables === "object" &&
    variables !== null &&
    "sessionId" in variables &&
    variables.sessionId === sessionId
  );
}

export function useSessionRestoring(): (sessionId: string) => boolean {
  const queryClient = useQueryClient();
  return (sessionId) =>
    queryClient.isMutating({
      mutationKey: orpc.session.restore.mutationKey(),
      predicate: ({ state }) => restoresSession(state.variables, sessionId),
    }) > 0;
}

export function useSessionTurning(): boolean {
  return useIsMutating({ mutationKey: orpc.session.turn.mutationKey() }) > 0;
}

function createsSession(variables: unknown, sessionId: string): boolean {
  return (
    typeof variables === "object" &&
    variables !== null &&
    "id" in variables &&
    variables.id === sessionId
  );
}

export function useSessionCreating(sessionId: string): boolean {
  return (
    useIsMutating({
      mutationKey: orpc.session.create.mutationKey(),
      predicate: (mutation) =>
        createsSession(mutation.state.variables, sessionId),
    }) > 0
  );
}
