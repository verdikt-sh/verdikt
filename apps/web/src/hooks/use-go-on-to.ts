import type { StepTarget } from "@repo/sdk";
import { useNavigate, useRouter } from "@tanstack/react-router";

import { followInto } from "~/lib/followed-step";
import { stepLink } from "~/lib/step-link";

export function useGoOnTo(taskId: string): (target: StepTarget | null) => void {
  const navigate = useNavigate();
  const router = useRouter();
  return (target) => {
    if (target === null) {
      return;
    }
    const link = stepLink(taskId, target);
    if (
      router.buildLocation(link).pathname !== router.latestLocation.pathname
    ) {
      followInto(target);
    }
    void navigate(link);
  };
}
