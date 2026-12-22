import type { StepTarget } from "@repo/sdk";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

import { useTaskRuns } from "~/api/flow.queries";
import { stepLink } from "~/lib/step-link";
import { variantPartAt } from "~/lib/step-runs";

const FOLLOWED: { into: string | null } = { into: null };

function targetKey(target: StepTarget): string {
  return target.kind === "session"
    ? `session:${target.sessionId}`
    : `step:${target.runId}/${String(target.seq)}`;
}

export function useFollowsTheNextStep({
  taskId,
  target,
  next,
}: {
  taskId: string;
  target: StepTarget;
  next: StepTarget | null | undefined;
}): void {
  const navigate = useNavigate();
  const part = variantPartAt(useTaskRuns([taskId]), target);
  const here = targetKey(target);
  const seen = useRef({ here, next });
  const left = useRef<string | null>(null);
  useEffect(() => {
    const before = seen.current;
    if (before.here === here && next === undefined) {
      return;
    }
    seen.current = { here, next };
    if (next === null || next === undefined) {
      if (next === null && FOLLOWED.into === here) {
        FOLLOWED.into = null;
      }
      return;
    }
    const appeared = before.here === here && before.next === null;
    const carriedOn =
      part === "parent" || (part === "variant" && FOLLOWED.into === here);
    if (!appeared && (!carriedOn || left.current === here)) {
      return;
    }
    left.current = here;
    FOLLOWED.into = targetKey(next);
    void navigate({ ...stepLink(taskId, next), replace: part === "parent" });
  }, [navigate, taskId, here, next, part]);
}
