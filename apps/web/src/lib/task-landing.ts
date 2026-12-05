import { memoryOf, useLastSessionId } from "~/lib/task-panels";

export type TaskLanding =
  | { to: "/tasks/$taskId"; params: { taskId: string } }
  | {
      to: "/tasks/$taskId/sessions/$sessionId";
      params: { taskId: string; sessionId: string };
    };

type Sessions = readonly { id: string }[];

function landingOn(
  taskId: string,
  {
    sessions,
    lastSessionId,
  }: { sessions: Sessions; lastSessionId: string | null },
): TaskLanding {
  const session = sessions.find((candidate) => candidate.id === lastSessionId);
  return session === undefined
    ? { to: "/tasks/$taskId", params: { taskId } }
    : {
        to: "/tasks/$taskId/sessions/$sessionId",
        params: { taskId, sessionId: session.id },
      };
}

export function taskLanding(taskId: string, sessions: Sessions): TaskLanding {
  const lastSessionId = memoryOf(taskId)?.lastSessionId ?? null;
  return landingOn(taskId, { sessions, lastSessionId });
}

export function useTaskLanding(
  taskId: string,
  sessions: Sessions,
): TaskLanding {
  const lastSessionId = useLastSessionId(taskId);
  return landingOn(taskId, { sessions, lastSessionId });
}
