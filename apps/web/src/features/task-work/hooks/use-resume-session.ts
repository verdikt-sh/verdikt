import { useState } from "react";

import { useTurnSession } from "~/api/session.mutations";

type Resume = { status: "pending" } | { status: "refused"; error: unknown };

type ResumeSession = {
  resuming: boolean;
  refusal: { error: unknown } | null;
  resume: () => void;
};

export function useResumeSession(
  taskId: string,
  sessionId: string,
): ResumeSession {
  const { mutateAsync } = useTurnSession();
  const [resumes, setResumes] = useState<ReadonlyMap<string, Resume>>(
    () => new Map(),
  );
  const current = resumes.get(sessionId);
  const put = (resume: Resume | null): void => {
    setResumes((before) => {
      const next = new Map(before);
      if (resume === null) {
        next.delete(sessionId);
      } else {
        next.set(sessionId, resume);
      }
      return next;
    });
  };
  return {
    resuming: current?.status === "pending",
    refusal: current?.status === "refused" ? { error: current.error } : null,
    resume: () => {
      put({ status: "pending" });
      mutateAsync({ taskId, sessionId, state: "on" }).then(
        () => {
          put(null);
        },
        (error: unknown) => {
          put({ status: "refused", error });
        },
      );
    },
  };
}
