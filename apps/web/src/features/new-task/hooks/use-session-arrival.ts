import { useNavigate, useRouter } from "@tanstack/react-router";

import type { MessageCode } from "~/lib/messages";
import { notifyFailure } from "~/lib/notify";

export type SessionArrival = {
  at: { taskId: string; sessionId: string };
  send: () => Promise<unknown>;
  refused: { code: MessageCode; restore: () => void; back: () => void };
};

export function useSessionArrival(): (arrival: SessionArrival) => void {
  const navigate = useNavigate();
  const router = useRouter();
  return ({ at, send, refused }) => {
    const arrival = {
      to: "/tasks/$taskId/sessions/$sessionId",
      params: at,
    } as const;
    send().catch((error: unknown) => {
      refused.restore();
      notifyFailure(error, refused.code);
      if (
        router.latestLocation.pathname ===
        router.buildLocation(arrival).pathname
      ) {
        refused.back();
      }
    });
    void navigate(arrival);
  };
}
