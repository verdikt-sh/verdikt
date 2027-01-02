import type {
  ArchiveSessionInput,
  CreateSessionInput,
  RestoreSessionInput,
  Session,
  SessionCreated,
  SessionState,
  TaskList,
} from "@repo/sdk";
import {
  type QueryClient,
  useIsMutating,
  useMutation,
  useMutationState,
  useQueryClient,
} from "@tanstack/react-query";

import { endWaking, startWaking } from "~/hooks/use-session-waking";
import { agentModelsQuery } from "~/lib/agent-queries";
import { invalidateArchived } from "~/lib/archived-queries";
import { orpc } from "~/lib/host";
import {
  archivedQuery,
  cancelRestoreReads,
  taskListQuery,
} from "~/lib/host-queries";
import { optimisticMutation } from "~/lib/optimistic-mutation";
import { startWithoutItsPage } from "~/lib/session-start";
import { dropWake } from "~/lib/session-wake";
import {
  creatingSession,
  everyTask,
  relightingTask,
  relit,
  unrelit,
  withoutArchivedSession,
  withEveryTask,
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
  return withEveryTask(list, (task) =>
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
  );
}

function sessionOf(
  list: TaskList,
  { taskId, sessionId }: SessionTurn,
): Session | undefined {
  return everyTask(list)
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

function readHooksAgain(queryClient: QueryClient, turn: SessionTurn): void {
  const list = queryClient.getQueryData(taskListQuery().queryKey);
  const session = list === undefined ? undefined : sessionOf(list, turn);
  if (session === undefined) {
    return;
  }
  const models = agentModelsQuery(session.agent);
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
    serializedBy: ({ sessionId }) => sessionId,
    call: ({ sessionId, state }: SessionTurn) =>
      orpc.session.turn.call({ sessionId, state }),
    apply: turned,
    revert: reverted,
  });
  return useMutation({
    ...write,
    mutationFn: async (turn: SessionTurn): Promise<null> => {
      if (turn.state === "off") {
        dropWake(turn.sessionId);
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
      readHooksAgain(queryClient, turn);
      return null;
    },
  });
}

function created(list: TaskList, input: CreateSessionInput): TaskList {
  const withSession = withEveryTask(list, (task) =>
    task.id === input.taskId
      ? { ...task, sessions: [creatingSession(input), ...task.sessions] }
      : task,
  );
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
    call: async (input: CreateSessionInput) => {
      const session = await orpc.session.create.call(input);
      startWithoutItsPage(input.id);
      return session;
    },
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
    onSettled: () => {
      void invalidateArchived(queryClient);
    },
  });
}

function sessionIdOf(variables: unknown): string | null {
  return typeof variables === "object" &&
    variables !== null &&
    "sessionId" in variables &&
    typeof variables.sessionId === "string"
    ? variables.sessionId
    : null;
}

export function useSessionRestoring(): (sessionId: string) => boolean {
  const queryClient = useQueryClient();
  return (sessionId) =>
    queryClient.isMutating({
      mutationKey: orpc.session.restore.mutationKey(),
      predicate: ({ state }) => sessionIdOf(state.variables) === sessionId,
    }) > 0;
}

export function useSessionsBeingRestored(): readonly string[] {
  return useMutationState({
    filters: {
      mutationKey: orpc.session.restore.mutationKey(),
      status: "pending",
    },
    select: ({ state }) => sessionIdOf(state.variables),
  }).filter((id) => id !== null);
}

export function useSessionTurning(sessionId: string): boolean {
  return (
    useIsMutating({
      mutationKey: orpc.session.turn.mutationKey(),
      predicate: ({ state }) => sessionIdOf(state.variables) === sessionId,
    }) > 0
  );
}

function idOf(value: unknown): unknown {
  return typeof value === "object" && value !== null && "id" in value
    ? value.id
    : null;
}

function firstSessionOf(variables: unknown): unknown {
  return typeof variables === "object" &&
    variables !== null &&
    "session" in variables
    ? variables.session
    : null;
}

export function useSessionCreating(sessionId: string): boolean {
  const added = useIsMutating({
    mutationKey: orpc.session.create.mutationKey(),
    predicate: ({ state }) => idOf(state.variables) === sessionId,
  });
  const started = useIsMutating({
    mutationKey: orpc.team.pickUp.mutationKey(),
    predicate: ({ state }) =>
      idOf(firstSessionOf(state.variables)) === sessionId,
  });
  return added + started > 0;
}
