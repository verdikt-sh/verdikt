import type { StepTarget } from "@repo/sdk";
import { useNavigate, useRouter } from "@tanstack/react-router";

import { followInto } from "~/lib/followed-step";
import { stepLink } from "~/lib/step-link";

type GoOn = (target: StepTarget | null) => void;

function useGoOn(): (taskId: string, target: StepTarget) => void {
  const navigate = useNavigate();
  const router = useRouter();
  return (taskId, target) => {
    const link = stepLink(taskId, target);
    if (
      router.buildLocation(link).pathname !== router.latestLocation.pathname
    ) {
      followInto(target);
    }
    void navigate(link);
  };
}

export function useGoOnTo(taskId: string): GoOn {
  const goOn = useGoOn();
  return (target) => {
    if (target !== null) {
      goOn(taskId, target);
    }
  };
}

export function useGoOnFromHere(): (taskId: string) => GoOn {
  const goOn = useGoOn();
  const router = useRouter();
  return (taskId) => {
    const here = router.latestLocation.pathname;
    return (target) => {
      if (target !== null && router.latestLocation.pathname === here) {
        goOn(taskId, target);
      }
    };
  };
}
