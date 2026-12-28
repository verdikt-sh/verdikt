import type { Session, SessionStatus, SessionStatusChange } from "@repo/sdk";
import { create } from "zustand";
import { useShallow } from "zustand/react/shallow";

import { SESSION_STATUS_LOOK } from "~/lib/session-status";

type SessionStatusActions = {
  replace: (changes: readonly SessionStatusChange[]) => void;
  apply: (changes: readonly SessionStatusChange[]) => void;
  view: (sessionId: string | null, opened?: boolean) => void;
  openAgain: (sessionId: string) => void;
};

type ViewedSession = { sessionId: string; heard: boolean; opened: boolean };

type MarkedStatus = Pick<Session, "status" | "markedUnread">;

type HeardStatus = MarkedStatus & { silent: boolean };

export type ListedSession = Pick<Session, "id" | "status" | "markedUnread">;

type RunningSession = Pick<Session, "id" | "state">;

type TaskWithSessions = { id: string; sessions: readonly ListedSession[] };

type SessionStatusState = {
  statuses: ReadonlyMap<string, HeardStatus>;
  viewed: ViewedSession | null;
  epoch: number;
  openedAgain: { sessionId: string } | null;
  actions: SessionStatusActions;
};

const useSessionStatusStore = create<SessionStatusState>()((set) => ({
  statuses: new Map(),
  viewed: null,
  epoch: 0,
  openedAgain: null,
  actions: {
    replace: (changes) => {
      set((state) => ({
        statuses: statusesOf(changes),
        viewed:
          state.viewed === null
            ? null
            : {
                sessionId: state.viewed.sessionId,
                heard: false,
                opened: false,
              },
        epoch: state.epoch + 1,
      }));
    },
    apply: (changes) => {
      if (changes.length === 0) {
        return;
      }
      set((state) => ({
        statuses: statusesOf(changes, state.statuses),
        viewed: heardOf(state.viewed, changes),
      }));
    },
    view: (sessionId, opened = false) => {
      set((state) => {
        const { viewed } = state;
        if (sessionId === null) {
          return viewed === null ? state : { viewed: null };
        }
        if (viewed?.sessionId === sessionId && (viewed.opened || !opened)) {
          return state;
        }
        return { viewed: { sessionId, heard: false, opened } };
      });
    },
    openAgain: (sessionId) => {
      set((state) =>
        state.viewed?.sessionId === sessionId
          ? {
              viewed: { sessionId, heard: false, opened: true },
              openedAgain: { sessionId },
            }
          : state,
      );
    },
  },
}));

function statusesOf(
  changes: readonly SessionStatusChange[],
  from: ReadonlyMap<string, HeardStatus> = new Map(),
): Map<string, HeardStatus> {
  const statuses = new Map(from);
  for (const { sessionId, status, markedUnread, silent } of changes) {
    statuses.set(sessionId, { status, markedUnread, silent });
  }
  return statuses;
}

function heardOf(
  viewed: ViewedSession | null,
  changes: readonly SessionStatusChange[],
): ViewedSession | null {
  if (
    viewed === null ||
    viewed.heard ||
    !changes.some(({ sessionId }) => sessionId === viewed.sessionId)
  ) {
    return viewed;
  }
  return { ...viewed, heard: true };
}

function latestIn(
  state: SessionStatusState,
  session: ListedSession,
): MarkedStatus {
  return state.statuses.get(session.id) ?? session;
}

function statusIn(
  state: SessionStatusState,
  session: ListedSession,
): SessionStatus {
  const { status, markedUnread } = latestIn(state, session);
  const { viewed } = state;
  const unheard = viewed?.sessionId === session.id && !viewed.heard;
  const under = unheard && status === "unread" ? "idle" : status;
  const marked = markedUnread && !(unheard && viewed.opened);
  return marked && (under === "idle" || under === "working") ? "unread" : under;
}

export function useSessionStatus(session: ListedSession): SessionStatus {
  return useSessionStatusStore((state) => statusIn(state, session));
}

export function readSessionStatus(session: ListedSession): SessionStatus {
  return statusIn(useSessionStatusStore.getState(), session);
}

function silentIn(
  { statuses }: SessionStatusState,
  { id, state }: RunningSession,
): boolean {
  return state === "on" && statuses.get(id)?.silent === true;
}

export function useSessionSilent(session: RunningSession): boolean {
  return useSessionStatusStore((state) => silentIn(state, session));
}

export function readSessionSilent(session: RunningSession): boolean {
  return silentIn(useSessionStatusStore.getState(), session);
}

export function readSessionWorking(session: ListedSession): boolean {
  return (
    latestIn(useSessionStatusStore.getState(), session).status === "working"
  );
}

function waitsOnYou(
  state: SessionStatusState,
  session: ListedSession,
): boolean {
  const status = statusIn(state, session);
  return status !== "failed" && SESSION_STATUS_LOOK[status].needsYou;
}

function onlyFinished(
  state: SessionStatusState,
  session: ListedSession,
): boolean {
  const { status, markedUnread } = latestIn(state, session);
  return status === "unread" && !markedUnread;
}

export function useSessionsWaitingOnYou(
  sessions: readonly Session[],
  past: readonly string[] = [],
): number {
  return useSessionStatusStore(
    (state) =>
      sessions.filter(
        (session) =>
          waitsOnYou(state, session) &&
          !(past.includes(session.id) && onlyFinished(state, session)),
      ).length,
  );
}

export function useTasksWaitingOnYou(
  tasks: readonly TaskWithSessions[],
): readonly string[] {
  return useSessionStatusStore(
    useShallow((state) =>
      tasks.flatMap(({ id, sessions }) =>
        sessions.some((session) => waitsOnYou(state, session)) ? [id] : [],
      ),
    ),
  );
}

export function useSessionsFailed(sessions: readonly Session[]): boolean {
  return useSessionStatusStore((state) =>
    sessions.some((session) => statusIn(state, session) === "failed"),
  );
}

export function useSessionsNeed(
  sessions: readonly Session[],
): "needs-input" | "working" | null {
  return useSessionStatusStore((state) => {
    const statuses = sessions.map((session) => latestIn(state, session).status);
    return statuses.includes("needs-input")
      ? "needs-input"
      : statuses.includes("working")
        ? "working"
        : null;
  });
}

export function readSessionStatusEpoch(): number {
  return useSessionStatusStore.getState().epoch;
}

export function onSessionStatusReplaced(listener: () => void): () => void {
  return useSessionStatusStore.subscribe((state, previous) => {
    if (state.epoch !== previous.epoch) {
      listener();
    }
  });
}

export function openSessionAgain(sessionId: string): void {
  useSessionStatusStore.getState().actions.openAgain(sessionId);
}

export function onSessionOpenedAgain(
  listener: (sessionId: string) => void,
): () => void {
  return useSessionStatusStore.subscribe((state, previous) => {
    if (
      state.openedAgain !== null &&
      state.openedAgain !== previous.openedAgain
    ) {
      listener(state.openedAgain.sessionId);
    }
  });
}

export function useSessionStatusActions(): SessionStatusActions {
  return useSessionStatusStore((state) => state.actions);
}
