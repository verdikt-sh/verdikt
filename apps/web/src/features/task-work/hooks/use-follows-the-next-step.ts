import type { StepTarget } from "@repo/sdk";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

import { useTaskRuns } from "~/api/flow.queries";
import {
  followInto,
  isFollowedInto,
  stopFollowing,
  targetKey,
} from "~/lib/followed-step";
import { stepLink } from "~/lib/step-link";
import { variantPartAt } from "~/lib/step-runs";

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
      if (next === null && isFollowedInto(here)) {
        stopFollowing();
      }
      return;
    }
    const appeared = before.here === here && before.next === null;
    const carriedOn = part === "parent" || isFollowedInto(here);
    if (!appeared && (!carriedOn || left.current === here)) {
      return;
    }
    left.current = here;
    followInto(next);
    void navigate({ ...stepLink(taskId, next), replace: part === "parent" });
  }, [navigate, taskId, here, next, part]);
}
